import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

/** Load a built provider in Node with the same globals Nuvio injects. */
export function loadProvider(id, options = {}) {
  const key = options.tmdbKey || process.env.TMDB_API_KEY || 'test-key';
  globalThis.TMDB_API_KEY = key;
  globalThis.SCRAPER_ID = id;
  globalThis.SCRAPER_SETTINGS = options.settings || {};
  const full = path.join(root, 'providers', `${id}.js`);
  delete require.cache[require.resolve(full)];
  const mod = require(full);
  const fn = mod.getStreams || mod.default?.getStreams;
  if (!fn || typeof fn !== 'function') throw new Error(`${id}: getStreams missing`);
  return { ...mod, getStreams: fn };
}

export async function callProvider(id, args, options = {}) {
  const mod = loadProvider(id, options);
  return mod.getStreams(...args);
}

/**
 * Replace only TMDB calls with a synthetic title/year so a provider can be tested
 * against its real site without shipping or borrowing an API key.
 */
export async function withMockTmdb(media, fn) {
  const realFetch = globalThis.fetch;
  const detail = (type) => {
    const base = {
      id: 1,
      overview: '',
      original_language: media.originalLanguage || 'en',
      origin_country: media.originCountry || (media.originalLanguage === 'ja' ? ['JP'] : []),
      genres: (media.genres || []).map((id) => ({ id })),
      alternative_titles: type === 'movie' ? { titles: [] } : { results: [] },
      translations: { translations: [] },
    };
    if (type === 'movie') {
      return {
        ...base,
        title: media.title,
        original_title: media.originalTitle || media.title,
        release_date: `${media.year || 2020}-01-01`,
      };
    }
    const total = media.seasons || 3;
    const episodes = media.seasonEpisodes || 12;
    return {
      ...base,
      name: media.title,
      original_name: media.originalTitle || media.title,
      first_air_date: `${media.year || 2020}-01-01`,
      seasons: Array.from({ length: total }, (_, i) => ({ season_number: i + 1, episode_count: episodes })),
    };
  };
  const seasonData = (season, count) => ({
    episodes: Array.from({ length: count }, (_, i) => ({
      episode_number: i + 1,
      name: `Episodio ${i + 1}`,
      air_date: `${Number(media.year || 2020) + Math.floor(season / 2)}-01-01`,
    })),
  });
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (url.startsWith('https://api.themoviedb.org/3/')) {
      const pathname = new URL(url).pathname;
      let body;
      const seasonMatch = pathname.match(/^\/3\/tv\/\d+\/season\/(\d+)$/);
      if (seasonMatch) body = seasonData(Number(seasonMatch[1]), media.seasonEpisodes || 12);
      else if (pathname.startsWith('/3/tv/')) body = detail('tv');
      else body = detail('movie');
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return realFetch(input, init);
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
  }
}
