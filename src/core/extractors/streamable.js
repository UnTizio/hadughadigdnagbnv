import { getJson, getText } from '../http.js';
import { bestMediaUrl, embedResult, mediaType, mediaUrlsFromText, normalizeMediaUrl, unwrapHtml } from './media.js';

function streamableId(url) {
  const match = String(url || '').match(/streamable\.com\/(?:(?:e|o|v)\/)?([A-Za-z0-9]+)/i);
  return match ? match[1] : '';
}

export function parseStreamable(html, pageUrl) {
  const text = unwrapHtml(html);
  const urls = [];
  for (const match of text.matchAll(/["'](?:video_url|videoUrl|src|url|file)["']\s*:\s*["']([^"']+)["']/gi)) {
    urls.push(...mediaUrlsFromText(match[1], pageUrl));
  }
  urls.push(...mediaUrlsFromText(text, pageUrl));
  const media = bestMediaUrl(urls);
  return media ? { url: media, type: mediaType(media), extractor: 'streamable' } : null;
}

function apiMedia(data) {
  const urls = [];
  const files = data?.files || {};
  for (const key of ['mp4', 'mp4-hd', 'mp4-mobile', 'hls']) {
    const entry = files[key];
    const value = typeof entry === 'string' ? entry : entry?.url;
    if (value) urls.push(normalizeMediaUrl(value, 'https://streamable.com/'));
  }
  for (const key of ['video_url', 'videoUrl', 'url', 'src']) {
    if (typeof data?.[key] === 'string') urls.push(normalizeMediaUrl(data[key], 'https://streamable.com/'));
  }
  return bestMediaUrl(urls.filter(Boolean));
}

export async function extractStreamable(url, options = {}) {
  const id = streamableId(url);
  if (!id) return null;
  const headers = { ...(options.headers || {}), Referer: 'https://streamable.com/', Accept: '*/*' };
  try {
    const html = await getText(`https://streamable.com/e/${id}`, { headers, timeout: options.timeout || 15000 });
    const parsed = parseStreamable(html, url);
    if (parsed) return embedResult(parsed.url, url, options, 'streamable', { Referer: 'https://streamable.com/' });
  } catch (_) {
    // fall back to the API below
  }
  try {
    const data = await getJson(`https://api.streamable.com/videos/${id}`, { headers, timeout: options.timeout || 15000 });
    const media = apiMedia(data);
    return media ? embedResult(media, url, options, 'streamable', { Referer: 'https://streamable.com/' }) : null;
  } catch (_) {
    return null;
  }
}
