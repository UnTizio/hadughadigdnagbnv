import { DEFAULT_UA } from './http.js';

export function detectQuality(text) {
  const s = String(text || '').toLowerCase();
  if (/2160|\b4k\b|\buhd\b/.test(s)) return '2160p';
  if (/1440/.test(s)) return '1440p';
  if (/1080|\bfhd\b/.test(s)) return '1080p';
  if (/720|\bhd\b/.test(s)) return '720p';
  if (/480/.test(s)) return '480p';
  if (/360/.test(s)) return '360p';
  if (/240/.test(s)) return '240p';
  return '';
}

export function detectType(url, type) {
  if (type) return String(type).toLowerCase();
  if (/\.m3u8(\?|$)/i.test(url) || /\/playlist\//i.test(url)) return 'hls';
  if (/\.mpd(\?|$)/i.test(url)) return 'dash';
  return 'mp4';
}

export function normalizeHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (value !== undefined && value !== null && String(value).trim()) out[key] = String(value);
  }
  const hasUa = Object.keys(out).some((key) => key.toLowerCase() === 'user-agent');
  if (!hasUa) out['User-Agent'] = DEFAULT_UA;
  return out;
}

export function makeStream(input) {
  if (!input || !input.url || !/^https?:\/\//i.test(String(input.url))) return null;
  const url = String(input.url);
  const quality = detectQuality(input.quality) || detectQuality(input.title) || detectQuality(url) || 'Auto';
  const type = detectType(url, input.type);
  const headers = normalizeHeaders(input.headers);
  const name = input.name || 'Stream';
  const title = input.title || quality;
  const stream = {
    name,
    title,
    url,
    quality,
    type,
    headers,
  };
  if (Array.isArray(input.subtitles) && input.subtitles.length) {
    stream.subtitles = input.subtitles
      .filter((sub) => sub && sub.url)
      .map((sub) => ({
        url: String(sub.url),
        language: sub.language || sub.lang || 'und',
        name: sub.name || sub.label || sub.language || 'Sub',
      }));
  }
  return stream;
}

export function cleanStreams(streams) {
  const seen = new Set();
  const out = [];
  for (const stream of streams || []) {
    if (!stream || !stream.url) continue;
    const key = `${stream.url}|${stream.name}|${stream.quality}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(stream);
  }
  return out;
}

export function streamLabel(provider, language) {
  return language ? `${provider} · ${language}` : provider;
}
