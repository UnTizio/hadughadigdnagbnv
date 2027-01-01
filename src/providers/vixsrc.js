import { extractVixSrc } from '../core/extractors/vixsrc.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt } from '../core/util.js';

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const id = toInt(tmdbId, 0);
    if (!id) return results;
    const isTv = /tv|series|show/i.test(String(mediaType || ''));
    const pageUrl = isTv
      ? `https://vixsrc.to/tv/${id}/${toInt(season, 1) || 1}/${toInt(episode, 1) || 1}?lang=it`
      : `https://vixsrc.to/movie/${id}?lang=it`;
    const resolved = await extractVixSrc(pageUrl);
    const stream = makeStream({
      url: resolved.url,
      name: 'VixSrc',
      title: 'VixSrc',
      quality: 'Auto',
      type: 'hls',
      provider: 'VixSrc',
      audio: 'DUB',
      episodeTitle: isTv ? `S${toInt(season, 1) || 1}E${toInt(episode, 1) || 1}` : '',
      headers: resolved.headers,
    });
    if (stream) results.push(stream);
  } catch (err) {
    console.warn('[VixSrc]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'VixSrc', audio: 'DUB', probeQuality: false });
}
