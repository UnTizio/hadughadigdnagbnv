import { getJson, getText } from '../http.js';
import { decodeBase64 } from '../util.js';
import { bestMediaUrl, embedHeaders, embedResult, mediaType, mediaUrlsFromText, originOf, unwrapHtml } from './media.js';

function queryValue(query, key) {
  const match = String(query || '').match(new RegExp(`(?:^|&)${key}=([^&#]*)`, 'i'));
  return match ? decodeURIComponent(match[1]) : '';
}

function xorBase64(encoded, key) {
  const raw = decodeBase64(encoded);
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    out += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return out;
}

function objectField(block, key) {
  const match = String(block || '').match(new RegExp(`(?:^|[,{\\s])["']?${key}["']?\\s*:\\s*(?:"([^"]*)"|'([^']*)'|(\\d+))`));
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : '';
}

/**
 * Resolve the JWPlayer/Vidstack embed platform used by AnimeSaturn and AnimeMars:
 * /embed/<id>?token=...&expires=... -> /embed/<id>/playlist -> XOR payload.
 */
export async function extractJwPlayerPlaylist(embedUrl, options = {}) {
  const match = String(embedUrl || '').match(/^(https?:\/\/[^/]+)\/embed\/(\d+)\?([^#]*)/i);
  if (!match) return null;
  const origin = match[1];
  const id = match[2];
  const query = match[3];
  const token = queryValue(query, 'token');
  const expires = queryValue(query, 'expires');
  if (!token || !expires) return null;
  const playlistUrl = `${origin}/embed/${id}/playlist?token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}`;
  const data = await getJson(playlistUrl, {
    headers: { ...(options.headers || {}), Referer: embedUrl, Accept: '*/*' },
    timeout: options.timeout || 15000,
  });
  const decoded = data?.d ? xorBase64(data.d, token) : '';
  const urls = mediaUrlsFromText(decoded, origin);
  for (const key of ['url', 'src', 'file', 'hls']) {
    if (data?.[key]) urls.push(...mediaUrlsFromText(String(data[key]), origin));
  }
  const media = bestMediaUrl(urls);
  if (!media) return null;
  const headers = embedHeaders(embedUrl, options, { Referer: options.referer || `${origin}/`, Origin: origin });
  return { url: media, type: mediaType(media), headers, extractor: 'jwplayer' };
}

export async function parseJwPlayerPlatform(html, pageUrl, options = {}) {
  const block = (String(html || '').match(/window\.__E\s*=\s*\{([\s\S]*?)\}\s*;/) || [])[1];
  if (!block) return null;
  const id = objectField(block, 'i');
  const token = objectField(block, 'k');
  const expires = objectField(block, 'e');
  const origin = originOf(pageUrl);
  if (!id || !token || !expires || !origin) return null;
  const embedUrl = `${origin}/embed/${id}?token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}`;
  return extractJwPlayerPlaylist(embedUrl, options);
}

export function parseJwPlayerConfig(html, pageUrl) {
  const text = unwrapHtml(html);
  const start = text.search(/jwplayer\s*\(/i);
  const block = start >= 0 ? text.slice(start, start + 60000) : text;
  const urls = [];
  for (const match of block.matchAll(/["']?(?:file|src|hls|url|source|playlist)["']?\s*:\s*["']([^"']+)["']/gi)) {
    urls.push(...mediaUrlsFromText(match[1], pageUrl));
  }
  urls.push(...mediaUrlsFromText(block, pageUrl));
  const media = bestMediaUrl(urls);
  return media ? { url: media, type: mediaType(media), extractor: 'jwplayer' } : null;
}

export async function extractJwPlayer(url, options = {}) {
  const html = await getText(url, {
    headers: { ...(options.headers || {}), Accept: '*/*' },
    timeout: options.timeout || 15000,
  });
  const platform = await parseJwPlayerPlatform(html, url, options);
  if (platform) return platform;
  const parsed = parseJwPlayerConfig(html, url);
  return parsed ? embedResult(parsed.url, url, options, 'jwplayer') : null;
}
