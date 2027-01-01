import { HttpError, getJson, post, withQuery } from './http.js';
import { toInt, uniq } from './util.js';

const API = 'https://api.themoviedb.org/3';
const cache = new Map();

function apiKey() {
  const key = typeof globalThis !== 'undefined' ? globalThis.TMDB_API_KEY : '';
  if (!key) throw new HttpError('TMDB_API_KEY is not available in this runtime', 0, API);
  return String(key);
}

async function cached(key, loader) {
  if (!cache.has(key)) cache.set(key, loader());
  try {
    return await cache.get(key);
  } catch (err) {
    cache.delete(key);
    throw err;
  }
}

async function tmdb(path, params = {}) {
  const url = withQuery(`${API}${path}`, { api_key: apiKey(), language: 'it-IT', ...params });
  return cached(url, () => getJson(url, { timeout: 15000 }));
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

function parseMediaId(value) {
  const raw = String(value ?? '').trim();
  if (/^\d+$/.test(raw)) return { source: 'tmdb', id: raw };
  const prefixed = raw.match(/^(tmdb|movie|series):(\d+)$/i);
  if (prefixed) return { source: 'tmdb', id: prefixed[2] };
  const external = raw.match(/^(kitsu|mal|anilist|anidb):(\d+)(?::\d+)?/i);
  if (external) return { source: external[1].toLowerCase(), id: external[2] };
  return null;
}

function externalMedia(source, data) {
  return {
    id: `${source}:${data.id || ''}`,
    title: data.title || '',
    originalTitle: data.originalTitle || data.title || '',
    titles: data.titles || uniq([data.title, data.originalTitle]),
    year: data.year || 0,
    imdbId: '',
    overview: '',
    genreIds: [16],
    originCountry: ['JP'],
    isAnime: true,
  };
}

async function kitsuMedia(id) {
  const url = `https://kitsu.io/api/edge/anime/${id}`;
  const json = await cached(url, () => getJson(url, { headers: { Accept: 'application/vnd.api+json' }, timeout: 15000 }));
  const a = json?.data?.attributes || {};
  const titles = uniq([
    a.canonicalTitle,
    a.titles?.en,
    a.titles?.en_jp,
    a.titles?.ja_jp,
    ...(Array.isArray(a.abbreviatedTitles) ? a.abbreviatedTitles : []),
  ].filter(Boolean));
  const title = a.canonicalTitle || a.titles?.en || a.titles?.en_jp || a.titles?.ja_jp || '';
  return externalMedia('kitsu', {
    id,
    title,
    originalTitle: a.titles?.ja_jp || a.titles?.en_jp || title,
    titles,
    year: toInt(String(a.startDate || '').slice(0, 4), 0),
  });
}

async function anilistMedia(id) {
  const key = `anilist:${id}`;
  const json = await cached(key, () => post('https://graphql.anilist.co', {
    query: 'query ($id: Int) { Media(id: $id, type: ANIME) { title { romaji english native } startDate { year } } }',
    variables: { id: toInt(id, 0) },
  }, {
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    timeout: 15000,
  }));
  const media = json?.data?.data?.Media;
  if (!media) throw new HttpError(`AniList id ${id} not found`, 404, 'https://graphql.anilist.co');
  const titles = uniq([media.title?.romaji, media.title?.english, media.title?.native].filter(Boolean));
  return externalMedia('anilist', {
    id,
    title: media.title?.romaji || media.title?.english || media.title?.native || '',
    originalTitle: media.title?.native || media.title?.romaji || '',
    titles,
    year: toInt(media.startDate?.year, 0),
  });
}

async function jikanMedia(id) {
  const url = `https://api.jikan.moe/v4/anime/${id}`;
  const json = await cached(url, () => getJson(url, { timeout: 15000 }));
  const d = json?.data || {};
  const titles = uniq([
    d.title,
    d.title_english,
    ...(Array.isArray(d.titles) ? d.titles.map((item) => item?.title) : []),
  ].filter(Boolean));
  const title = d.title || d.title_english || titles[0] || '';
  return externalMedia('mal', {
    id,
    title,
    originalTitle: d.title_japanese || d.title_english || title,
    titles,
    year: toInt(d.year, 0) || toInt(String(d.aired?.from || '').slice(0, 4), 0),
  });
}

async function resolveExternalMedia(source, id) {
  if (source === 'kitsu') return kitsuMedia(id);
  if (source === 'anilist') return anilistMedia(id);
  if (source === 'mal') return jikanMedia(id);
  throw new HttpError(`Unsupported media id "${source}:${id}"`, 0, API);
}

/**
 * Resolve a TMDB/anime id into the titles, year and episode metadata a site search needs.
 */
export async function resolveMedia(tmdbId, mediaType, season, episode) {
  const parsed = parseMediaId(tmdbId);
  if (!parsed) throw new HttpError('Invalid media id', 0, API);
  let type = /tv|series|show/i.test(String(mediaType || '')) ? 'tv' : 'movie';
  const rawSeason = toInt(season, 0);
  const hasSeason = rawSeason > 0;
  const seasonNumber = hasSeason ? rawSeason : 1;
  const rawEpisode = toInt(episode, 0);
  const episodeNumber = rawEpisode > 0 ? rawEpisode : 1;

  let detail = null;
  let base;
  if (parsed.source === 'tmdb') {
    const id = toInt(parsed.id, 0);
    if (!id) throw new HttpError('Invalid TMDB id', 0, API);
    detail = await tmdb(`/${type}/${id}`, { append_to_response: 'alternative_titles,external_ids' });
    const genreIds = (Array.isArray(detail.genres) ? detail.genres : [])
      .map((genre) => toInt(genre?.id, 0))
      .filter(Boolean);
    const originCountry = Array.isArray(detail.origin_country) ? detail.origin_country : [];
    const originalLanguage = detail.original_language || '';
    base = {
      id,
      title: detail.title || detail.name || '',
      originalTitle: detail.original_title || detail.original_name || '',
      titles: collectTitles(detail, type),
      year: toInt(String(detail.release_date || detail.first_air_date || '').slice(0, 4), 0),
      originalLanguage,
      originCountry,
      genreIds,
      isAnime: genreIds.includes(16) && (originalLanguage === 'ja' || originCountry.includes('JP')),
      imdbId: detail.external_ids?.imdb_id || '',
      overview: detail.overview || '',
    };
  } else {
    const ext = await resolveExternalMedia(parsed.source, parsed.id);
    base = {
      ...ext,
      originalLanguage: '',
    };
    if (!mediaType) type = 'tv';
  }

  const result = {
    ...base,
    type,
    season: seasonNumber,
    episode: episodeNumber,
    episodeTitle: '',
    episodeAirDate: '',
    absoluteEpisode: episodeNumber,
    seasonEpisodeCounts: {},
    detail,
  };

  if (type === 'tv' && detail) {
    const seasons = Array.isArray(detail.seasons) ? detail.seasons : [];
    let absolute = episodeNumber;
    if (hasSeason) {
      for (const s of seasons) {
        const n = toInt(s.season_number, -1);
        if (n > 0 && n < seasonNumber) absolute += toInt(s.episode_count, 0);
        if (n >= 0) result.seasonEpisodeCounts[n] = toInt(s.episode_count, 0);
      }
    }
    result.absoluteEpisode = absolute;
  }

  return result;
}

export function isAnimeMedia(media) {
  return Boolean(media?.isAnime);
}

export function tmdbTitle(media, preferred) {
  return (media && (media[preferred] || media.title)) || '';
}
