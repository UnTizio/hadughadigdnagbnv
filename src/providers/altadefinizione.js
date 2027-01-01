import { get, getText, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt } from '../core/util.js';

const SITE_CANDIDATES = [
  'https://gratis.altadefinizionex.garden',
  'https://altadefinizionex.life',
  'https://altadefinizione.autos',
  'https://altadefinizione-01.fun',
  'https://altadefinizione-01.stream',
];
const VIDXGO = 'https://v.vidxgo.co';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function onSettings() {
  return [];
}

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

let sitePromise = null;

async function probeSite(root) {
  try {
    const res = await get(root + '/', { headers: headers(), html: true });
    const html = res.text || '';
    if (!res.ok || !/class=["'][^"']*\bmovie\b/i.test(html)) return '';
    const origin = String(res.url || root).match(/^https?:\/\/[^/]+/i);
    return origin ? origin[0] : root;
  } catch (err) {
    console.warn('[AltaDefinizione] site unavailable:', root, err.message);
    return '';
  }
}

function openSite() {
  if (!sitePromise) {
    sitePromise = new Promise((resolve) => {
      let pending = SITE_CANDIDATES.length;
      let settled = false;
      const run = async (root) => {
        try {
          const origin = await probeSite(root);
          if (origin && !settled) {
            settled = true;
            resolve(origin);
          }
        } finally {
          pending--;
          if (!settled && pending === 0) resolve('');
        }
      };
      for (const root of SITE_CANDIDATES) run(root);
    });
  }
  return sitePromise;
}

function normalizeLink(link, base = '') {
  const raw = String(link || '').trim();
  if (!raw) return '';
  if (raw.startsWith('//')) return `https:${raw}`;
  if (/^https?:\/\//i.test(raw)) return raw;
  return base ? absoluteUrl(base, raw) : '';
}

export function parseSearchCards(html, site = 'https://gratis.altadefinizionex.garden') {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  $('.movie[data-title][data-link]').each((_, el) => {
    const box = $(el);
    const href = (box.attr('data-link') || '').trim();
    const rawTitle = cleanText(box.attr('data-title') || '');
    if (!href || !rawTitle) return;
    const url = absoluteUrl(site + '/', href);
    if (!url || seen.has(url)) return;
    seen.add(url);
    const yearMatch = rawTitle.match(/\((\d{4})\)\s*$/);
    const title = rawTitle.replace(/\s*\(\d{4}\)\s*$/, '').trim() || rawTitle;
    out.push({
      title,
      rawTitle,
      year: toInt(box.attr('data-year'), 0) || toInt(yearMatch?.[1], 0),
      url,
      isTv: /\/serie-tv\//i.test(href),
    });
  });
  return out;
}

export async function searchSite(site, query) {
  const url = withQuery(`${site}/search`, { q: query.trim() });
  const html = await getText(url, { headers: headers({ Referer: site + '/' }), html: true });
  return parseSearchCards(html, site);
}

async function findTitle(media, site) {
  const { candidates } = await findTitleCandidates(
    media,
    (query) => searchSite(site, query),
    (item) => ({ titles: [item.title, item.rawTitle], year: item.year, url: item.url }),
    { onError: (query, err) => console.warn('[AltaDefinizione] search failed:', query, err.message) }
  );
  if (!candidates.length) return null;
  const wantTv = media.type === 'tv';
  const typed = candidates.find((candidate) => candidate.item.isTv === wantTv);
  return (typed || candidates[0]).item;
}

function playerUrl($, pageUrl = '') {
  let found = '';
  $('iframe[src*="v.vidxgo.co"]').each((_, el) => {
    if (found) return;
    const raw = $(el).attr('src') || '';
    if (/[?&](?:content=trailer|player=false)(?:&|$)/i.test(raw)) return;
    found = normalizeLink(raw, pageUrl);
  });
  return found;
}

export function parseMoviePage(html, pageUrl = 'https://gratis.altadefinizionex.garden/') {
  const $ = parseHtml(html);
  return { vidxgoUrl: playerUrl($, pageUrl) };
}

export function parseEpisodeLinks(html, season, episode, pageUrl = 'https://gratis.altadefinizionex.garden/') {
  const $ = parseHtml(html);
  const wantedSeason = toInt(season, 1) || 1;
  const wantedEpisode = toInt(episode, 1) || 1;
  const wantedKey = `${wantedSeason}-${wantedEpisode}`;
  let episodeListed = false;
  $('[data-episode]').each((_, el) => {
    if (String($(el).attr('data-episode') || '').trim() === wantedKey) episodeListed = true;
  });
  const listedSeasons = [];
  $('.dropdown.seasons .dropdown-menu span').each((_, el) => {
    const match = cleanText($(el).text()).match(/Stagione\s+(\d+)/i);
    if (match) listedSeasons.push(toInt(match[1], 0));
  });
  const src = playerUrl($, pageUrl);
  const match = src.match(/^https?:\/\/v\.vidxgo\.co\/([^/?#]+)\/(\d+)\/(\d+)(?:\?([^#]*))?/i);
  if (!match) return { vidxgoUrl: '' };
  const currentSeason = toInt(match[2], 0);
  if (!episodeListed) {
    if (!listedSeasons.includes(wantedSeason) || listedSeasons.length === 1 || currentSeason === wantedSeason) {
      return { vidxgoUrl: '' };
    }
  }
  const query = match[4] ? `?${match[4]}` : '';
  return { vidxgoUrl: `${VIDXGO}/${match[1]}/${wantedSeason}/${wantedEpisode}${query}` };
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const site = await openSite();
    if (!site) {
      console.warn('[AltaDefinizione] no reachable site domain');
      return results;
    }
    const match = await findTitle(media, site);
    if (!match) {
      console.warn(`[AltaDefinizione] no match for "${media.title}"`);
      return results;
    }
    const pageHtml = await getText(match.url, { headers: headers({ Referer: site + '/' }), html: true });
    const wantedSeason = media.season || 1;
    const wantedEpisode = media.episode || 1;
    let vidxgoUrl = '';
    let episodeTitle = media.title;
    if (media.type === 'tv') {
      vidxgoUrl = parseEpisodeLinks(pageHtml, wantedSeason, wantedEpisode, match.url).vidxgoUrl;
      if (!vidxgoUrl) {
        console.warn(`[AltaDefinizione] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
      episodeTitle = `S${wantedSeason}E${wantedEpisode}`;
    } else {
      vidxgoUrl = parseMoviePage(pageHtml, match.url).vidxgoUrl;
    }
    if (!vidxgoUrl) {
      console.warn(`[AltaDefinizione] no VidxGo player for "${media.title}"`);
      return results;
    }
    const resolved = await extractEmbed(vidxgoUrl, {
      headers: headers({ Referer: site + '/' }),
      referer: site + '/',
      timeout: 15000,
    });
    if (resolved?.url) {
      const stream = makeStream({
        url: resolved.url,
        name: 'AltaDefinizione',
        provider: 'AltaDefinizione',
        audio: 'ITA',
        title: resolved.extractor === 'vidxgo' ? 'VidxGo' : (resolved.extractor || 'Server'),
        quality: 'Auto',
        type: resolved.type,
        headers: resolved.headers,
      });
      if (stream) results.push(stream);
    }
    return finalizeStreams(results, { provider: 'AltaDefinizione', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[AltaDefinizione]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AltaDefinizione', audio: 'ITA' });
}
