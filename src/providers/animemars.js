import { getJson, getText, withQuery, absoluteUrl } from '../core/http.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates, pickEpisodeFor } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq, decodeBase64, mapLimit } from '../core/util.js';

const SITE = 'https://www.animemars.org';
const PLAYER = 'https://play.marscdn.org';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

function stripTags(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function searchSite(query) {
  const data = await getJson(withQuery(SITE + '/api/search', { q: query.trim() }), {
    headers: headers({ Accept: 'application/json', Referer: SITE + '/' }),
  });
  return (Array.isArray(data?.results) ? data.results : [])
    .filter((item) => item?.title && item?.url)
    .map((item) => ({
      ...item,
      url: absoluteUrl(SITE + '/', item.url),
      year: toInt(item.year, 0),
      ita: Boolean(item.ita),
    }));
}

async function findCandidates(media) {
  const { candidates } = await findTitleCandidates(
    media,
    searchSite,
    (item) => ({ titles: [item.title], year: item.year, url: item.url }),
    { onError: (query, err) => console.warn('[AnimeMars] search failed:', query, err.message) }
  );
  return candidates;
}

function parseEpisodes(html, slug) {
  const episodes = new Map();
  const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const anchorRe = new RegExp(`<a\\b[^>]*href=["']([^"']*\\/watch\\/${escaped}\\/ep-(\\d+))["'][^>]*>([\\s\\S]*?)<\\/a>`, 'gi');
  for (const match of String(html || '').matchAll(anchorRe)) {
    const number = toInt(match[2], 0);
    if (!number || episodes.has(number)) continue;
    const label = stripTags(match[3]);
    episodes.set(number, {
      number,
      url: absoluteUrl(SITE + '/', match[1]),
      name: label && label !== String(number) ? label : '',
    });
  }
  if (!episodes.size) {
    const linkRe = new RegExp(`href=["']([^"']*\\/watch\\/${escaped}\\/ep-(\\d+))["']`, 'gi');
    for (const match of String(html || '').matchAll(linkRe)) {
      const number = toInt(match[2], 0);
      if (!number || episodes.has(number)) continue;
      episodes.set(number, { number, url: absoluteUrl(SITE + '/', match[1]), name: '' });
    }
  }
  return [...episodes.values()].sort((left, right) => left.number - right.number);
}

function xorBase64(encoded, key) {
  const raw = decodeBase64(encoded);
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    out += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return out;
}

async function resolveVideo(videoUrl, pageUrl) {
  if (/\.(?:m3u8|mp4|webm)(\?|$)/i.test(videoUrl)) {
    return {
      url: videoUrl,
      headers: headers({ Referer: pageUrl, Accept: '*/*' }),
    };
  }
  const target = String(videoUrl).match(/^https?:\/\/([^/]+)\/embed\/(\d+)\?([^#]*)/i);
  if (!target || !/^play\.marscdn\.org$/i.test(target[1])) return null;
  const id = target[2];
  const query = target[3];
  const token = (query.match(/(?:^|&)token=([^&]+)/) || [])[1] || '';
  const expires = (query.match(/(?:^|&)expires=([^&]+)/) || [])[1] || '';
  if (!token || !expires) return null;
  const playlistUrl = `${PLAYER}/embed/${id}/playlist?token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}`;
  const data = await getJson(playlistUrl, { headers: headers({ Referer: videoUrl, Accept: '*/*' }) });
  const decoded = data?.d ? xorBase64(data.d, token) : '';
  if (!/^https?:\/\//i.test(decoded)) return null;
  return {
    url: decoded,
    headers: headers({ Referer: PLAYER + '/', Origin: PLAYER, Accept: '*/*' }),
  };
}

async function resolveEpisode(watchUrl, slug, number, audio, episodeTitle) {
  const apiUrl = `${SITE}/api/watch/${encodeURIComponent(slug)}/ep-${number}`;
  const data = await getJson(apiUrl, {
    headers: headers({ Referer: watchUrl, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' }),
  });
  const links = uniq([
    data?.videoUrl,
    ...(Array.isArray(data?.servers) ? data.servers.map((server) => server?.link) : []),
  ].filter(Boolean));
  const streams = await mapLimit(links, 3, async (link) => {
    try {
      const resolved = await resolveVideo(link, watchUrl);
      if (!resolved) return null;
      return makeStream({
        url: resolved.url,
        name: 'AnimeMars',
        title: 'AnimeMars',
        quality: 'Auto',
        type: /\.m3u8(\?|$)/i.test(resolved.url) ? 'hls' : 'mp4',
        provider: 'AnimeMars',
        audio,
        episodeTitle,
        headers: resolved.headers,
      });
    } catch (err) {
      console.warn('[AnimeMars] server failed:', link, err.message);
      return null;
    }
  });
  return streams.filter(Boolean);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const candidates = await findCandidates(media);
    if (!candidates.length) {
      console.warn(`[AnimeMars] no match for "${media.title}"`);
      return results;
    }
    for (const candidate of candidates.slice(0, 3)) {
      const item = candidate.item;
      try {
        const slug = item.url.split('/stream/')[1]?.split(/[/?#]/)[0] || '';
        if (!slug) continue;
        const html = await getText(item.url, { headers: headers() });
        const episodes = parseEpisodes(html, slug);
        const target = pickEpisodeFor(episodes, media, { candidateSeason: candidate.candidateSeason });
        if (!target) continue;
        const episodeTitle = target.name
          || (media.type === 'movie' ? item.title : `Episodio ${target.number}`);
        const audio = item.ita ? 'DUB' : 'SUB';
        results.push(...await resolveEpisode(target.url, slug, target.number, audio, episodeTitle));
        if (results.length) break;
      } catch (err) {
        console.warn('[AnimeMars] candidate failed:', item.title, err.message);
      }
    }
    if (!results.length) console.warn(`[AnimeMars] no playable episode for "${media.title}"`);
  } catch (err) {
    console.warn('[AnimeMars]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AnimeMars' });
}
