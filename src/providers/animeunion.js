import { getText, absoluteUrl, withQuery } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates, pickEpisodeFor } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, decodeJsEscapes } from '../core/util.js';

const SITE = 'https://animeunion.tv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

function parseCards(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  $('a[href^="/anime/"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (href.startsWith('/anime/genere/')) return;
    const img = $(el).find('img').first();
    if (!img.length) return;
    const slug = href.replace(/^\/anime\//, '').split('?')[0].split('/')[0];
    if (!slug || seen.has(slug)) return;
    const title = cleanText(img.attr('alt')) || cleanText($(el).find('h3').first().text());
    if (!title) return;
    seen.add(slug);
    out.push({ title, url: `${SITE}/anime/${slug}` });
  });
  return out;
}

async function searchSite(query) {
  for (const param of ['q', 'search', 'query']) {
    try {
      const html = await getText(withQuery(SITE + '/anime', { [param]: query.trim() }), { headers: headers() });
      const cards = parseCards(html);
      if (cards.length) return cards;
    } catch (err) {
      console.warn('[AnimeUnion] search failed:', query, err.message);
    }
  }
  return [];
}

async function findAnimeCandidates(media) {
  const { candidates } = await findTitleCandidates(media, searchSite, (item) => ({
    titles: [item.title],
    year: 0,
    url: item.url,
  }));
  return candidates;
}

function parseEpisodes(html, slug) {
  const $ = parseHtml(html);
  const episodes = [];
  const seen = new Set();
  $(`a[href^="/anime/${slug}/"]`).each((_, el) => {
    if ($(el).hasClass('group') || $(el).find('img').length) return;
    const href = ($(el).attr('href') || '').split('?')[0];
    if (seen.has(href)) return;
    const numText = cleanText($(el).find('span.text-primary').first().text());
    const number = toInt(numText, 0) || toInt((href.match(/\/(\d+)\/?$/) || [])[1], 0);
    if (!number) return;
    seen.add(href);
    const name = cleanText($(el).find('div.flex-1 span').first().text()).replace(/\s*\d+\s*$/, '').trim();
    episodes.push({ number, url: absoluteUrl(SITE + '/', href), name: name || 'Episodio' });
  });
  return episodes.sort((a, b) => a.number - b.number);
}

function str(segment, key) {
  const match = segment.match(new RegExp(`\\b${key}:"((?:[^"\\\\]|\\\\.)*)"`));
  return match ? decodeJsEscapes(match[1]) : '';
}

function parseStreams(html) {
  const start = html.indexOf('streamLinks:[');
  if (start < 0) return [];
  const rest = html.slice(start + 'streamLinks:['.length);
  const end = rest.indexOf(']');
  const body = end >= 0 ? rest.slice(0, end) : rest;
  const out = [];
  for (const obj of body.split('},{')) {
    if (obj.includes('isActive:false')) continue;
    const url = str(obj, 'url').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({
      url,
      quality: str(obj, 'quality'),
      language: str(obj, 'language'),
      server: str(obj, 'server'),
    });
  }
  return out;
}

function qualityLabel(q) {
  return String(q || '').replace(/^Q_/, '').replace(/_PLUS/g, '+').replace(/_/g, ' ').toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

function audioLabel(language) {
  if (language === 'DUB_ITA') return 'DUB';
  if (language === 'SUB_ITA') return 'SUB';
  return '';
}

async function resolveEpisode(episodeUrl, episodeTitle) {
  const html = await getText(episodeUrl, { headers: headers() });
  let streams = parseStreams(html);
  if (!streams.length) {
    const $ = parseHtml(html);
    const src = $('video[src]').first().attr('src') || '';
    if (/^https?:\/\//i.test(src)) streams = [{ url: src, quality: '', language: '', server: '' }];
  }
  return streams.map((s) => {
    const quality = qualityLabel(s.quality);
    const type = /\.m3u8(\?|$)/i.test(s.url) ? 'hls' : 'mp4';
    return makeStream({
      url: s.url,
      name: 'AnimeUnion',
      title: [quality, s.server].filter(Boolean).join(' · ') || 'AnimeUnion',
      quality: quality || 'Auto',
      type,
      provider: 'AnimeUnion',
      audio: audioLabel(s.language) || 'SUB',
      episodeTitle,
      headers: headers({ Referer: SITE + '/', Accept: '*/*' }),
    });
  }).filter(Boolean);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const candidates = await findAnimeCandidates(media);
    if (!candidates.length) {
      console.warn(`[AnimeUnion] no match for "${media.title}"`);
      return results;
    }
    for (const candidate of candidates.slice(0, 3)) {
      const anime = candidate.item;
      try {
        const slug = anime.url.split('/anime/')[1];
        const pageHtml = await getText(anime.url, { headers: headers() });
        const episodes = parseEpisodes(pageHtml, slug);
        const target = pickEpisodeFor(episodes, media, { candidateSeason: candidate.candidateSeason });
        if (!target) continue;
        const episodeTitle = target.name && !/^episodio$/i.test(target.name)
          ? target.name
          : (media.type === 'movie' ? anime.title : `Episodio ${target.number}`);
        results.push(...await resolveEpisode(target.url, episodeTitle));
        if (results.length) break;
      } catch (err) {
        console.warn('[AnimeUnion] candidate failed:', anime.title, err.message);
      }
    }
    if (!results.length) console.warn(`[AnimeUnion] no playable episode for "${media.title}"`);
  } catch (err) {
    console.warn('[AnimeUnion]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AnimeUnion' });
}
