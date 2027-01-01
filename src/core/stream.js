import { DEFAULT_UA, getText } from './http.js';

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
  if (input.provider || input.audio || input.episodeTitle || input.siteTitle) {
    stream._meta = {
      provider: input.provider || '',
      audio: input.audio || '',
      episodeTitle: input.episodeTitle || '',
      siteTitle: input.siteTitle || '',
    };
  }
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

export function formatAudioLabel(audio) {
  const raw = String(audio || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (upper === 'DUB' || upper === 'DUB ITA' || upper === 'DUBBED' || upper === 'DOPPIAGGIO') return 'DUB 🇮🇹';
  if (upper === 'SUB' || upper === 'SUB ITA' || upper === 'SUBBED' || upper === 'SOTTOTITOLI') return 'SUB';
  return raw;
}

export function formatStreamName(provider, audio, quality) {
  return [provider, formatAudioLabel(audio), quality || 'Auto'].filter(Boolean).join(' - ');
}

/** Highest resolution advertised by an HLS master playlist, or '' for a media playlist. */
export function parseMasterPlaylistQuality(text) {
  let best = 0;
  for (const match of String(text || '').matchAll(/RESOLUTION=\d+x(\d+)/gi)) {
    best = Math.max(best, Number(match[1]) || 0);
  }
  if (!best) {
    for (const match of String(text || '').matchAll(/NAME="[^"]*?\b(\d{3,4})p\b[^"]*"/gi)) {
      best = Math.max(best, Number(match[1]) || 0);
    }
  }
  return best ? `${best}p` : '';
}

export async function resolveStreamQuality(stream, options = {}) {
  if (stream.quality && stream.quality !== 'Auto') return stream.quality;
  if (stream.type !== 'hls' || !/\.m3u8|\/playlist\//i.test(stream.url)) return stream.quality || 'Auto';
  try {
    const text = await getText(stream.url, { headers: stream.headers, timeout: options.timeout || 10000 });
    return parseMasterPlaylistQuality(text) || stream.quality || 'Auto';
  } catch (_) {
    return stream.quality || 'Auto';
  }
}

function qualityRank(quality) {
  const s = String(quality || '').toLowerCase();
  if (/2160|4k|uhd/.test(s)) return 10;
  if (/1440/.test(s)) return 20;
  if (/1080/.test(s)) return 30;
  if (s === 'auto' || /adaptive/.test(s)) return 40;
  if (/720/.test(s)) return 50;
  if (/480/.test(s)) return 60;
  if (/360/.test(s)) return 70;
  if (/240/.test(s)) return 80;
  return 55;
}

/** Resolve quality, build the final provider label and attach the fetched episode title. */
export async function finalizeStreams(streams, context = {}) {
  const list = cleanStreams(streams);
  const cache = new Map();
  const probeQuality = context.probeQuality !== false;
  const qualities = await Promise.all(list.map(async (stream) => {
    if (stream.quality && stream.quality !== 'Auto') return stream.quality;
    if (!probeQuality) return stream.quality || 'Auto';
    let pending = cache.get(stream.url);
    if (!pending) {
      pending = resolveStreamQuality(stream, context);
      cache.set(stream.url, pending);
    }
    return (await pending) || stream.quality || 'Auto';
  }));
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const stream = list[i];
    const meta = stream._meta || {};
    const provider = meta.provider || context.provider || '';
    const audio = meta.audio || context.audio || '';
    const episodeTitle = meta.episodeTitle || context.episodeTitle || '';
    if (qualities[i]) stream.quality = qualities[i];
    if (provider) stream.name = formatStreamName(provider, audio, stream.quality);
    if (episodeTitle && !String(stream.title || '').includes(episodeTitle)) {
      stream.title = [episodeTitle, stream.title].filter(Boolean).join(' · ');
    }
    delete stream._meta;
    out.push(stream);
  }
  const ordered = out
    .map((stream, order) => ({ stream, order, rank: qualityRank(stream.quality) }))
    .sort((left, right) => left.rank - right.rank || left.order - right.order)
    .map((entry) => entry.stream);
  return cleanStreams(ordered);
}
