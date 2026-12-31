import { getJson, getText, absoluteUrl, withQuery } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { pickBestMatch } from '../core/match.js';
import { makeStream, cleanStreams, streamLabel } from '../core/stream.js';
import { toInt, uniq, unpackJs, decodeJsEscapes } from '../core/util.js';

const SITE = 'https://www.animeworld.ac';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function baseHeaders(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

let cookiePromise = null;

async function securityCookie() {
  if (!cookiePromise) {
    cookiePromise = (async () => {
      try {
        const html = await getText(SITE + '/', { headers: baseHeaders() });
        const $ = parseHtml(html);
        const script = $('script').first().html() || '';
        const match = script.match(/document\.cookie\s*=\s*"([^"]+)/);
        return match ? match[1].split(';')[0] : '';
      } catch (_) {
        return '';
      }
    })();
  }
  return cookiePromise;
}

async function request(url, extra = {}) {
  const cookie = await securityCookie();
  const headers = baseHeaders({ ...(cookie ? { Cookie: cookie } : {}), ...extra });
  return getText(url, { headers });
}

function cleanTitle(value) {
  return cleanText(value).replace(/\s*\(ITA\)\s*$/i, '').trim();
}

function parseCards(html) {
  const $ = parseHtml(html);
  const items = [];
  const seen = new Set();
  $('.film-list > .item, .film-list .item').each((_, el) => {
    const anchor = $(el).find('a.name').first();
    const href = anchor.attr('href') || $(el).find('a.poster').first().attr('href') || '';
    if (!href || seen.has(href)) return;
    const title = cleanTitle(anchor.text() || $(el).find('a.poster img').attr('alt') || '');
    if (!title) return;
    seen.add(href);
    items.push({ title, url: absoluteUrl(SITE + '/', href) });
  });
  return items;
}

async function findAnime(media) {
  const queries = uniq([...(media.titles || []), media.title, media.originalTitle]).slice(0, 4);
  const seen = new Map();
  for (const query of queries) {
    for (let page = 1; page <= 2; page++) {
      try {
        const params = { sort: 0, keyword: query.trim() };
        if (page > 1) params.page = page;
        const html = await request(withQuery(SITE + '/filter', params));
        const cards = parseCards(html);
        for (const card of cards) if (!seen.has(card.url)) seen.set(card.url, card);
        if (cards.length < 20) break;
      } catch (err) {
        console.warn('[AnimeWorld] search failed:', err.message);
        break;
      }
    }
  }
  const best = pickBestMatch(media, [...seen.values()], (item) => ({ titles: [item.title], year: 0 }));
  return best?.item || null;
}

function directStream(url, headers) {
  if (!/^https?:\/\//i.test(url)) return null;
  return makeStream({
    url,
    name: streamLabel('AnimeWorld', 'SUB ITA'),
    title: 'AnimeWorld',
    quality: 'Auto',
    type: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'mp4',
    headers,
  });
}

async function resolveGrabber(grabber, referer) {
  if (!grabber) return [];
  const headers = baseHeaders({ Referer: referer });
  if (/\.(?:mp4|m3u8|mkv)(\?|$)/i.test(grabber) || /animeworld/i.test(grabber)) {
    const stream = directStream(grabber, headers);
    return stream ? [stream] : [];
  }
  // External embed (e.g. listeamed): try unpacking the player page for a direct source.
  try {
    const html = await getText(grabber, { headers: baseHeaders({ Referer: referer }) });
    const unpacked = decodeJsEscapes(unpackJs(html));
    const found = uniq([
      ...Array.from(unpacked.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)[^"'\s<>\\]*/gi), (m) => m[0]),
      ...Array.from(unpacked.matchAll(/(?:file|src)\s*:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/gi), (m) => m[1]),
    ]);
    return found.map((url) => directStream(url, baseHeaders({ Referer: grabber }))).filter(Boolean);
  } catch (err) {
    console.warn('[AnimeWorld] embed failed:', grabber, err.message);
    return [];
  }
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const anime = await findAnime(media);
    if (!anime) {
      console.warn(`[AnimeWorld] no match for "${media.title}"`);
      return results;
    }
    const html = await request(anime.url);
    const $ = parseHtml(html);
    const byNumber = new Map();
    $('a[data-episode-num][data-id]').each((_, el) => {
      const num = toInt($(el).attr('data-episode-num'), 0);
      const id = $(el).attr('data-id');
      if (!num || !id) return;
      if (!byNumber.has(num)) byNumber.set(num, []);
      if (!byNumber.get(num).includes(id)) byNumber.get(num).push(id);
    });
    const numbers = [...byNumber.keys()].sort((a, b) => a - b);
    const wanted = media.type === 'movie' ? numbers[0] : media.absoluteEpisode || media.episode;
    const ids = byNumber.get(wanted) || [];
    if (!ids.length) {
      console.warn(`[AnimeWorld] episode ${wanted} not found for "${media.title}" (${numbers.length} episodes)`);
      return results;
    }
    for (const id of ids) {
      try {
        const info = await getJson(withQuery(SITE + '/api/episode/info', { id }), {
          headers: baseHeaders({ Referer: anime.url, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }),
        });
        results.push(...await resolveGrabber(info?.grabber, anime.url));
      } catch (err) {
        console.warn(`[AnimeWorld] episode info ${id} failed: ${err.message}`);
      }
    }
  } catch (err) {
    console.warn('[AnimeWorld]', err?.message || err);
  }
  return cleanStreams(results);
}
