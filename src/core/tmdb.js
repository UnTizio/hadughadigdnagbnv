import { HttpError, getJson, withQuery } from './http.js';
import { toInt, uniq } from './util.js';

const API = 'https://api.themoviedb.org/3';
const cache = new Map();

function apiKey() {
  const key = typeof globalThis !== 'undefined' ? globalThis.TMDB_API_KEY : '';
  if (!key) throw new HttpError('TMDB_API_KEY is not available in this runtime', 0, API);
  return String(key);
}

async function tmdb(path, params = {}) {
  const url = withQuery(`${API}${path}`, { api_key: apiKey(), language: 'it-IT', ...params });
  if (!cache.has(url)) cache.set(url, getJson(url, { timeout: 15000 }));
  try {
    return await cache.get(url);
  } catch (err) {
    cache.delete(url);
    throw err;
  }
}

function collectTitles(detail, type) {
  const titles = [];
  const add = (value) => {
    if (typeof value === 'string' && value.trim()) titles.push(value.trim());
  };
  add(detail.title || detail.name);
  add(detail.original_title || detail.original_name);

  const alt = detail.alternative_titles || {};
  for (const item of [...(alt.titles || []), ...(alt.results || [])]) add(item.title || item.name);

  for (const tr of detail.translations?.translations || []) {
    add(tr?.data?.title || tr?.data?.name);
  }
  add(detail.original_language && type === 'movie' ? detail.original_title : null);
  return uniq(titles);
}

export function clearTmdbCache() {
  cache.clear();
}

export function tmdbImage(path, size = 'w500') {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : '';
}

/**
 * Resolve a TMDB id into the titles, year and episode metadata a site search needs.
 */
export async function resolveMedia(tmdbId, mediaType, season, episode) {
  const id = toInt(tmdbId);
  if (!id) throw new HttpError('Invalid TMDB id', 0, API);
  const type = /tv|series|show/i.test(String(mediaType || '')) ? 'tv' : 'movie';
  const append = 'alternative_titles,translations';
  const detail = await tmdb(`/${type}/${id}`, { append_to_response: append });
  const seasonNumber = toInt(season, 0);
  const episodeNumber = toInt(episode, 0);

  const result = {
    id,
    type,
    title: detail.title || detail.name || '',
    originalTitle: detail.original_title || detail.original_name || '',
    titles: collectTitles(detail, type),
    year: toInt(String(detail.release_date || detail.first_air_date || '').slice(0, 4), 0),
    originalLanguage: detail.original_language || '',
    overview: detail.overview || '',
    season: seasonNumber,
    episode: episodeNumber,
    episodeTitle: '',
    episodeAirDate: '',
    absoluteEpisode: episodeNumber,
    seasonEpisodeCounts: {},
    detail,
  };

  if (type === 'tv') {
    const seasons = Array.isArray(detail.seasons) ? detail.seasons : [];
    let absolute = episodeNumber;
    for (const s of seasons) {
      const n = toInt(s.season_number, -1);
      if (n > 0 && n < seasonNumber) {
        absolute += toInt(s.episode_count, 0);
      }
      if (n >= 0) result.seasonEpisodeCounts[n] = toInt(s.episode_count, 0);
    }
    result.absoluteEpisode = absolute;

    if (seasonNumber >= 0 && episodeNumber > 0) {
      try {
        const seasonData = await tmdb(`/tv/${id}/season/${seasonNumber}`);
        const ep = (seasonData.episodes || []).find((e) => toInt(e.episode_number, -1) === episodeNumber);
        if (ep) {
          result.episodeTitle = ep.name || '';
          result.episodeAirDate = ep.air_date || '';
        }
      } catch (_) {
        // Episode metadata is optional; title/year matching still works.
      }
    }
  }

  return result;
}

export function tmdbTitle(media, preferred) {
  return (media && (media[preferred] || media.title)) || '';
}
