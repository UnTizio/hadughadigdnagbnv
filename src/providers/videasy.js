import { getText, post } from '../core/http.js';
import { resolveMedia } from '../core/tmdb.js';
import { makeStream, finalizeStreams } from '../core/stream.js';

const API = 'https://enc-dec.app/api';
const SOURCE_API = 'https://api.videasy.net/meine/sources-with-title';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

function headers(extra = {}) {
  return { 'User-Agent': UA, Accept: '*/*', ...extra };
}

export function buildVideoEasyUrl(media, tmdbId) {
  const title = String(media.originalTitle || media.title || '');
  const doubleEncodedTitle = encodeURIComponent(encodeURIComponent(title).replace(/\+/g, '%20'));
  const params = {
    title: doubleEncodedTitle,
    mediaType: media.type,
    year: media.year || '',
    tmdbId: String(tmdbId),
    imdbId: media.imdbId || '',
    language: 'italian',
  };
  if (media.type === 'tv') {
    params.seasonId = String(media.season || 1);
    params.episodeId = String(media.episode || 1);
  }
  const query = Object.entries(params)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return `${SOURCE_API}?${query}`;
}

export function parseVideoEasySources(result, media) {
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  return sources.map((source) => {
    const url = String(source?.url || '');
    if (!/^https?:\/\//i.test(url)) return null;
    const quality = String(source?.quality || '').trim();
    return makeStream({
      url,
      name: 'VideoEasy',
      title: quality || 'VideoEasy',
      quality: quality || 'Auto',
      provider: 'VideoEasy',
      audio: 'DUB',
      episodeTitle: media.type === 'tv' ? `S${media.season || 1}E${media.episode || 1}` : '',
      headers: headers({
        Referer: 'https://api.videasy.net/',
        Origin: 'https://player.videasy.net',
      }),
    });
  }).filter(Boolean);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  if (!/^\d+$/.test(String(tmdbId ?? ''))) return results;
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const url = buildVideoEasyUrl(media, tmdbId);
    const encrypted = await getText(url, { headers: headers(), timeout: 15000 });
    if (!encrypted || !encrypted.trim()) return results;
    const response = await post(`${API}/dec-videasy`, { text: encrypted, id: String(tmdbId) }, {
      headers: headers({ 'Content-Type': 'application/json' }),
      timeout: 15000,
    });
    let result = response.data?.result;
    if (typeof result === 'string') {
      try {
        result = JSON.parse(result);
      } catch (_) {
        result = null;
      }
    }
    results.push(...parseVideoEasySources(result, media));
  } catch (err) {
    console.warn('[VideoEasy]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'VideoEasy', audio: 'DUB' });
}
