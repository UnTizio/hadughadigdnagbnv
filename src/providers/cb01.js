import { get, getText, postForm, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates, seasonFromTitle } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq, unpackJs, decodeJsEscapes } from '../core/util.js';

const SITE_CANDIDATES = ['https://cb01official.uno', 'https://cb01uno.today'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

let rootPromise = null;

async function openRoot() {
  if (!rootPromise) {
    rootPromise = (async () => {
      for (const root of SITE_CANDIDATES) {
        try {
          const res = await get(root + '/', { headers: headers() });
          const html = res.text || '';
          if (res.ok && !/Sito Illegale/i.test(html) && /sequex|cb01/i.test(html)) return root;
        } catch (err) {
          console.warn('[CB01] site unavailable:', root, err.message);
        }
      }
      return '';
    })();
  }
  return rootPromise;
}

function fixTitle(title, isMovie) {
  const raw = cleanText(title);
  if (isMovie) return raw.replace(/(\[HD\]\s*)*\(\d{4}\)\s*$/i, '').trim();
  return raw
    .replace(/[-–]\s*Stagione\s*\d+/i, '')
    .replace(/[-–]\s*ITA\b/i, '')
    .replace(/[-–]\s*\d+\s*[x×]\s*\d*(?:\/\d*)*/i, '')
    .replace(/[-–]\s*COMPLETA\b/i, '')
    .trim();
}

function parsePosts(html) {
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
  return posts;
}

async function findCandidates(root, media) {
  const isTv = media.type === 'tv';
  const searchFn = async (query) => {
    const base = isTv ? `${root}/serietv/` : `${root}/`;
    const html = await getText(withQuery(base, { s: query.trim() }), { headers: headers({ Referer: root + '/' }) });
    return parsePosts(html).map((post) => ({
      title: fixTitle(post.title, !isTv),
      rawTitle: post.title,
      url: absoluteUrl(root + '/', post.permalink),
      year: isTv ? 0 : toInt((String(post.title).match(/\((\d{4})\)/) || [])[1], 0),
    }));
  };
  const { candidates } = await findTitleCandidates(media, searchFn, (item) => ({
    titles: [item.title, item.rawTitle],
    year: item.year,
    season: seasonFromTitle(item.rawTitle),
    url: item.url,
  }), { onError: (query, err) => console.warn('[CB01] search failed:', query, err.message) });
  return candidates;
}

function parseMovieLinks(html) {
  const $ = parseHtml(html);
  const links = [];
  $('table.cbtable a').each((_, el) => {
    const text = cleanText($(el).text());
    const href = $(el).attr('href') || '';
    if (/Maxstream|Mixdrop/i.test(text) && href) links.push(href);
  });
  if (links.length) return uniq(links).slice(-2);
  return uniq($('table.cbtable a').map((_, el) => $(el).attr('href') || '').get().filter(Boolean)).slice(-4);
}

function parseEpisodes(html) {
  const $ = parseHtml(html);
  const episodes = [];
  $('.sp-wrap').each((seasonIndex, dropdown) => {
    const seasonName = cleanText($(dropdown).find('div.sp-head').first().text());
    const seasonNumber = toInt((seasonName.match(/\d+/) || [])[0], seasonIndex + 1);
    $(dropdown).find('div.sp-body strong p').each((index, p) => {
      const epName = cleanText($(p).text()).split(/[–—]/)[0].trim();
      const afterDash = cleanText($(p).text()).split(/[-–—]/).slice(1).join('-');
      const episode = toInt((afterDash.match(/\d+/) || [])[0], 0) || toInt((epName.match(/\d+/) || [])[0], 0) || index + 1;
      const links = $(p).find('a').map((_, a) => $(a).attr('href') || '').get().filter(Boolean);
      if (links.length) episodes.push({ season: seasonNumber, episode, name: epName, links });
    });
  });
  return episodes;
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

async function bypassStayOnline(link) {
  const pageHtml = await getText(link, { headers: headers() });
  let linkId = link.split('/').filter(Boolean).pop() || '';
  const idMatch = pageHtml.match(/var\s+linkId\s*=\s*["']([^"']+)["']/);
  if (idMatch) linkId = idMatch[1];
  const host = new URL(link).host;
  const res = await postForm('https://stayonline.pro/ajax/linkView.php', { id: linkId, ref: '' }, {
    headers: headers({
      Origin: 'https://stayonline.pro',
      Referer: link,
      Host: host,
      'X-Requested-With': 'XMLHttpRequest',
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    }),
  });
  let data;
  try {
    data = JSON.parse(res.text);
  } catch (_) {
    return '';
  }
  if (data?.status !== 'success' || !data?.data?.value) return '';
  let realUrl = String(data.data.value);
  if (realUrl.includes('m1xdrop.net/f/')) {
    const videoId = realUrl.split('/').filter(Boolean).pop();
    realUrl = `https://mixdrop.top/e/${videoId}`;
  }
  return realUrl;
}

async function resolveEpisodeLink(link, episode) {
  if (/uprot/i.test(link)) {
    const finalUrl = await unshortenUprot(link);
    if (/stayonline/i.test(finalUrl)) return bypassStayOnline(finalUrl);
    if (/uprot/i.test(finalUrl)) {
      // A uprot page can be a season pack with a table of episode links.
      try {
        const html = await getText(finalUrl, { headers: headers() });
        const $ = parseHtml(html);
        const rows = $('tr');
        if (rows.length >= episode) {
          const href = rows.eq(episode - 1).find('td').eq(1).find('a').attr('href') || '';
          if (href) return href;
        }
      } catch (_) {
        // fall through to the plain unshortened URL
      }
    }
    return finalUrl;
  }
  if (/stayonline/i.test(link)) return bypassStayOnline(link);
  return link;
}

async function extractMaxStream(url) {
  const html = await getText(url, { headers: headers({ Referer: 'https://maxstream.video/' }) });
  const unpacked = decodeJsEscapes(unpackJs(html));
  const text = `${html}\n${unpacked}`;
  const src = (text.match(/src\s*:\s*["']([^"']+)["']/) || [])[1] || '';
  const m3u8 = src && /\.m3u8/i.test(src)
    ? src
    : (text.match(/https?:\/\/[^"'\s<>\\]+?\.m3u8[^"'\s<>\\]*/i) || [])[0] || '';
  return m3u8;
}

async function extractMixDrop(url) {
  const html = await getText(url, { headers: headers({ Referer: 'https://mixdrop.top/' }) });
  const unpacked = decodeJsEscapes(unpackJs(html));
  const text = `${html}\n${unpacked}`;
  const patterns = [
    /MDCore\.wurl\s*=\s*["']([^"']+)["']/i,
    /\bwurl\s*:\s*["']([^"']+)["']/i,
    /\bfile\s*:\s*["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/i,
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match && /^https?:\/\//i.test(match[1])) return match[1];
  }
  const direct = text.match(/https?:\/\/[^"'\s<>\\]+?\.(?:mp4|m3u8)[^"'\s<>\\]*/i);
  return direct ? direct[0] : '';
}

async function resolveFinalLink(url, episode) {
  if (!/^https?:\/\//i.test(url)) return [];
  const streams = [];
  try {
    if (/maxstream/i.test(url)) {
      const m3u8 = await extractMaxStream(url);
      if (m3u8) {
        streams.push(makeStream({
          url: m3u8,
          name: 'CB01',
          title: 'MaxStream',
          quality: 'Auto',
          type: 'hls',
          headers: headers({ Referer: 'https://maxstream.video/' }),
        }));
      }
    } else if (/mixdrop|m1xdrop/i.test(url)) {
      const videoUrl = await extractMixDrop(url);
      if (videoUrl) {
        streams.push(makeStream({
          url: videoUrl,
          name: 'CB01',
          title: 'MixDrop',
          quality: 'Auto',
          type: /\.m3u8/i.test(videoUrl) ? 'hls' : 'mp4',
          headers: headers({ Referer: 'https://mixdrop.top/' }),
        }));
      }
    }
  } catch (err) {
    console.warn('[CB01] extractor failed:', url, err.message);
  }
  return streams.filter(Boolean);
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
        const pageHtml = await getText(item.url, { headers: headers({ Referer: root + '/' }) });
        if (media.type === 'tv') {
          const episodes = parseEpisodes(pageHtml);
          const found = episodes.find((ep) => ep.season === wantedSeason && ep.episode === wantedEpisode);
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
    let links = [];
    let episodeTitle = media.title;
    if (media.type === 'tv') {
      links = target.links;
      episodeTitle = target.name || `S${wantedSeason}E${wantedEpisode}`;
      const uprot = links.find((l) => /uprot/i.test(l));
      if (uprot && links.length === 1) {
        const resolved = await resolveEpisodeLink(uprot, wantedEpisode);
        links = resolved ? [resolved] : links;
      } else {
        const resolved = [];
        for (const link of links) {
          try {
            const out = await resolveEpisodeLink(link, wantedEpisode);
            if (out) resolved.push(out);
          } catch (err) {
            console.warn('[CB01] link resolve failed:', err.message);
          }
        }
        links = resolved;
      }
    } else {
      const raw = parseMovieLinks(html);
      const resolved = [];
      for (const link of raw) {
        try {
          const out = await resolveEpisodeLink(link, 1);
          if (out) resolved.push(out);
        } catch (err) {
          console.warn('[CB01] link resolve failed:', err.message);
        }
      }
      links = resolved;
    }
    const filtered = links.filter((l) => /uprot|stayonline|maxstream|mixdrop|m1xdrop/i.test(l));
    const chosen = filtered.length > 2 ? filtered.slice(0, 2) : filtered;
    for (const link of chosen) {
      results.push(...await resolveFinalLink(link, wantedEpisode));
    }
    return finalizeStreams(results, { provider: 'CB01', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[CB01]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'CB01', audio: 'ITA' });
}
