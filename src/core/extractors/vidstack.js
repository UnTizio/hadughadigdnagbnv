import { getText } from '../http.js';
import { bestMediaUrl, embedResult, mediaType, mediaUrlsFromText, normalizeMediaUrl, unwrapHtml } from './media.js';

export function parseVidstack(html, pageUrl) {
  const text = unwrapHtml(html);
  const urls = [];
  for (const match of text.matchAll(/\b(?:src|data-src|data-video|data-stream|file)\s*=\s*["']([^"']+)["']/gi)) {
    const value = match[1];
    if (/\.(?:m3u8|mp4)(\?|$)/i.test(value)) {
      urls.push(normalizeMediaUrl(value, pageUrl));
    } else {
      urls.push(...mediaUrlsFromText(value, pageUrl));
    }
  }
  for (const match of text.matchAll(/["'](?:src|file|url|stream|hls)["']?\s*[:=]\s*["']([^"']+)["']/gi)) {
    urls.push(...mediaUrlsFromText(match[1], pageUrl));
  }
  urls.push(...mediaUrlsFromText(text, pageUrl));
  const media = bestMediaUrl(urls.filter(Boolean));
  return media ? { url: media, type: mediaType(media), extractor: 'vidstack' } : null;
}

export async function extractVidstack(url, options = {}) {
  const html = await getText(url, {
    headers: { ...(options.headers || {}), Accept: '*/*' },
    timeout: options.timeout || 15000,
  });
  const parsed = parseVidstack(html, url);
  return parsed ? embedResult(parsed.url, url, options, 'vidstack') : null;
}
