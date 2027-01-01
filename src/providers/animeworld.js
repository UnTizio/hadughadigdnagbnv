import { getJson, getText, absoluteUrl, withQuery } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia, isAnimeMedia } from '../core/tmdb.js';
import { findTitleCandidates, pickEpisodeFor } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt, uniq, unpackJs, decodeJsEscapes, mapLimit } from '../core/util.js';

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
    const rawTitle = cleanText(anchor.text() || $(el).find('a.poster img').attr('alt') || '');
    const title = cleanTitle(rawTitle);
    if (!title) return;
    seen.add(href);
    items.push({ title, url: absoluteUrl(SITE + '/', href), dub: /(?:\(|\b)ITA(?:\)|\b)/i.test(rawTitle) });
  });
  return items;
}

async function searchSite(query) {
  const html = await request(withQuery(SITE + '/filter', { sort: 0, keyword: query.trim() }));
  return parseCards(html);
}

async function findAnimeCandidates(media) {
  const { candidates } = await findTitleCandidates(
    media,
    searchSite,
    (item) => ({ titles: [item.title], year: 0, url: item.url }),
    { onError: (query, err) => console.warn('[AnimeWorld] search failed:', query, err.message) }
  );
  return candidates;
}

function directStream(url, headers, context = {}) {
  if (!/^https?:\/\//i.test(url)) return null;
  return makeStream({
    url,
    name: 'AnimeWorld',
    title: 'AnimeWorld',
    quality: 'Auto',
    type: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'mp4',
    provider: 'AnimeWorld',
    audio: context.audio || 'SUB',
    episodeTitle: context.episodeTitle || '',
    headers,
  });
}

async function resolveGrabber(grabber, referer, context = {}) {
  if (!grabber) return [];
  const headers = baseHeaders({ Referer: referer });
  if (/\.(?:mp4|m3u8|mkv)(\?|$)/i.test(grabber) || /animeworld/i.test(grabber)) {
    const stream = directStream(grabber, headers, context);
    return stream ? [stream] : [];
  }
  // External embed (e.g. listeamed): try the shared embed extractors first.
  try {
    const resolved = await extractEmbed(grabber, {
      headers: baseHeaders({ Referer: referer }),
      referer,
      timeout: 15000,
    });
    if (resolved?.url) {
      const stream = directStream(resolved.url, resolved.headers || baseHeaders({ Referer: grabber }), context);
      if (stream) return [stream];
    }
    const html = await getText(grabber, { headers: baseHeaders({ Referer: referer }) });
    const unpacked = decodeJsEscapes(unpackJs(html));
    const found = uniq([
      ...Array.from(unpacked.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)[^"'\s<>\\]*/gi), (m) => m[0]),
      ...Array.from(unpacked.matchAll(/(?:file|src)\s*:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/gi), (m) => m[1]),
    ]);
    return found.map((url) => directStream(url, baseHeaders({ Referer: grabber }), context)).filter(Boolean);
  } catch (err) {
    console.warn('[AnimeWorld] embed failed:', grabber, err.message);
    return [];
  }
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    if (!isAnimeMedia(media)) return results;
    const candidates = await findAnimeCandidates(media);
    if (!candidates.length) {
      console.warn(`[AnimeWorld] no match for "${media.title}"`);
      return results;
    }
    for (const candidate of candidates.slice(0, 3)) {
      const anime = candidate.item;
      try {
        const html = await request(anime.url);
        const $ = parseHtml(html);
        const byNumber = new Map();
        const names = new Map();
        $('a[data-episode-num][data-id]').each((_, el) => {
          const num = toInt($(el).attr('data-episode-num'), 0);
          const id = $(el).attr('data-id');
          if (!num || !id) return;
          if (!byNumber.has(num)) byNumber.set(num, []);
          if (!byNumber.get(num).includes(id)) byNumber.get(num).push(id);
          const label = cleanText($(el).text());
          if (label && label !== String(num) && !names.has(num)) names.set(num, label);
        });
        const episodes = [...byNumber.keys()].sort((a, b) => a - b).map((number) => ({ number, name: names.get(number) || '' }));
        const target = pickEpisodeFor(episodes, media, { candidateSeason: candidate.candidateSeason });
        if (!target) continue;
        const ids = byNumber.get(target.number) || [];
        const episodeTitle = target.name || (media.type === 'movie' ? anime.title : `Episodio ${target.number}`);
        const context = { audio: anime.dub ? 'DUB' : 'SUB', episodeTitle };
        const resolved = await mapLimit(ids, 3, async (id) => {
          try {
            const info = await getJson(withQuery(SITE + '/api/episode/info', { id }), {
              headers: baseHeaders({ Referer: anime.url, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' }),
            });
            return await resolveGrabber(info?.grabber, anime.url, context);
          } catch (err) {
            console.warn(`[AnimeWorld] episode info ${id} failed: ${err.message}`);
            return [];
          }
        });
        for (const streams of resolved) if (streams?.length) results.push(...streams);
        if (results.length) break;
      } catch (err) {
        console.warn('[AnimeWorld] candidate failed:', anime.title, err.message);
      }
    }
    if (!results.length) console.warn(`[AnimeWorld] no playable episode for "${media.title}"`);
  } catch (err) {
    console.warn('[AnimeWorld]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AnimeWorld' });
}
