import { getJson } from '../core/http.js';
import { resolveMedia } from '../core/tmdb.js';
import { buildSearchQueries, rankMatches } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq, mapLimit } from '../core/util.js';

const API = 'https://api.arte.tv/api';
const COLLECTION_ZONE = 'adcc5a2e-85f2-4dfb-9fc6-72755ff56267';
const LANG_CODES = ['it', 'en', 'fr', 'de', 'es', 'pl'];
const LANG_NAMES = {
  it: 'Italiano',
  en: 'English',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  pl: 'Polski',
};
const COUNTRIES = { it: 'IT', en: 'GB', fr: 'FR', de: 'DE', es: 'ES', pl: 'PL' };

export function onSettings() {
  return [
    {
      type: 'select',
      key: 'language',
      label: 'Lingua',
      defaultValue: 'it',
      options: LANG_CODES.map((code) => ({ label: LANG_NAMES[code], value: code })),
    },
  ];
}

function currentLang() {
  const value = String((globalThis.SCRAPER_SETTINGS || {}).language || 'it').toLowerCase();
  return LANG_CODES.includes(value) ? value : 'it';
}

function itemTitles(item) {
  const title = String(item?.title || '').trim();
  const subtitle = String(item?.subtitle || '').trim();
  return uniq([title, subtitle, title && subtitle ? `${title} - ${subtitle}` : '']);
}

function itemYear(item) {
  const match = String(item?.availability?.start || '').match(/^(\d{4})/);
  return match ? toInt(match[1]) : 0;
}

function itemInfo(item) {
  return { titles: itemTitles(item), year: itemYear(item) };
}

function isCollection(item) {
  const id = String(playerIdOf(item) || '');
  return Boolean(item?.kind?.isCollection) || /^RC-/i.test(id);
}

function playerIdOf(item) {
  if (!item) return '';
  if (item.player?.id) return String(item.player.id);
  const fromUrl = String(item.url || '').match(/\/videos\/([^/]+)\//);
  if (fromUrl) return fromUrl[1];
  return String(item.id || '').replace(/_[a-z]{2}$/i, '');
}

function episodeFromText(item) {
  const text = `${item?.subtitle || ''} ${item?.title || ''}`;
  const match = text.match(/\((\d+)\s*\/\s*\d+\)/);
  return match ? toInt(match[1]) : 0;
}

function episodeNumberOf(item, index = 0) {
  return toInt(item?.episodeInfo?.episode, 0) || episodeFromText(item) || toInt(item?.episodeInfo?.absoluteEpisode, 0) || index + 1;
}

async function searchArte(query, lang) {
  const url = `${API}/emac/v4/${lang}/web/pages/SEARCH/?page=1&query=${encodeURIComponent(query)}`;
  const data = await getJson(url, { timeout: 15000 });
  const items = [];
  for (const zone of Array.isArray(data?.zones) ? data.zones : []) {
    for (const item of zone?.content?.data || []) {
      if (!item || item.kind?.code === 'EXTERNAL') continue;
      if (!playerIdOf(item)) continue;
      items.push(item);
    }
  }
  return items;
}

async function findItem(media, mediaType, lang) {
  const queries = buildSearchQueries(media, { limit: 8 });
  const seen = new Map();
  const addItems = (items) => {
    for (const item of items) {
      const key = playerIdOf(item) || item.url;
      if (key && !seen.has(key)) seen.set(key, item);
    }
  };
  for (let start = 0; start < queries.length; start += 3) {
    const batch = queries.slice(start, start + 3);
    const results = await Promise.all(batch.map((query) => searchArte(query, lang).catch((err) => {
      console.warn(`[Arte] search "${query}" failed: ${err.message}`);
      return [];
    })));
    for (const items of results) addItems(items);
    const all = [...seen.values()];
    if (mediaType === 'tv') {
      const bestCollection = rankMatches(media, all.filter(isCollection), itemInfo)[0];
      if (bestCollection && bestCollection.score >= 0.86) return bestCollection.item;
    }
    const best = rankMatches(media, all, itemInfo)[0];
    if (best && best.score >= 0.9) return best.item;
  }
  const all = [...seen.values()];
  if (!all.length) return null;

  if (mediaType === 'tv') {
    const collections = all.filter(isCollection);
    const bestCollection = rankMatches(media, collections, itemInfo)[0];
    if (bestCollection) return bestCollection.item;
  }
  const best = rankMatches(media, all, itemInfo)[0];
  return best ? best.item : null;
}

async function fetchCollectionPage(collectionId, lang, page) {
  const country = COUNTRIES[lang] || 'IT';
  const url = `${API}/emac/v4/${lang}/web/zones/${COLLECTION_ZONE}/content?abv=A&authorizedCountry=${country}&collectionId=${encodeURIComponent(collectionId)}&page=${page}&pageId=collection&type=collection&zoneIndexInPage=1`;
  return getJson(url, { timeout: 15000 });
}

async function fetchCollection(collectionId, lang) {
  const items = [];
  const addPage = (data) => {
    for (const item of Array.isArray(data?.data) ? data.data : []) {
      if (item && item.type !== 'trailer') items.push(item);
    }
  };
  const first = await fetchCollectionPage(collectionId, lang, 1);
  addPage(first);
  const total = toInt(first?.pagination?.pages ?? first?.pagination?.totalPages, 1);
  const pages = Math.min(Math.max(total, 1), 20);
  if (pages > 1) {
    const rest = await mapLimit(
      Array.from({ length: pages - 1 }, (_, index) => index + 2),
      4,
      (page) => fetchCollectionPage(collectionId, lang, page).catch(() => null)
    );
    for (const data of rest) if (data) addPage(data);
  }
  return items;
}

async function pickEpisode(media, item, lang) {
  const season = media.season || 1;
  const episode = media.episode || 1;

  if (!isCollection(item)) {
    const epNo = episodeFromText(item) || toInt(item?.episodeInfo?.episode, 0);
    if ((epNo && epNo !== episode) || season !== 1) return null;
    return item;
  }

  const collectionId = playerIdOf(item);
  let episodes;
  try {
    episodes = await fetchCollection(collectionId, lang);
  } catch (err) {
    console.warn(`[Arte] collection ${collectionId} failed: ${err.message}`);
    return null;
  }
  if (!episodes.length) return null;

  const hasSeasons = episodes.some((ep) => toInt(ep?.episodeInfo?.season, 0) > 0);
  let pool = episodes;
  if (hasSeasons) {
    const bySeason = episodes.filter((ep) => toInt(ep?.episodeInfo?.season, 0) === season);
    if (bySeason.length) pool = bySeason;
  }

  let found = pool.find((ep, index) => episodeNumberOf(ep, index) === episode);
  if (!found && season > 1) {
    const absolute = toInt(media.absoluteEpisode, episode);
    found = episodes.find((ep) => toInt(ep?.episodeInfo?.absoluteEpisode, 0) === absolute);
  }
  return found || null;
}

function versionScore(version, lang) {
  let score = 0;
  if (version?.audioLanguage === lang) score += 4;
  if (version?.subtitleLanguage === lang) score += 2;
  if (String(version?.code || '').toUpperCase().includes(`[${lang.toUpperCase()}]`)) score += 1;
  return score;
}

async function streamsForId(playerId, lang, episodeTitle) {
  const url = `${API}/player/v2/config/${lang}/${encodeURIComponent(playerId)}`;
  let attrs;
  try {
    const data = await getJson(url, { timeout: 15000 });
    attrs = data?.data?.attributes;
  } catch (err) {
    console.warn(`[Arte] player config ${playerId} failed: ${err.message}`);
    return [];
  }
  if (!attrs) return [];
  const streams = Array.isArray(attrs.streams) ? attrs.streams : [];
  if (!streams.length) {
    console.warn(`[Arte] no streams for ${playerId}${attrs.error?.code ? ` (${attrs.error.code})` : ''}`);
    return [];
  }

  const audio = LANG_NAMES[lang] || lang;
  const ranked = streams.map((stream, index) => {
    const versions = Array.isArray(stream.versions) ? stream.versions : [];
    let matchScore = 0;
    let bestVersion = versions[0] || {};
    versions.forEach((version, vi) => {
      const score = versionScore(version, lang) + (vi === 0 ? 0.5 : 0);
      if (score > matchScore) {
        matchScore = score;
        bestVersion = version;
      }
    });
    const quality = stream.mainQuality?.label || stream.mainQuality?.code || '';
    const title = [bestVersion.label, quality].filter(Boolean).join(' · ') || quality;
    const isHls = /\.m3u8(\?|$)/i.test(String(stream.url || '')) || /HLS/i.test(String(stream.protocol || ''));
    const result = makeStream({
      url: stream.url,
      name: 'Arte',
      title,
      quality,
      type: isHls ? 'hls' : undefined,
      provider: 'Arte',
      audio,
      episodeTitle,
      headers: { Referer: 'https://www.arte.tv/', Origin: 'https://www.arte.tv' },
    });
    return { result, matchScore, index };
  }).filter((entry) => entry.result);

  ranked.sort((a, b) => b.matchScore - a.matchScore || a.index - b.index);
  return ranked.map((entry) => entry.result);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  const lang = currentLang();
  const audio = LANG_NAMES[lang] || lang;
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const type = /tv|series|show/i.test(String(mediaType || media.type || '')) ? 'tv' : 'movie';

    const item = await findItem(media, type, lang);
    if (!item) {
      console.warn(`[Arte] no match for "${media.title}" (${media.year})`);
      return results;
    }

    const target = type === 'tv' ? await pickEpisode(media, item, lang) : item;
    if (!target) {
      console.warn(`[Arte] episode S${media.season}E${media.episode} not found for "${media.title}"`);
      return results;
    }

    const playerId = playerIdOf(target);
    if (!playerId) {
      console.warn('[Arte] matched item has no player id');
      return results;
    }
    const episodeTitle = type === 'tv'
      ? [target?.title, target?.subtitle].filter(Boolean).join(' - ') || `Episodio ${media.episode || 1}`
      : (target?.title || media.title);
    results.push(...await streamsForId(playerId, lang, episodeTitle));
  } catch (err) {
    console.warn(`[Arte] ${err?.message || err}`);
  }
  return finalizeStreams(results, { provider: 'Arte', audio });
}
