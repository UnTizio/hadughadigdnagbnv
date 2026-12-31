import { getText, getJson, absoluteUrl, withQuery } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates, pickEpisodeFor } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq, decodeBase64 } from '../core/util.js';

const SITE = 'https://www.animesaturn.net';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

function cleanTitle(value) {
  return cleanText(value)
    .replace(/\s+Sub ITA$/i, '')
    .replace(/\s*\(ITA\)$/i, '')
    .replace(/\s+ITA$/i, '')
    .replace(/\s+Sub$/i, '')
    .trim();
}

async function searchSite(query) {
  const out = [];
  const seen = new Set();
  const add = (title, url, year) => {
    const clean = cleanTitle(title);
    if (!clean || !url || seen.has(url)) return;
    seen.add(url);
    out.push({ title: clean, url, year: toInt(year, 0) });
  };

  // Current site: JSON search API. An empty API result is valid; only fall back on request failure.
  try {
    const data = await getJson(withQuery(SITE + '/api/search', { q: query.trim() }), {
      headers: headers({ Referer: SITE + '/', Accept: 'application/json' }),
    });
    for (const r of data?.results || []) add(r.title, absoluteUrl(SITE + '/', r.url), r.year);
    return out;
  } catch (err) {
    console.warn('[AnimeSaturn] api search failed:', err.message);
  }

  // Fallbacks for older layouts.
  for (const url of [withQuery(SITE + '/filter', { key: query.trim() }), withQuery(SITE + '/animelist', { search: query.trim() })]) {
    try {
      const html = await getText(url, { headers: headers() });
      const $ = parseHtml(html);
      $('a[href*="/anime/"]').each((_, el) => {
        const href = $(el).attr('href') || '';
        if (!/\/anime\/[^/]+/.test(href)) return;
        const img = $(el).find('img').first();
        const title = img.attr('alt') || $(el).find('.ac__title, .title, h3').first().text() || $(el).text();
        add(title, absoluteUrl(SITE + '/', href), 0);
      });
      if (out.length) return out;
    } catch (err) {
      console.warn('[AnimeSaturn] search failed:', url, err.message);
    }
  }
  return out;
}

async function findAnimeCandidates(media) {
  const { candidates } = await findTitleCandidates(media, searchSite, (item) => ({
    titles: [item.title],
    year: item.year,
    url: item.url,
  }), {
    onError: (query, err) => console.warn('[AnimeSaturn] search failed:', query, err.message),
  });
  return candidates;
}

function parseEpisodes(html) {
  const $ = parseHtml(html);
  const episodes = [];
  const seen = new Set();
  $('a[href*="/episode/"], a[href*="/ep/"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const url = absoluteUrl(SITE + '/', href);
    if (!url || seen.has(url)) return;
    const text = cleanText($(el).text());
    const fromHref = href.match(/\/ep-(\d+)/i) || href.match(/\/ep\/(\d+)/i) || href.match(/\/episode\/[^/]+\/(\d+)/i);
    const number = toInt(fromHref?.[1], 0) || toInt((text.match(/\d+/) || [])[0], 0);
    if (!number) return;
    seen.add(url);
    episodes.push({ number, url, name: text || `Episodio ${number}` });
  });
  return episodes.sort((a, b) => a.number - b.number);
}

function xorDecode(encoded, key) {
  const raw = decodeBase64(encoded);
  let out = '';
  for (let i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  return out;
}

async function resolveSaturnEmbed(embedUrl) {
  const target = new URL(embedUrl);
  const idMatch = target.pathname.match(/\/embed\/(\d+)/);
  const token = target.searchParams.get('token') || '';
  const expires = target.searchParams.get('expires') || '';
  if (!idMatch || !token) throw new Error('AnimeSaturn: unsupported embed URL');
  const playlistUrl = `${target.origin}/embed/${idMatch[1]}/playlist?token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}`;
  const data = await getJson(playlistUrl, { headers: headers({ Referer: embedUrl, Accept: '*/*' }) });
  const encoded = data?.d || '';
  if (!encoded) throw new Error('AnimeSaturn: empty playlist response');
  return xorDecode(encoded, token);
}

async function resolveEpisode(episodeUrl, episodeTitle) {
  const streams = [];
  const addStream = (url, title, type) => {
    if (!/^https?:\/\//i.test(url)) return;
    const stream = makeStream({
      url,
      name: 'AnimeSaturn',
      title,
      quality: 'Auto',
      type,
      provider: 'AnimeSaturn',
      audio: 'SUB',
      episodeTitle,
      headers: headers({ Referer: 'https://play.saturncdn.net/', Accept: '*/*' }),
    });
    if (stream) streams.push(stream);
  };

  // Current layout: /episode/<slug>/ep-<n> -> /api/watch/<slug>/ep-<n> -> embed playlist.
  const apiPath = new URL(episodeUrl).pathname.replace(/^\/episode\//, '/api/watch/');
  try {
    const data = await getJson(SITE + apiPath, {
      headers: headers({ Referer: episodeUrl, Accept: 'application/json' }),
    });
    if (data?.ok) {
      const embed = data.videoUrl || '';
      if (/\.(?:m3u8|mp4)(\?|$)/i.test(embed)) {
        addStream(embed, 'Server principale', /\.m3u8/i.test(embed) ? 'hls' : 'mp4');
      } else if (embed) {
        try {
          addStream(await resolveSaturnEmbed(embed), 'Server principale', 'hls');
        } catch (err) {
          console.warn('[AnimeSaturn] embed failed:', err.message);
        }
      }
      for (const server of data.servers || []) {
        if (!server?.link || server.link === embed) continue;
        if (/\.(?:m3u8|mp4)(\?|$)/i.test(server.link)) addStream(server.link, server.name || 'Server', /\.m3u8/i.test(server.link) ? 'hls' : 'mp4');
      }
    }
  } catch (err) {
    console.warn('[AnimeSaturn] watch api failed:', err.message);
  }

  // Legacy layout: episode page with a /watch?file=... link.
  if (!streams.length) {
    try {
      const html = await getText(episodeUrl, { headers: headers({ Referer: SITE + '/' }) });
      const $ = parseHtml(html);
      const watchHref = $('a[href*="/watch?file="]').first().attr('href') || '';
      if (watchHref) {
        const watchUrl = absoluteUrl(SITE + '/', watchHref);
        try {
          const playerHtml = await getText(watchUrl, { headers: headers({ Referer: episodeUrl }) });
          const player$ = parseHtml(playerHtml);
          const videoUrl = player$('video source').first().attr('src')
            || (playerHtml.match(/src="([^"]+\.mp4[^"]*)"/) || [])[1]
            || (playerHtml.match(/file:\s*"([^"]+)"/) || [])[1]
            || '';
          if (videoUrl) addStream(absoluteUrl(watchUrl, videoUrl), 'Server principale', /\.m3u8/i.test(videoUrl) ? 'hls' : 'mp4');
        } catch (err) {
          console.warn('[AnimeSaturn] watch page failed:', err.message);
        }
      }
      const direct = uniq([
        ...Array.from(html.matchAll(/<video[^>]+src=["']([^"']+)["']/gi), (m) => m[1]),
        ...Array.from(html.matchAll(/<source[^>]+src=["']([^"']+)["']/gi), (m) => m[1]),
        ...Array.from(html.matchAll(/file:\s*["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/gi), (m) => m[1]),
      ]);
      for (const url of direct) addStream(absoluteUrl(episodeUrl, url), 'Server principale', /\.m3u8/i.test(url) ? 'hls' : 'mp4');
    } catch (err) {
      console.warn('[AnimeSaturn] episode page failed:', err.message);
    }
  }
  return streams;
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const candidates = await findAnimeCandidates(media);
    if (!candidates.length) {
      console.warn(`[AnimeSaturn] no match for "${media.title}"`);
      return results;
    }
    for (const candidate of candidates.slice(0, 3)) {
      const anime = candidate.item;
      try {
        const pageHtml = await getText(anime.url, { headers: headers({ Referer: SITE + '/' }) });
        const episodes = parseEpisodes(pageHtml);
        const target = pickEpisodeFor(episodes, media, { candidateSeason: candidate.candidateSeason });
        if (!target) continue;
        const episodeTitle = target.name || (media.type === 'movie' ? anime.title : `Episodio ${target.number}`);
        results.push(...await resolveEpisode(target.url, episodeTitle));
        if (results.length) break;
      } catch (err) {
        console.warn('[AnimeSaturn] candidate failed:', anime.title, err.message);
      }
    }
    if (!results.length) console.warn(`[AnimeSaturn] no playable episode for "${media.title}"`);
  } catch (err) {
    console.warn('[AnimeSaturn]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AnimeSaturn', audio: 'SUB' });
}
