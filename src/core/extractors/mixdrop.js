import { getText } from '../http.js';
import { bestMediaUrl, embedResult, mediaType, mediaUrlsFromText, normalizeMediaUrl, originOf, unwrapHtml } from './media.js';

export function parseMixDrop(html, pageUrl) {
  const text = unwrapHtml(html);
  const candidates = [];
  const patterns = [
    /MDCore\.wurl\s*=\s*["']([^"']+)["']/i,
    /\bwurl\s*:\s*["']([^"']+)["']/i,
    /\bfile\s*:\s*["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) candidates.push(match[1]);
  }
  candidates.push(...mediaUrlsFromText(text, pageUrl));
  const media = bestMediaUrl(candidates.map((value) => normalizeMediaUrl(value, pageUrl)).filter(Boolean));
  return media ? { url: media, type: mediaType(media), extractor: 'mixdrop' } : null;
}

export async function extractMixDrop(url, options = {}) {
  const origin = originOf(url);
  const html = await getText(url, {
    headers: { ...(options.headers || {}), Referer: origin ? `${origin}/` : url, Accept: '*/*' },
    timeout: options.timeout || 15000,
  });
  const parsed = parseMixDrop(html, url);
  return parsed ? embedResult(parsed.url, url, options, 'mixdrop', { Referer: origin ? `${origin}/` : url }) : null;
}
