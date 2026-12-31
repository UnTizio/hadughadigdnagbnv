import { getJson } from '../http.js';
import { extractVixCloud } from './vixcloud.js';

/** Resolve a vixsrc.to /tv/<tmdb>/<season>/<episode> or /movie/<tmdb> page to an HLS playlist. */
export async function extractVixSrc(url, options = {}) {
  const match = String(url).match(/vixsrc\.to\/(tv|movie)\/([^/?#]+)(?:\/([^/?#]+)\/([^/?#]+))?/i);
  if (!match) throw new Error('VixSrc: unsupported URL');
  const [, type, id, season, episode] = match;
  const apiUrl = type === 'tv'
    ? `https://vixsrc.to/api/tv/${id}/${season}/${episode}?lang=it`
    : `https://vixsrc.to/api/movie/${id}?lang=it`;
  const data = await getJson(apiUrl, {
    headers: { Accept: 'application/json', Referer: 'https://vixsrc.to/', ...(options.headers || {}) },
    timeout: options.timeout || 20000,
  });
  const src = data?.src;
  if (!src) throw new Error('VixSrc: no embed in API response');
  const embedUrl = new URL(src, 'https://vixsrc.to/').href;
  const resolved = await extractVixCloud(embedUrl, {
    referer: 'https://vixsrc.to/',
    timeout: options.timeout || 20000,
  });
  resolved.headers = { ...resolved.headers, Origin: 'https://vixsrc.to', Referer: 'https://vixsrc.to/' };
  return resolved;
}

export default extractVixSrc;
