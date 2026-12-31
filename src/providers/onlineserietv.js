import { get, getText, post, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { toInt, uniq, unpackJs, mapLimit } from '../core/util.js';

const SITE = 'https://onlineserietv.lol';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

/* ---------- Uprot resolver (port of UprotResolver.kt) ---------- */

const WORKER_URL = 'https://upcaptcha-vision.diegon7771.workers.dev';
const WORKER_KEY = 'df07388fea754e54b0e19a1ab7dc994ef0af7cc2627845ce';
const UP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36';
const UP_COOKIE2 = 'ccd14f7d7ee32ff386eefcfda920a476';

const FIELD_RE = /name=["'](upcapt_[A-Za-z0-9]+)["']/;
const CELL_START_RE = /<[^>]+class=["'][^"']*upcaptcha-cell[^"']*["'][^>]*data-idx=/i;
const STRONG_RE = /<strong>([^<]{1,40})<\/strong>/g;
const CELL_RE = /<[^>]+class=["'][^"']*upcaptcha-cell[^"']*["'][^>]*data-idx=["'](\d+)["'][^>]*>[\s\S]*?<img[^>]+src=["'](data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+)["']/gi;
const COMMENT_RE = /<!--[\s\S]*?-->/g;
const HIDDEN_DIV_RE = /<div[^>]*style=["'][^"']*display\s*:\s*none[^"']*["'][^>]*>[\s\S]*?<\/div>/gi;
const BUTTOK_RE = /href=["'](https?:\/\/[^"'/]+\/uprot[a-z]{0,4}\/[^/"']+\/[^/"']+\/?)[\"'][^>]*>\s*<button/i;
const MS_PLAYER_RE = /^https?:\/\/(?:www\.)?maxstream\.video\/(?!uprot)[A-Za-z0-9]+\/[A-Za-z0-9]+\/?$/i;
const RAW_HEX_RE = /rawHex\s*=\s*["']([a-fA-F0-9]{20,8192})["']/;
const VID_RE1 = /\/freeswatcee\/([A-Za-z0-9]+)/;
const VID_RE2 = /\/videostreax\/[A-Za-z0-9]+\/([A-Za-z0-9]+)/;
const UPROT_KEY_RE = /^https?:\/\/uprot\.net\/(ms(?:fi?|ei)\/[A-Za-z0-9+/=_.-]{4,300}?)\/?$/i;
const EVAL_RE = /eval\(function\(p,a,c,k,e,d\)[\s\S]*?\}\([\s\S]*?\.split\(['"]\|['"]\)[\s\S]*?\)\s*\)/g;

function decodeEntities(input) {
  return String(input || '')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function uprotKey(link) {
  const match = String(link || '').trim().match(UPROT_KEY_RE);
  return match ? match[1] : '';
}

export function parseUpCaptcha(html) {
  const fieldMatch = html.match(FIELD_RE);
  if (!fieldMatch) return null;
  const first = html.search(CELL_START_RE);
  if (first < 0) return null;
  const before = html.slice(Math.max(0, first - 4000), first);
  let target = '';
  for (const m of before.matchAll(STRONG_RE)) target = m[1];
  target = decodeEntities(target).trim();
  if (!target) return null;
  const cells = [];
  for (const m of html.matchAll(CELL_RE)) {
    const idx = toInt(m[1], -1);
    if (idx >= 0) cells.push({ idx, src: m[2] });
  }
  if (cells.length < 2) return null;
  return { field: fieldMatch[1], target, cells };
}

function upHeaders(jar, extra = {}) {
  return {
    'User-Agent': UP_UA,
    Origin: 'https://uprot.net',
    Referer: 'https://uprot.net/',
    'Content-Type': 'application/x-www-form-urlencoded',
    ...(jar ? { Cookie: jar.header() } : {}),
    ...extra,
  };
}

function makeUpJar() {
  return {
    map: new Map([['cookie2', UP_COOKIE2], ['uprot_session_pxx', '1']]),
    header() {
      return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    merge(setCookies) {
      for (const raw of setCookies || []) {
        const first = String(raw).split(';')[0];
        const name = first.split('=')[0]?.trim();
        const value = first.slice(first.indexOf('=') + 1).trim();
        if (name && first.includes('=')) this.map.set(name, value);
      }
    },
  };
}

async function upPost(link, body, jar) {
  const res = await post(link, body, {
    headers: upHeaders(jar),
    followRedirects: false,
    timeout: 35000,
  });
  const setCookies = res.headers?.['set-cookie'];
  if (setCookies) jar.merge(String(setCookies).split(/,(?=\s*[A-Za-z0-9_\-]+=)/));
  return { html: res.text || '', location: res.headers?.location || '' };
}

async function solveUpCaptcha(cap) {
  try {
    const res = await post(`${WORKER_URL}/solve`, {
      target: cap.target,
      images: cap.cells.map((cell) => cell.src),
    }, {
      headers: { 'x-worker-auth': WORKER_KEY, 'Content-Type': 'application/json; charset=utf-8' },
      timeout: 35000,
    });
    if (!res.ok) {
      console.warn('[OnlineSerieTV] worker', res.status, String(res.text || '').slice(0, 200));
      return '';
    }
    const obj = res.data;
    const array = obj?.indices;
    if (!Array.isArray(array)) return '';
    const picked = [...new Set(array.map((i) => toInt(i, -1)).filter((i) => i >= 0 && i < cap.cells.length))].sort((a, b) => a - b);
    if (!picked.length) return '';
    return picked.map((i) => cap.cells[i].idx).join(',');
  } catch (err) {
    console.warn('[OnlineSerieTV] worker failed:', err.message);
    return '';
  }
}

function findButtok(html) {
  const clean = String(html || '').replace(COMMENT_RE, '').replace(HIDDEN_DIV_RE, '');
  const match = clean.match(BUTTOK_RE);
  return match ? match[1] : '';
}

async function attemptUprot(link, html, jar, left, lastLocation) {
  const found = findButtok(html);
  if (found) return found;
  if (lastLocation && lastLocation.includes('/uprot')) {
    try {
      const res = await get(absoluteUrl(link, lastLocation), {
        headers: { 'User-Agent': UP_UA, Referer: link, Cookie: jar.header() },
        followRedirects: false,
        timeout: 35000,
      });
      const setCookies = res.headers?.['set-cookie'];
      if (setCookies) jar.merge(String(setCookies).split(/,(?=\s*[A-Za-z0-9_\-]+=)/));
      const extra = findButtok(res.text || '');
      if (extra) return extra;
    } catch (err) {
      console.warn('[OnlineSerieTV] uprot hop failed:', err.message);
    }
  }
  const cap = parseUpCaptcha(html);
  if (!cap || !jar.map.has('PHPSESSID') || left <= 0) return '';
  const answer = await solveUpCaptcha(cap);
  if (!answer) return '';
  const form = `${encodeURIComponent(cap.field)}=${encodeURIComponent(answer)}`;
  const next = await upPost(link, form, jar);
  return attemptUprot(link, next.html, jar, left - 1, next.location);
}

async function unlockUprot(link) {
  const jar = makeUpJar();
  const first = await upPost(link, '', jar);
  return attemptUprot(link, first.html, jar, 3, first.location);
}

function vidFrom(url) {
  if (!url) return '';
  const a = String(url).match(VID_RE1);
  if (a) return a[1];
  const b = String(url).match(VID_RE2);
  return b ? b[1] : '';
}

function playerFromHex(body) {
  const match = String(body || '').match(RAW_HEX_RE);
  if (!match) return '';
  const hex = match[1];
  let decoded = '';
  for (let i = 0; i < hex.length; i += 2) {
    const code = parseInt(hex.slice(i, i + 2), 16);
    if (Number.isFinite(code)) decoded += String.fromCharCode(code);
  }
  decoded = decoded.split('').reverse().join('');
  return /^https?:\/\/[^\s"'<>]+$/.test(decoded) ? decoded : '';
}

async function maxstreamPlayerUrl(uprotsUrl) {
  let vid = '';
  const guess = () => (vid ? `https://maxstream.video/emilpy0n/${vid}` : '');
  const hop = async (url, referer, left) => {
    const res = await get(url, {
      headers: { 'User-Agent': UP_UA, Referer: referer },
      followRedirects: false,
      timeout: 35000,
    });
    const location = res.headers?.location || '';
    const body = res.text || '';
    if (!vid) vid = vidFrom(url) || vidFrom(res.url) || vidFrom(location);
    const player = playerFromHex(body);
    if (player) return player;
    const next = location ? absoluteUrl(url, location) : '';
    if (!vid && MS_PLAYER_RE.test(next)) return next;
    if (!vid && MS_PLAYER_RE.test(res.url)) return res.url;
    if (next && left > 0) return hop(next, url, left - 1);
    return guess();
  };
  try {
    return await hop(uprotsUrl, 'https://maxstream.video/', 1);
  } catch (err) {
    console.warn('[OnlineSerieTV] maxstream hop failed:', err.message);
    return guess();
  }
}

async function maxstreamM3u8(playerUrl) {
  const res = await get(playerUrl, { headers: { 'User-Agent': UP_UA, Referer: 'https://maxstream.video/' }, timeout: 35000 });
  let text = res.text || '';
  if (!text) return '';
  for (const match of text.matchAll(EVAL_RE)) {
    const unpacked = unpackJs(match[0]);
    if (unpacked && unpacked !== match[0]) text += `\n${unpacked}`;
  }
  const src = text.match(/src\s*:\s*["'](https?:\/\/[^"'\s]+\.m3u8[^"'\s]*)["']/i);
  if (src) return src[1];
  const any = text.match(/["'](https?:\/\/[^"'\s]+\.m3u8[^"'\s]*)["']/i);
  return any ? any[1] : '';
}

async function cachedPlayer(key) {
  if (!key) return '';
  try {
    const res = await get(`${WORKER_URL}/player?k=${encodeURIComponent(key)}`, {
      headers: { 'x-worker-auth': WORKER_KEY },
      timeout: 20000,
    });
    const player = String(res.data?.player || '');
    return MS_PLAYER_RE.test(player) ? player : '';
  } catch (_) {
    return '';
  }
}

async function storePlayer(key, player) {
  if (!key) return;
  const match = String(player).match(/^https?:\/\/(?:www\.)?maxstream\.video\/([A-Za-z0-9]+)\/([A-Za-z0-9]+)\/?$/i);
  if (!match) return;
  const canonical = `https://maxstream.video/${match[1]}/${match[2]}`;
  try {
    await post(`${WORKER_URL}/player`, { k: key, player: canonical }, {
      headers: { 'x-worker-auth': WORKER_KEY, 'Content-Type': 'application/json; charset=utf-8' },
      timeout: 20000,
    });
  } catch (_) {
    // cache store is best-effort
  }
}

export async function resolveUprotLink(link) {
  const key = uprotKey(link);
  const cached = await cachedPlayer(key);
  if (cached) {
    const m3u8 = await maxstreamM3u8(cached);
    if (m3u8) return m3u8;
  }
  const uprots = await unlockUprot(link);
  if (!uprots) return '';
  const player = await maxstreamPlayerUrl(uprots);
  if (!player) return '';
  const m3u8 = await maxstreamM3u8(player);
  if (!m3u8) return '';
  await storePlayer(key, player);
  return m3u8;
}

/* ---------- OnlineSerieTV provider ---------- */

function cleanTitle(value) {
  return cleanText(value).replace(/\d{4}$/, '').trim();
}

function parseCards(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  $('#box_movies .movie, .uagb-post__inner-wrap').each((_, el) => {
    const box = $(el);
    const anchor = box.find('a').first();
    const href = anchor.attr('href') || '';
    const title = cleanTitle(box.find('h2, .uagb-post__title').first().text());
    if (!href || !title) return;
    const url = absoluteUrl(SITE + '/', href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({ title, url });
  });
  return out;
}

async function findTitle(media) {
  const searchFn = async (query) => {
    const html = await getText(withQuery(SITE + '/', { s: query.trim() }), { headers: headers({ Referer: SITE + '/' }) });
    return parseCards(html);
  };
  const { candidates } = await findTitleCandidates(media, searchFn, (item) => ({
    titles: [item.title],
    year: 0,
    url: item.url,
  }), { onError: (query, err) => console.warn('[OnlineSerieTV] search failed:', query, err.message) });
  return candidates[0]?.item || null;
}

function parseMovieLinks(html) {
  const $ = parseHtml(html);
  return uniq($('#hostlinks a').map((_, a) => $(a).attr('href') || '').get().filter(Boolean));
}

function parseEpisodes(html) {
  const $ = parseHtml(html);
  const table = $('#hostlinks > table').first();
  const episodes = [];
  if (!table.length) return episodes;
  let season = 1;
  table.find('tr').each((_, row) => {
    const tds = $(row).children('td');
    if (tds.length === 0) return;
    if (tds.length === 1) {
      const text = cleanText(tds.eq(0).text()).split('- Episodi disponibi')[0];
      const num = toInt((text.match(/\d+/) || [])[0], 0);
      if (num) season = num;
      return;
    }
    const title = cleanText(tds.eq(0).text());
    const links = $(row).find('a').map((__, a) => $(a).attr('href') || '').get().filter(Boolean);
    const ep = toInt(title.split('x').slice(1).join('x').split(' ')[0], 0);
    if (links.length) episodes.push({ season, episode: ep, links });
  });
  return episodes;
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const match = await findTitle(media);
    if (!match) {
      console.warn(`[OnlineSerieTV] no match for "${media.title}"`);
      return results;
    }
    const html = await getText(match.url, { headers: headers({ Referer: SITE + '/' }) });
    let links = [];
    let episodeTitle = media.title;
    if (media.type === 'movie') {
      links = parseMovieLinks(html);
    } else {
      const episodes = parseEpisodes(html);
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const target = episodes.find((ep) => ep.season === wantedSeason && ep.episode === wantedEpisode);
      if (!target) {
        console.warn(`[OnlineSerieTV] S${wantedSeason}E${wantedEpisode} not found for "${media.title}" (${episodes.length} episodes)`);
        return results;
      }
      links = target.links;
      episodeTitle = `S${wantedSeason}E${wantedEpisode}`;
    }
    const candidates = links.filter((link) => /uprot/i.test(link) && !/msd|fxf/i.test(link));
    const resolved = await mapLimit(candidates, 3, async (link) => {
      try {
        const m3u8 = await resolveUprotLink(link);
        if (!m3u8) {
          console.warn('[OnlineSerieTV] resolve failed:', link);
          return null;
        }
        return makeStream({
          url: m3u8,
          name: 'OnlineSerieTV',
          title: 'MaxStream',
          quality: 'Auto',
          type: 'hls',
          headers: headers({ Referer: 'https://maxstream.video/' }),
        });
      } catch (err) {
        console.warn('[OnlineSerieTV] resolve error:', err.message);
        return null;
      }
    });
    results.push(...resolved.filter(Boolean));
    return finalizeStreams(results, { provider: 'OnlineSerieTV', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[OnlineSerieTV]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'OnlineSerieTV', audio: 'ITA' });
}
