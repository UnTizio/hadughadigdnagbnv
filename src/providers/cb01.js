import { get, getText, postForm, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates, seasonFromTitle } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt, uniq, mapLimit, decodeBase64 } from '../core/util.js';

const SITE_CANDIDATES = [
  'https://cb01one.space',
  'https://cb01official.uno',
  'https://cb01one.com',
  'https://cb01one.org',
  'https://cb01uno.today',
];
const STAYONLINE = 'https://stayonline.pro';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

let rootPromise = null;

async function probeRoot(root) {
  try {
    const res = await get(root + '/', { headers: headers(), html: true });
    const html = res.text || '';
    if (!res.ok) return '';
    if (!/sequex-(?:one-columns|main-container)|class=["'][^"']*\bpost\b/i.test(html)) return '';
    const origin = String(res.url || root).match(/^https?:\/\/[^/]+/i);
    return origin ? origin[0] : root;
  } catch (err) {
    console.warn('[CB01] site unavailable:', root, err.message);
    return '';
  }
}

function openRoot() {
  if (!rootPromise) {
    rootPromise = new Promise((resolve) => {
      let pending = SITE_CANDIDATES.length;
      let settled = false;
      const run = async (root) => {
        try {
          const origin = await probeRoot(root);
          if (origin && !settled) {
            settled = true;
            resolve(origin);
          }
        } finally {
          pending--;
          if (!settled && pending === 0) resolve('');
        }
      };
      for (const root of SITE_CANDIDATES) run(root);
    });
  }
  return rootPromise;
}

function fixTitle(title, isMovie) {
  const raw = cleanText(title);
  if (isMovie) return raw.replace(/(\[HD\]\s*)*\(\d{4}\)\s*$/i, '').trim();
  return raw
    .replace(/[-–—]\s*Stagione\s*\d+/i, '')
    .replace(/[-–—]\s*ITA\b/i, '')
    .replace(/[-–—]\s*\d+\s*[x×]\s*\d*(?:\/\d*)*/i, '')
    .replace(/[-–—]\s*COMPLETA\b/i, '')
    .trim();
}

export function parsePosts(html) {
  const $ = parseHtml(html);
  const posts = [];
  $('.sequex-one-columns .post').each((_, el) => {
    const poster = $(el).find('img').first().attr('src') || '';
    const script = $(el).find('script').first().html() || '';
    const raw = script.slice(script.indexOf('=') + 1, script.indexOf(';')).trim();
    if (!raw.startsWith('{')) return;
    try {
      const post = JSON.parse(raw);
      if (post && post.title && post.permalink) posts.push({ ...post, poster });
    } catch (_) {
      // skip malformed card
    }
  });
  if (!posts.length) {
    $('article, .post, .movie').each((_, el) => {
      const anchor = $(el).find('h2 a, h3 a, a[href]').first();
      const href = anchor.attr('href') || '';
      const title = cleanText(anchor.text() || $(el).find('img').attr('alt') || '');
      if (!href || !title || posts.some((post) => post.permalink === href)) return;
      posts.push({ title, permalink: href });
    });
  }
  return posts;
}

async function findCandidates(root, media) {
  const isTv = media.type === 'tv';
  const searchFn = async (query) => {
    const base = isTv ? `${root}/serietv/` : `${root}/`;
    const html = await getText(withQuery(base, { s: query.trim() }), { headers: headers({ Referer: root + '/' }), html: true });
    return parsePosts(html).map((post) => {
      const permalink = absoluteUrl(root + '/', post.permalink);
      return {
        title: fixTitle(post.title, !isTv),
        rawTitle: post.title,
        url: permalink,
        year: isTv ? 0 : toInt((String(post.title).match(/\((\d{4})\)/) || [])[1], 0),
      };
    });
  };
  const { candidates } = await findTitleCandidates(media, searchFn, (item) => ({
    titles: [item.title, item.rawTitle],
    year: item.year,
    season: seasonFromTitle(item.rawTitle),
    url: item.url,
  }), { onError: (query, err) => console.warn('[CB01] search failed:', query, err.message) });
  return candidates;
}

function isStreamLink(text, href) {
  return /mixdrop|maxstream/i.test(text) || /stayonline\.|uprot\.|mixdrop|m1xdrop/i.test(href);
}

export function parseMovieLinks(html) {
  const $ = parseHtml(html);
  const links = [];
  const seen = new Set();
  const add = (href, label) => {
    if (!href || seen.has(href)) return;
    if (/^#|^javascript:/i.test(href) || /\.(?:zip|rar|torrent|mkv|avi)$/i.test(href)) return;
    seen.add(href);
    links.push({ url: href, label: label || '' });
  };
  $('table.tableinside a[href], table.cbtable a[href]').each((_, el) => {
    const text = cleanText($(el).text());
    const href = ($(el).attr('href') || '').trim();
    if (links.length < 6 && isStreamLink(text, href)) add(href, text);
  });
  if (!links.length) {
    $('table.tableinside a[href], table.cbtable a[href]').each((_, el) => {
      const text = cleanText($(el).text());
      const href = ($(el).attr('href') || '').trim();
      if (/download|scarica/i.test(text) || /\.(?:zip|rar|torrent)$/i.test(href)) return;
      if (links.length < 4 && /^https?:\/\//i.test(href)) add(href, text);
    });
  }
  return links;
}

function parseSeasonHead(head, fallback) {
  const range = String(head || '').match(/STAGIONE\s+(\d+)\s+(?:A|-|FINO\s+ALLA)\s+(\d+)/i);
  if (range) return { start: toInt(range[1], fallback), end: toInt(range[2], toInt(range[1], fallback)) };
  const single = String(head || '').match(/STAGIONE\s+(\d+)/i);
  const n = single ? toInt(single[1], fallback) : 0;
  return n ? { start: n, end: n } : { start: fallback, end: fallback };
}

function parseServerAnchors($, container) {
  const servers = [];
  $(container).find('a[href]').each((_, a) => {
    const href = ($(a).attr('href') || '').trim();
    if (!/^https?:\/\//i.test(href)) return;
    if (/\.(?:zip|rar|torrent|mkv)$/i.test(href)) return;
    const label = cleanText($(a).text());
    servers.push({ url: href, label });
  });
  return servers;
}

export function parseEpisodes(html, root = 'https://cb01one.space') {
  const $ = parseHtml(html);
  const episodes = [];
  $('.sp-wrap').each((seasonIndex, wrap) => {
    const head = cleanText($(wrap).find('.sp-head').first().text());
    if (!head || /TUTTE LE STAGIONI/i.test(head)) return;
    const range = parseSeasonHead(head, seasonIndex + 1);
    const body = $(wrap).find('.sp-body').first();
    body.find('p').each((_, p) => {
      const text = cleanText($(p).text());
      const match = text.match(/(\d+)\s*[x×]\s*(\d+)/);
      if (!match) return;
      const epSeason = toInt(match[1], range.start);
      const episode = toInt(match[2], 0);
      if (!episode) return;
      const season = epSeason >= range.start && epSeason <= range.end ? epSeason : range.start;
      const servers = parseServerAnchors($, p);
      if (servers.length) episodes.push({ season, episode, name: `S${season}E${episode}`, servers });
    });
    body.find('a[href*="/msfld/"]').each((_, a) => {
      const href = ($(a).attr('href') || '').trim();
      if (href) episodes.push({ season: range.start, seasonEnd: range.end, folder: absoluteUrl(`${root}/`, href) });
    });
  });
  return episodes;
}

async function folderEpisodes(folder) {
  const html = await getText(folder.url, { headers: headers(), html: true });
  const $ = parseHtml(html);
  const out = [];
  let index = 0;
  $('table tr').each((_, tr) => {
    index++;
    const fileName = cleanText($(tr).find('td').first().text());
    const href = $(tr).find('a[href*="/msfi/"], a[href]').first().attr('href') || '';
    if (!href) return;
    const m = fileName.match(/S(\d{1,2})\s*E(\d{1,3})/i);
    const season = m ? toInt(m[1], folder.season) : folder.season;
    const episode = m ? toInt(m[2], index) : toInt((fileName.match(/(\d{1,4})/) || [])[1], index);
    if (!episode) return;
    out.push({
      season,
      episode,
      name: fileName || `S${season}E${episode}`,
      servers: [{ url: absoluteUrl(folder.url, href), label: 'Maxstream' }],
    });
  });
  return out;
}

async function findEpisode(pageHtml, wantedSeason, wantedEpisode, root) {
  const episodes = parseEpisodes(pageHtml, root);
  let found = episodes.find((ep) => !ep.folder && ep.season === wantedSeason && ep.episode === wantedEpisode);
  if (found) return found;
  const folder = episodes.find((ep) => ep.folder
    && wantedSeason >= ep.season && wantedSeason <= (ep.seasonEnd || ep.season));
  if (!folder) return null;
  try {
    const list = await folderEpisodes(folder);
    found = list.find((ep) => ep.season === wantedSeason && ep.episode === wantedEpisode);
    return found || null;
  } catch (err) {
    console.warn('[CB01] episode folder failed:', folder.folder, err.message);
    return null;
  }
}

async function unshortenUprot(url) {
  let current = url;
  const visited = new Set();
  while (/uprot\.(?:net|org|com)/i.test(current) && !visited.has(current)) {
    visited.add(current);
    let res;
    try {
      res = await get(current, { headers: headers(), followRedirects: false, timeout: 10000 });
    } catch (err) {
      console.warn('[CB01] uprot hop failed:', err.message);
      break;
    }
    const location = res.headers?.location || '';
    if (!location) break;
    current = absoluteUrl(current, location);
  }
  return current;
}

function decodeUprotHtml(html) {
  const text = String(html || '');
  const base64 = (name) => {
    const match = text.match(new RegExp(`${name}\\s*=\\s*atob\\(\\s*["']([^"']+)["']\\s*\\)`));
    return match ? decodeBase64(match[1]) : '';
  };
  const base = base64('decodedBaseUrl');
  const value = base64('decodedEncryptedVal');
  return base && value ? base + value : '';
}

async function resolveUprot(url) {
  if (!/^https?:\/\//i.test(url)) return '';
  const candidates = [url];
  if (/\/msf\//i.test(url)) candidates.push(url.replace(/\/msf\//i, '/mse/'));
  for (const candidate of candidates) {
    try {
      const html = await getText(candidate, { headers: headers(), html: true, timeout: 12000 });
      const decoded = decodeUprotHtml(html);
      if (decoded) return decoded;
    } catch (_) {
      // try next candidate
    }
  }
  return '';
}

async function bypassStayOnline(link) {
  let linkId = (String(link).match(/\/l\/([A-Za-z0-9]+)/i) || [])[1] || String(link).split('/').filter(Boolean).pop() || '';
  let pageHtml = '';
  const postAjax = async (id) => {
    const res = await postForm(`${STAYONLINE}/ajax/linkEmbedView.php`, { id, ref: '' }, {
      headers: headers({
        Origin: STAYONLINE,
        Referer: link,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      }),
    });
    try {
      const data = JSON.parse(res.text);
      if (data?.status === 'success' && data?.data?.value) return String(data.data.value);
    } catch (_) {
      // fall through
    }
    return '';
  };
  if (!linkId) {
    try {
      pageHtml = await getText(link, { headers: headers(), html: true });
      const idMatch = pageHtml.match(/var\s+linkId\s*=\s*["']([^"']+)["']/);
      if (idMatch) linkId = idMatch[1];
    } catch (_) {
      // no id available
    }
  }
  if (!linkId) return '';
  try {
    return await postAjax(linkId);
  } catch (err) {
    console.warn('[CB01] stayonline failed:', err.message);
    return '';
  }
}

async function resolveServer(server, episode) {
  let target = server.url;
  const label = String(server.label || '').toLowerCase();
  if (/stayonline/i.test(target)) {
    target = await bypassStayOnline(target);
    if (!target) return '';
    if (target.startsWith('/')) target = absoluteUrl(STAYONLINE + '/', target);
  }
  if (/uprot\.|stayonline\.|\/ms(?:fld|fi|f|e)\//i.test(target)) {
    if (/stayonline\./i.test(target) && /\/(?:msfi|msf|mse)\//i.test(target)) {
      const decoded = await resolveUprot(target);
      if (decoded) target = decoded;
    } else {
      const before = target;
      target = await resolveUprot(target);
      if (!target) {
        const finalUrl = await unshortenUprot(before);
        if (/stayonline\./i.test(finalUrl)) {
          const second = await bypassStayOnline(finalUrl);
          target = second ? await resolveUprot(second) || second : '';
        } else if (!/uprot\./i.test(finalUrl)) {
          target = finalUrl;
        }
      }
    }
  }
  if (!target) return '';
  if (/maxstream/i.test(target) && /\/ms[a-z]+\//i.test(target)) {
    const decoded = await resolveUprot(target);
    if (decoded) target = decoded;
  }
  if (/maxstream/i.test(target) && label.includes('mixdrop')) return '';
  if (/stayonline\.|uprot\./i.test(target) && !/maxstream/i.test(target) && !/\/ms[a-z]+\//i.test(target)) return '';
  return target;
}

async function resolveFinalLink(server, episode) {
  const url = typeof server === 'string' ? server : server.url;
  const label = typeof server === 'string' ? '' : server.label;
  if (!/^https?:\/\//i.test(url)) return [];
  try {
    const referer = /maxstream/i.test(url) ? 'https://maxstream.video/' : (/mixdrop|m1xdrop/i.test(url) ? 'https://mixdrop.top/' : url);
    const resolved = await extractEmbed(url, {
      headers: headers({ Referer: referer }),
      referer,
      timeout: 15000,
    });
    if (!resolved?.url) return [];
    const stream = makeStream({
      url: resolved.url,
      name: 'CB01',
      title: resolved.extractor === 'embed' ? (label || 'Server') : (label || resolved.extractor),
      quality: 'Auto',
      type: resolved.type,
      headers: resolved.headers || headers({ Referer: referer }),
    });
    return stream ? [stream] : [];
  } catch (err) {
    console.warn('[CB01] extractor failed:', url, err.message);
    return [];
  }
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const root = await openRoot();
    if (!root) {
      console.warn('[CB01] no reachable site domain');
      return results;
    }
    const candidates = await findCandidates(root, media);
    if (!candidates.length) {
      console.warn(`[CB01] no match for "${media.title}"`);
      return results;
    }
    const wantedSeason = media.season || 1;
    const wantedEpisode = media.episode || 1;
    let html = '';
    let target = null;
    for (const candidate of candidates.slice(0, 3)) {
      const item = candidate.item;
      try {
        const pageHtml = await getText(item.url, { headers: headers({ Referer: root + '/' }), html: true });
        if (media.type === 'tv') {
          const found = await findEpisode(pageHtml, wantedSeason, wantedEpisode, root);
          if (!found) continue;
          html = pageHtml;
          target = found;
          break;
        }
        html = pageHtml;
        break;
      } catch (err) {
        console.warn('[CB01] candidate failed:', item.title, err.message);
      }
    }
    if (!html) {
      console.warn(`[CB01] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
      return results;
    }
    const servers = media.type === 'tv' ? target.servers : parseMovieLinks(html);
    const episodeTitle = media.type === 'tv' ? (target.name || `S${wantedSeason}E${wantedEpisode}`) : media.title;
    const resolved = await mapLimit(servers, 4, async (server) => {
      try {
        const url = await resolveServer(server, wantedEpisode);
        return url ? { url, label: server.label || '' } : null;
      } catch (err) {
        console.warn('[CB01] link resolve failed:', err.message);
        return null;
      }
    });
    const seen = new Set();
    const chosen = resolved.filter((item) => {
      if (!item || !/^https?:\/\//i.test(item.url) || seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    }).slice(0, 6);
    const resolvedStreams = await mapLimit(chosen, 3, (item) => resolveFinalLink(item, wantedEpisode));
    for (const streams of resolvedStreams) if (streams?.length) results.push(...streams);
    return finalizeStreams(results, { provider: 'CB01', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[CB01]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'CB01', audio: 'ITA' });
}
