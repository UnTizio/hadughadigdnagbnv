import { getText, absoluteUrl, withQuery } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractVixSrc } from '../core/extractors/vixsrc.js';

const SITE = 'https://guarda-serie.ovh';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

function parseSearch(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  const add = (href, title) => {
    const url = absoluteUrl(SITE + '/', href || '');
    const clean = cleanText(title);
    if (!url || !clean || !url.includes('/detail/tv-') || seen.has(url)) return;
    seen.add(url);
    out.push({ title: clean, url });
  };
  $('#ranked-list ul li a.ranked-link').each((_, el) => add($(el).attr('href'), $(el).find('.rank-name').text()));
  $('.mlnew').each((_, el) => {
    const anchor = $(el).find('.mlnh-thumb a').first();
    add(anchor.attr('href'), $(el).find('.mlnh-2 h2 a').text());
  });
  return out;
}

async function findShow(media) {
  const searchFn = async (query) => {
    const url = withQuery(SITE + '/search', { q: query.trim() });
    const html = await getText(url, { headers: headers() });
    return parseSearch(html);
  };
  const { candidates } = await findTitleCandidates(media, searchFn, (item) => ({
    titles: [item.title],
    year: 0,
    url: item.url,
  }), { onError: (query, err) => console.warn('[GuardaSerie] search failed:', query, err.message) });
  return candidates[0]?.item || null;
}

function extractTmdbId(url, html) {
  const fromUrl = url.match(/\/detail\/tv-(\d+)/) || html.match(/\/detail\/tv-(\d+)/);
  if (fromUrl) return fromUrl[1];
  const fromScript = html.match(/var\s+tmdbID\s*=\s*(\d+)/);
  if (fromScript) return fromScript[1];
  const og = html.match(/property=["']og:url["'][^>]*content=["'][^"']*tv-(\d+)/i);
  if (og) return og[1];
  const canonical = html.match(/rel=["']canonical["'][^>]*href=["'][^"']*tv-(\d+)/i);
  return canonical ? canonical[1] : '';
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    if (media.type !== 'tv') return results;
    const show = await findShow(media);
    if (!show) {
      console.warn(`[GuardaSerie] no match for "${media.title}"`);
      return results;
    }
    const html = await getText(show.url, { headers: headers() });
    const siteTmdb = extractTmdbId(show.url, html);
    if (!siteTmdb) {
      console.warn('[GuardaSerie] TMDB id not found on detail page');
      return results;
    }
    const wantedSeason = media.season || 1;
    const wantedEpisode = media.episode || 1;
    const resolved = await extractVixSrc(`https://vixsrc.to/tv/${siteTmdb}/${wantedSeason}/${wantedEpisode}?lang=it`);
    const stream = makeStream({
      url: resolved.url,
      name: 'GuardaSerie',
      title: 'VixSrc',
      quality: 'Auto',
      type: 'hls',
      headers: resolved.headers,
    });
    if (stream) results.push(stream);
    return finalizeStreams(results, {
      provider: 'GuardaSerie',
      audio: 'ITA',
      episodeTitle: `S${media.season || 1}E${media.episode || 1}`,
    });
  } catch (err) {
    console.warn('[GuardaSerie]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'GuardaSerie', audio: 'ITA' });
}
