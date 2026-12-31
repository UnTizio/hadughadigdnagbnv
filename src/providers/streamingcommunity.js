import { CookieJar, get, getText, withQuery } from '../core/http.js';
import { parseHtml } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq } from '../core/util.js';
import { extractVixCloud } from '../core/extractors/vixcloud.js';

const DEFAULT_SITES = [
  'https://sc.streaming-community.dance/',
  'https://streamingcommunityz.llc/',
  'https://streamingcommunityz.tours/',
  'https://streamingunity.fun/',
  'https://streamingunity.so/',
];
const LANG = 'it';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

function siteCandidates() {
  const custom = (globalThis.SCRAPER_SETTINGS || {}).siteUrl;
  return uniq([custom, ...DEFAULT_SITES]).map((s) => (String(s).endsWith('/') ? String(s) : String(s) + '/'));
}

function pageJsonFromHtml(html) {
  const $ = parseHtml(html);
  const raw = $('#app').attr('data-page') || $('[data-page]').first().attr('data-page');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    try {
      return JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    } catch (__) {
      return null;
    }
  }
}

function parseInertia(payload) {
  const text = String(payload || '').trim();
  if (!text) return null;
  if (text.startsWith('{')) {
    try {
      return JSON.parse(text);
    } catch (_) {
      // fall through to HTML extraction
    }
  }
  return pageJsonFromHtml(text);
}

function siteHeaders(session, extra = {}) {
  return {
    'User-Agent': UA,
    Accept: 'application/json, text/plain, */*',
    'X-Requested-With': 'XMLHttpRequest',
    'X-Inertia': 'true',
    'X-Inertia-Version': session.version || '',
    ...extra,
  };
}

async function openSiteAt(root) {
  const jar = new CookieJar();
  const main = root + LANG;
  try {
    const [archive, csrf] = await Promise.all([
      get(main + '/archive', { jar, timeout: 12000, headers: { 'User-Agent': UA } }).catch(() => null),
      get(root + 'sanctum/csrf-cookie', {
        jar,
        timeout: 10000,
        headers: { 'User-Agent': UA, Referer: main + '/', 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => null),
    ]);
    const page = archive?.ok ? parseInertia(archive.text) : null;
    if (!page || !page.version) return null;
    const originMatch = String(archive.url || main).match(/^https?:\/\/[^/]+/i);
    const finalRoot = originMatch ? `${originMatch[0]}/` : root;
    const finalMain = finalRoot + LANG;
    if (!csrf?.ok && !jar.cookies.size) return null;
    const xsrf = jar.cookies.get('XSRF-TOKEN') ? decodeURIComponent(jar.cookies.get('XSRF-TOKEN')) : '';
    return { root: finalRoot, main: finalMain, jar, version: page.version, xsrf };
  } catch (err) {
    console.warn('[StreamingCommunity] site unavailable:', root, err.message);
    return null;
  }
}

function openSite() {
  return new Promise((resolve) => {
    const candidates = siteCandidates();
    let pending = candidates.length;
    let settled = false;
    if (!pending) {
      resolve(null);
      return;
    }
    const run = async (root) => {
      try {
        const session = await openSiteAt(root);
        if (session && !settled) {
          settled = true;
          resolve(session);
        }
      } finally {
        pending--;
        if (!settled && pending === 0) resolve(null);
      }
    };
    for (const root of candidates) run(root);
  });
}

async function searchSite(session, query) {
  const url = withQuery(session.main + '/search', { q: query });
  const res = await get(url, { jar: session.jar, timeout: 15000, headers: { 'User-Agent': UA, Referer: session.main + '/' } });
  if (!res.ok) throw new Error('search HTTP ' + res.status);
  const data = parseInertia(res.text);
  return Array.isArray(data?.props?.titles) ? data.props.titles : [];
}

async function findTitle(session, media) {
  const { candidates } = await findTitleCandidates(
    media,
    (query) => searchSite(session, query),
    (title) => ({ titles: [title.name], year: 0, id: title.id }),
    {
      filter: (title) => (title.type === 'movie' || title.type === 'tv') && title.id && title.slug
        && (media.type === 'tv' ? title.type === 'tv' : title.type === 'movie'),
      onError: (query, err) => console.warn('[StreamingCommunity] search failed:', query, err.message),
    }
  );
  return candidates[0]?.item || null;
}

async function titlePage(session, title, seasonNumber) {
  const path = seasonNumber ? `/titles/${title.id}-${title.slug}/season-${seasonNumber}` : `/titles/${title.id}-${title.slug}`;
  const res = await get(session.main + path, {
    jar: session.jar,
    timeout: 15000,
    headers: siteHeaders(session, { Accept: 'text/html, application/xhtml+xml', 'X-Inertia': 'true' }),
  });
  if (!res.ok) throw new Error('title HTTP ' + res.status);
  const data = parseInertia(res.text);
  if (!data?.props) throw new Error('title page has no Inertia props');
  return data.props;
}

function iframeUrl(session, title, episode) {
  if (title.type === 'tv') return `${session.main}/iframe/${title.id}?episode_id=${episode.id}&canPlayFHD=1`;
  return `${session.main}/iframe/${title.id}&canPlayFHD=1`;
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const session = await openSite();
    if (!session) {
      console.warn('[StreamingCommunity] no reachable site domain');
      return results;
    }
    const title = await findTitle(session, media);
    if (!title) {
      console.warn(`[StreamingCommunity] no match for "${media.title}"`);
      return results;
    }

    let target = null;
    let episodeTitle = media.title;
    if (title.type === 'tv') {
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const props = await titlePage(session, title, wantedSeason);
      const loaded = props.loadedSeason;
      target = (loaded?.episodes || []).find((ep) => toInt(ep.number, -1) === wantedEpisode);
      if (!target) {
        console.warn(`[StreamingCommunity] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
      episodeTitle = target.name || `S${wantedSeason}E${wantedEpisode}`;
    }

    const iframe = await getText(iframeUrl(session, title, target), { jar: session.jar, timeout: 15000, headers: { 'User-Agent': UA, Referer: session.main + '/' } });
    const $ = parseHtml(iframe);
    const embed = $('iframe').first().attr('src');
    if (!embed) {
      console.warn('[StreamingCommunity] iframe src not found');
      return results;
    }
    const resolved = await extractVixCloud(embed, { referer: session.root, jar: session.jar, timeout: 20000 });
    const stream = makeStream({
      url: resolved.url,
      name: 'StreamingCommunity',
      title: 'VixCloud',
      quality: 'Auto',
      type: 'hls',
      headers: { ...resolved.headers, Referer: session.root },
    });
    if (stream) results.push(stream);
    return finalizeStreams(results, { provider: 'StreamingCommunity', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[StreamingCommunity]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'StreamingCommunity', audio: 'ITA' });
}
