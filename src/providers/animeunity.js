import { getJson, getText, withQuery } from '../core/http.js';
import { parseHtml } from '../core/html.js';
import { resolveMedia, isAnimeMedia } from '../core/tmdb.js';
import { findTitleCandidates, pickEpisodeFor } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq, mapLimit } from '../core/util.js';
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

async function findAnimeCandidates(media) {
  const { candidates } = await findTitleCandidates(
    media,
    (query) => searchSite(query).then((items) => items.filter((anime) => anime?.id && anime?.slug)),
    (anime) => ({ titles: animeTitles(anime), year: toInt(anime.year, 0), id: anime.id }),
    { onError: (query, err) => console.warn('[AnimeUnity] search failed:', query, err.message) }
  );
  return candidates;
}

async function loadEpisodes(animeId) {
  const first = await getJson(`${SITE}/api/anime/${animeId}/episodes?start=1`, { headers: headers() });
  const firstBatch = Array.isArray(first?.episodes) ? first.episodes : [];
  if (!firstBatch.length) return [];
  const episodes = [...firstBatch];
  const step = toInt(first?.tab_size, 0) || 120;
  const total = toInt(first?.total, 0) || firstBatch.length;
  const starts = [];
  for (let start = 1 + step; start <= total && starts.length < 19; start += step) starts.push(start);
  if (starts.length) {
    const pages = await mapLimit(starts, 4, (start) => getJson(`${SITE}/api/anime/${animeId}/episodes?start=${start}`, { headers: headers() }).catch(() => null));
    for (const page of pages) {
      if (Array.isArray(page?.episodes) && page.episodes.length) episodes.push(...page.episodes);
    }
  }
  const seen = new Set();
  return episodes.filter((ep) => (seen.has(ep.id) ? false : (seen.add(ep.id), true)));
}

function episodeNumber(ep) {
  const n = parseFloat(String(ep?.number ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function audioLabel(language) {
  const value = String(language || '').toLowerCase();
  if (value === 'ita') return 'DUB';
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

async function resolveVideo(anime, slug, video, episodeTitle) {
  const label = audioLabel(video.language);
  if (!label || video.is_hidden) return null;
  const pageUrl = `${SITE}/anime/${anime.id}-${slug}/${video.id}`;
  const props = await pageProps(pageUrl);
  const embed = props.embedUrl;
  if (!embed) return null;
  const resolved = await extractVixCloud(embed, { referer: SITE + '/', headers: headers() });
  return makeStream({
    url: resolved.url,
    name: 'AnimeUnity',
    title: 'VixCloud',
    quality: 'Auto',
    type: 'hls',
    provider: 'AnimeUnity',
    audio: label,
    episodeTitle,
    headers: { ...resolved.headers, Referer: SITE + '/' },
  });
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    if (!isAnimeMedia(media)) return results;
    const candidates = await findAnimeCandidates(media);
    if (!candidates.length) {
      console.warn(`[AnimeUnity] no match for "${media.title}"`);
      return results;
    }
    for (const candidate of candidates.slice(0, 3)) {
      const anime = candidate.item;
      try {
        const episodes = (await loadEpisodes(anime.id)).map((ep) => ({ ...ep, number: episodeNumber(ep) }));
        const target = pickEpisodeFor(episodes, media, { candidateSeason: candidate.candidateSeason });
        if (!target) continue;
        const episodeTitle = target.name || target.title
          || (media.type === 'movie' ? (anime.title_it || anime.title) : `Episodio ${target.number}`);
        const videos = (target.videos || []).filter((v) => v.id && !v.is_hidden && audioLabel(v.language));
        const seen = new Set();
        const uniqueVideos = videos.filter((video) => (seen.has(video.id) ? false : (seen.add(video.id), true)));
        const resolved = await mapLimit(uniqueVideos, 3, async (video) => {
          try {
            return await resolveVideo(anime, anime.slug, video, episodeTitle);
          } catch (err) {
            console.warn(`[AnimeUnity] video ${video.id} failed: ${err.message}`);
            return null;
          }
        });
        results.push(...resolved.filter(Boolean));
        if (results.length) break;
      } catch (err) {
        console.warn('[AnimeUnity] candidate failed:', anime.title_it || anime.title, err.message);
      }
    }
    if (!results.length) console.warn(`[AnimeUnity] no playable episode for "${media.title}"`);
  } catch (err) {
    console.warn('[AnimeUnity]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AnimeUnity' });
}
