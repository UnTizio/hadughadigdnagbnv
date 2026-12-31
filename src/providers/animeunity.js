import { getJson, getText, withQuery } from '../core/http.js';
import { parseHtml } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { pickBestMatch } from '../core/match.js';
import { makeStream, cleanStreams, streamLabel } from '../core/stream.js';
import { toInt, uniq } from '../core/util.js';
import { extractVixCloud } from '../core/extractors/vixcloud.js';

const SITE = 'https://animeunity.cv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

function animeTitles(anime) {
  return uniq([anime?.title_it, anime?.title]);
}

async function searchSite(query) {
  const url = withQuery(SITE + '/api/search', { q: query.trim() });
  const data = await getJson(url, { headers: headers() });
  return Array.isArray(data?.data) ? data.data : [];
}

async function findAnime(media) {
  const queries = uniq([...(media.titles || []), media.title, media.originalTitle]).slice(0, 4);
  const seen = new Map();
  for (const query of queries) {
    try {
      for (const anime of await searchSite(query)) {
        if (anime?.id && anime?.slug && !seen.has(anime.id)) seen.set(anime.id, anime);
      }
    } catch (err) {
      console.warn('[AnimeUnity] search failed:', err.message);
    }
  }
  const best = pickBestMatch(media, [...seen.values()], (anime) => ({
    titles: animeTitles(anime),
    year: toInt(anime.year, 0),
  }));
  return best?.item || null;
}

async function loadEpisodes(animeId) {
  const episodes = [];
  let start = 1;
  for (let guard = 0; guard < 20; guard++) {
    const page = await getJson(`${SITE}/api/anime/${animeId}/episodes?start=${start}`, { headers: headers() });
    const batch = Array.isArray(page?.episodes) ? page.episodes : [];
    if (!batch.length) break;
    episodes.push(...batch);
    const step = toInt(page?.tab_size, 0) || 120;
    start += step;
    if (start > toInt(page?.total, 0)) break;
  }
  const seen = new Set();
  return episodes.filter((ep) => (seen.has(ep.id) ? false : (seen.add(ep.id), true)));
}

function episodeNumber(ep) {
  const n = parseFloat(String(ep?.number ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function languageLabel(language) {
  const value = String(language || '').toLowerCase();
  if (value === 'ita') return 'ITA';
  if (value === 'jpn') return 'SUB';
  return '';
}

async function pageProps(url) {
  const html = await getText(url, { headers: headers() });
  const $ = parseHtml(html);
  const raw = $('[data-page]').first().attr('data-page');
  if (!raw) throw new Error('data-page not found');
  const data = JSON.parse(raw);
  return data?.props || {};
}

async function resolveVideo(anime, slug, video) {
  const label = languageLabel(video.language);
  if (!label || video.is_hidden) return null;
  const pageUrl = `${SITE}/anime/${anime.id}-${slug}/${video.id}`;
  const props = await pageProps(pageUrl);
  const embed = props.embedUrl;
  if (!embed) return null;
  const resolved = await extractVixCloud(embed, { referer: SITE + '/', headers: headers() });
  return makeStream({
    url: resolved.url,
    name: streamLabel('AnimeUnity', label),
    title: 'VixCloud',
    quality: 'Auto',
    type: 'hls',
    headers: { ...resolved.headers, Referer: SITE + '/' },
  });
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const anime = await findAnime(media);
    if (!anime) {
      console.warn(`[AnimeUnity] no match for "${media.title}"`);
      return results;
    }
    const episodes = await loadEpisodes(anime.id);
    const isMovie = media.type === 'movie';
    const targetNumber = isMovie ? episodeNumber(episodes[0]) : media.absoluteEpisode || media.episode;
    const target = episodes.find((ep) => episodeNumber(ep) === targetNumber);
    if (!target) {
      console.warn(`[AnimeUnity] episode ${targetNumber} not found for "${media.title}"`);
      return results;
    }
    const videos = (target.videos || []).filter((v) => v.id && !v.is_hidden && languageLabel(v.language));
    const seen = new Set();
    for (const video of videos) {
      if (seen.has(video.id)) continue;
      seen.add(video.id);
      try {
        const stream = await resolveVideo(anime, anime.slug, video);
        if (stream) results.push(stream);
      } catch (err) {
        console.warn(`[AnimeUnity] video ${video.id} failed: ${err.message}`);
      }
    }
  } catch (err) {
    console.warn('[AnimeUnity]', err?.message || err);
  }
  return cleanStreams(results);
}
