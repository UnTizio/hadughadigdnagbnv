import { get, getText, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt, uniq, unpackJs, decodeJsEscapes, mapLimit } from '../core/util.js';

const SITE_CANDIDATES = [
  'https://altadefinizione-01.fun',
  'https://altadefinizione.autos',
  'https://altadefinizione-01.stream',
];
const VIDXGO = 'https://v.vidxgo.co';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function onSettings() {
  return [];
}

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

let sitePromise = null;

async function probeSite(root) {
  try {
    const res = await get(root + '/', { headers: headers() });
    const html = res.text || '';
    if (!res.ok || /Sito Illegale/i.test(html)) return '';
    if (!/boxgrid|dle-content/i.test(html)) return '';
    const origin = String(res.url || root).match(/^https?:\/\/[^/]+/i);
    return origin ? origin[0] : root;
  } catch (err) {
    console.warn('[AltaDefinizione] site unavailable:', root, err.message);
    return '';
  }
}

function openSite() {
  if (!sitePromise) {
    sitePromise = new Promise((resolve) => {
      let pending = SITE_CANDIDATES.length;
      let settled = false;
      const run = async (root) => {
        try {
          const origin = await probeSite(root);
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
  return sitePromise;
}

function normalizeLink(link, base = '') {
  const raw = String(link || '').trim();
  if (!raw) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^[\w.-]+\.[a-z]{2,}\//i.test(raw)) return `https://${raw}`;
  return base ? absoluteUrl(base, raw) : '';
}

export function parseSearchCards(html, site = 'https://altadefinizione-01.fun') {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  $('#dle-content .boxgrid.caption').each((_, el) => {
    const box = $(el);
    const anchor = box.find('.cover.boxcaption h2 a, h3 a, .boxcaption h2 a').first();
    const href = (anchor.attr('href') || box.find('a[href]').first().attr('href') || '').trim();
    const rawTitle = cleanText(anchor.text() || box.find('img').attr('alt') || '');
    if (!href || !rawTitle) return;
    const url = absoluteUrl(site + '/', href);
    if (seen.has(url)) return;
    seen.add(url);
    const yearMatch = rawTitle.match(/\((\d{4})\)\s*$/);
    const title = rawTitle.replace(/\s*\(\d{4}\)\s*$/, '').trim();
    const isTv = box.find('.se_num').length > 0
      || box.find(".ml-cat a[href*='/serie-tv/']").length > 0
      || /\/serie-tv\//i.test(href);
    out.push({ title, rawTitle, year: toInt(yearMatch?.[1], 0), url, isTv });
  });
  return out;
}

async function searchSite(site, query) {
  const url = withQuery(`${site}/index.php`, {
    do: 'search',
    subaction: 'search',
    titleonly: 3,
    full_search: 0,
    story: query.trim(),
  });
  const html = await getText(url, { headers: headers({ Referer: site + '/' }) });
  return parseSearchCards(html, site);
}

async function findTitle(media, site) {
  const { candidates } = await findTitleCandidates(
    media,
    (query) => searchSite(site, query),
    (item) => ({ titles: [item.title, item.rawTitle], year: item.year, url: item.url }),
    { onError: (query, err) => console.warn('[AltaDefinizione] search failed:', query, err.message) }
  );
  if (!candidates.length) return null;
  const wantTv = media.type === 'tv';
  const typed = candidates.find((candidate) => candidate.item.isTv === wantTv);
  return (typed || candidates[0]).item;
}

function imdbIdFromPage($) {
  let found = '';
  $('script').each((_, script) => {
    const match = ($(script).html() || '').match(/var\s+imdb\s*=\s*['"]tt(\d+)['"]/i);
    if (!found && match) found = `tt${match[1]}`;
  });
  return found;
}

export function parseGuardahdMirrors(html) {
  const $ = parseHtml(html);
  const out = [];
  $('ul._player-mirrors li[data-link]').each((_, li) => {
    const text = cleanText($(li).text());
    if ($(li).hasClass('fullhd') || /4k/i.test(text)) return;
    const link = normalizeLink($(li).attr('data-link'));
    if (link) out.push(link);
  });
  return uniq(out);
}

export function parseMoviePage(html, pageUrl = 'https://altadefinizione-01.fun/') {
  const $ = parseHtml(html);
  const guardahdUrl = normalizeLink(
    $("iframe[src*='guardahd.stream']").first().attr('src') || '',
    pageUrl
  );
  let vidxgoUrl = '';
  if ($('iframe#vidxgo-player-film').length) {
    const imdbId = imdbIdFromPage($);
    if (imdbId) vidxgoUrl = `${VIDXGO}/${imdbId}`;
  }
  return { guardahdUrl, vidxgoUrl };
}

export function parseEpisodeLinks(html, season, episode, pageUrl = 'https://altadefinizione-01.fun/') {
  const $ = parseHtml(html);
  const mirrors = [];
  const wantedSeason = toInt(season, 1) || 1;
  const wantedEpisode = toInt(episode, 1) || 1;
  const pane = $(`#season-${wantedSeason}`);
  pane.find('ul > li').each((_, li) => {
    const anchors = $(li).find('a[data-link]');
    const primary = anchors.filter('[allowfullscreen]').first();
    const numText = primary.attr('data-num') || '';
    const number = toInt(numText.split(/x/i).pop(), 0) || toInt(cleanText(primary.text()), 0);
    if (number !== wantedEpisode) return;
    anchors.each((_, a) => {
      const text = cleanText($(a).text());
      if (/4k/i.test(text)) return;
      const link = normalizeLink($(a).attr('data-link'), pageUrl);
      if (link) mirrors.push(link);
    });
  });
  let vidxgoUrl = '';
  if (!mirrors.length && $('iframe#vidxgo-player').length) {
    const imdbId = imdbIdFromPage($);
    if (imdbId) vidxgoUrl = `${VIDXGO}/t/${imdbId}/${wantedSeason}/${wantedEpisode}`;
  }
  return { mirrors: uniq(mirrors), vidxgoUrl };
}

async function movieMirrors(html, pageUrl) {
  const { guardahdUrl, vidxgoUrl } = parseMoviePage(html, pageUrl);
  const mirrors = [];
  if (guardahdUrl) {
    try {
      const embedHtml = await getText(guardahdUrl, { headers: headers({ Referer: pageUrl }) });
      mirrors.push(...parseGuardahdMirrors(embedHtml));
    } catch (err) {
      console.warn('[AltaDefinizione] guardahd failed:', err.message);
    }
  }
  if (vidxgoUrl) mirrors.push(vidxgoUrl);
  return uniq(mirrors);
}

async function extractDropload(url) {
  const html = await getText(url, { headers: headers({ Referer: 'https://dropload.pro/' }) });
  let unpacked = html;
  let videoUrl = '';
  for (let i = 0; i < 5; i++) {
    const next = unpackJs(unpacked);
    if (next === unpacked) break;
    unpacked = next;
    const match = unpacked.match(/file\s*:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/);
    if (match) {
      videoUrl = match[1];
      break;
    }
  }
  if (!videoUrl) {
    const match = decodeJsEscapes(unpacked).match(/https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)[^"'\s<>\\]*/i);
    if (match) videoUrl = match[0];
  }
  return videoUrl;
}

async function resolveMirror(url, referer) {
  const streams = [];
  try {
    const generic = await extractEmbed(url, {
      headers: headers({ Referer: referer || url }),
      referer: referer || url,
      timeout: 15000,
    });
    if (generic?.url) {
      const stream = makeStream({
        url: generic.url,
        name: 'AltaDefinizione',
        provider: 'AltaDefinizione',
        audio: 'ITA',
        title: generic.extractor === 'embed' ? 'Server' : generic.extractor,
        quality: 'Auto',
        type: generic.type,
        headers: generic.headers,
      });
      if (stream) return [stream];
    }
    if (/dropload\./i.test(url)) {
      const videoUrl = await extractDropload(url);
      if (videoUrl) {
        streams.push(makeStream({
          url: videoUrl,
          name: 'AltaDefinizione',
          provider: 'AltaDefinizione',
          audio: 'ITA',
          title: 'Dropload',
          quality: 'Auto',
          type: /\.m3u8(\?|$)/i.test(videoUrl) ? 'hls' : 'mp4',
          headers: headers({ Referer: url }),
        }));
      }
    }
  } catch (err) {
    console.warn('[AltaDefinizione] mirror failed:', url, err.message);
  }
  return streams.filter(Boolean);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const site = await openSite();
    if (!site) {
      console.warn('[AltaDefinizione] no reachable site domain');
      return results;
    }
    const match = await findTitle(media, site);
    if (!match) {
      console.warn(`[AltaDefinizione] no match for "${media.title}"`);
      return results;
    }
    const pageHtml = await getText(match.url, { headers: headers({ Referer: site + '/' }) });
    let mirrors = [];
    let episodeTitle = media.title;
    if (media.type === 'tv') {
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const found = parseEpisodeLinks(pageHtml, wantedSeason, wantedEpisode, match.url);
      mirrors = [...found.mirrors];
      if (found.vidxgoUrl) mirrors.push(found.vidxgoUrl);
      if (!mirrors.length) {
        console.warn(`[AltaDefinizione] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
      episodeTitle = `S${wantedSeason}E${wantedEpisode}`;
    } else {
      mirrors = await movieMirrors(pageHtml, match.url);
    }
    const resolved = await mapLimit(uniq(mirrors), 3, (mirror) => resolveMirror(mirror, match.url));
    for (const streams of resolved) if (streams?.length) results.push(...streams);
    return finalizeStreams(results, { provider: 'AltaDefinizione', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[AltaDefinizione]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AltaDefinizione', audio: 'ITA' });
}
