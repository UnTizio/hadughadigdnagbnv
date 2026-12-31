import { absoluteUrl } from '../http.js';
import { decodeJsEscapes, unpackJs, uniq } from '../util.js';

export function unwrapHtml(html) {
  let text = decodeJsEscapes(String(html || ''));
  try {
    const unpacked = unpackJs(text);
    if (unpacked && unpacked !== text) text += `\n${decodeJsEscapes(unpacked)}`;
  } catch (_) {
    // keep the original markup when unpacking fails
  }
  return text;
}

export function normalizeMediaUrl(value, base = '') {
  let url = String(value || '').trim().replace(/&amp;/g, '&').replace(/\\\//g, '/');
  if (!url) return '';
  if (url.startsWith('//')) url = `https:${url}`;
  if (!/^https?:\/\//i.test(url)) {
    if (!base || !/^\.{0,2}\//.test(url)) return '';
    url = absoluteUrl(base, url);
  }
  return /^https?:\/\//i.test(url) ? url : '';
}

export function mediaUrlsFromText(text, base = '') {
  const source = String(text || '');
  const found = [];
  const push = (value) => {
    const url = normalizeMediaUrl(value, base);
    if (url) found.push(url);
  };
  for (const match of source.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?/gi)) push(match[0]);
  for (const match of source.matchAll(/(?:^|["'(=\s])(\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?)/gi)) push(match[1]);
  for (const match of source.matchAll(/["']((?:\/|\.\.?\/)[^"'\s<>\\]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?)["']/gi)) push(match[1]);
  return uniq(found);
}

export function bestMediaUrl(urls) {
  const list = Array.isArray(urls) ? urls.filter(Boolean) : [urls].filter(Boolean);
  return list.find((url) => /master/i.test(url))
    || list.find((url) => /\.m3u8(\?|$)/i.test(url) || /\/playlist\//i.test(url))
    || list[0]
    || '';
}

export function mediaType(url) {
  return /\.m3u8(\?|$)/i.test(String(url || '')) || /\/playlist\//i.test(String(url || '')) ? 'hls' : 'mp4';
}

export function originOf(url) {
  const match = String(url || '').match(/^https?:\/\/[^/]+/i);
  return match ? match[0] : '';
}

export function embedHeaders(pageUrl, options = {}, extra = {}) {
  const headers = {
    ...(options.headers || {}),
    Referer: options.referer || pageUrl,
    Accept: '*/*',
    ...extra,
  };
  return headers;
}

export function embedResult(url, pageUrl, options = {}, extractor = 'embed', extraHeaders = {}) {
  const media = normalizeMediaUrl(url, pageUrl);
  if (!media) return null;
  return {
    url: media,
    type: mediaType(media),
    headers: embedHeaders(pageUrl, options, extraHeaders),
    extractor,
  };
}
