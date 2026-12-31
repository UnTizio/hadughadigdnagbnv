import { get, getText, postForm, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates, normalizeTitle, rankMatches } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt, uniq, unpackJs, decodeJsEscapes, decodeBase64, mapLimit } from '../core/util.js';
import { extractVixSrc } from '../core/extractors/vixsrc.js';

const SITE = 'https://guardaplay.beauty';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

function fixPoster(url) {
  if (!url) return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

function parseList(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  $('ul.post-lst > li').each((_, li) => {
    const href = $(li).find('a.lnk-blk').first().attr('href') || '';
    if (!href || href.includes('/episodes/')) return;
    const title = cleanText($(li).find('.entry-title').first().text());
    if (!title) return;
    const url = absoluteUrl(SITE + '/', href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({
      title,
      url,
      year: toInt(cleanText($(li).find('.year').first().text()), 0),
      poster: fixPoster($(li).find('.post-thumbnail img').first().attr('src') || ''),
      isSeries: url.includes('/series/'),
    });
  });
  return out;
}

function decodePublicConfig(html) {
  const match = html.match(/src=["']data:text\/javascript;base64,([^"']+)["']/i);
  if (!match) return null;
  try {
    const text = decodeBase64(match[1]);
    const json = text.match(/\{[\s\S]*\}/);
    return json ? JSON.parse(json[0]) : null;
  } catch (_) {
    return null;
  }
}

let publicConfigPromise = null;

async function publicConfig() {
  if (!publicConfigPromise) {
    publicConfigPromise = getText(SITE + '/', { headers: headers() })
      .then((home) => decodePublicConfig(home))
      .catch(() => null);
  }
  return publicConfigPromise;
}

async function searchSuggest(query) {
  try {
    const config = await publicConfig();
    if (!config?.url || !config?.nonce) return [];
    const res = await postForm(config.url, {
      action: 'action_tr_search_suggest',
      nonce: config.nonce,
      term: query,
    }, {
      headers: headers({ 'X-Requested-With': 'XMLHttpRequest', Origin: SITE, Referer: SITE + '/', Accept: '*/*' }),
      timeout: 15000,
    });
    const $ = parseHtml(res.text);
    const items = [];
    const seen = new Set();
    $('a[href]').each((_, a) => {
      const url = absoluteUrl(SITE + '/', $(a).attr('href') || '');
      const title = cleanText($(a).text());
      if (!title || !url || !/\/(movies|series)\//.test(url) || seen.has(url)) return;
      seen.add(url);
      items.push({ title, url, year: 0, isSeries: url.includes('/series/') });
    });
    return items;
  } catch (err) {
    console.warn('[GuardaPlay] suggest failed:', err.message);
    return [];
  }
}

async function scanCachedLists() {
  const pages = [SITE + '/', SITE + '/movies/', SITE + '/series/'];
  const results = await Promise.allSettled(pages.map((url) => getText(url, { headers: headers(), timeout: 12000 })));
  const out = [];
  const seen = new Set();
  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const item of parseList(res.value)) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      out.push(item);
    }
  }
  return out;
}

async function searchSite(query) {
  let items = [];
  try {
    const res = await get(withQuery(SITE + '/', { s: query.trim() }), { headers: headers(), timeout: 15000 });
    if (res.ok) items = parseList(res.text);
  } catch (err) {
    console.warn('[GuardaPlay] search failed:', query, err.message);
  }
  if (!items.length) items = await searchSuggest(query);
  return items;
}

async function findTitle(media) {
  const filter = (item) => (media.type === 'tv' ? item.isSeries : !item.isSeries);
  const info = (item) => ({ titles: [item.title], year: item.year, url: item.url });
  const { candidates } = await findTitleCandidates(media, searchSite, info, { filter, batchSize: 2 });
  if (candidates.length) return candidates[0].item;
  const scanned = (await scanCachedLists()).filter(filter);
  return rankMatches(media, scanned, info)[0]?.item || null;
}

function parseEpisodeLis(lis, seasonHint) {
  const out = [];
  const seen = new Set();
  for (const li of lis) {
    const $ = parseHtml(li);
    const href = $('a.lnk-blk').first().attr('href') || '';
    if (!href) continue;
    const url = absoluteUrl(SITE + '/', href);
    if (seen.has(url)) continue;
    const numText = cleanText($('.num-epi').first().text());
    const match = numText.match(/(\d+)\s*[x×]\s*(\d+)/) || href.match(/(\d+)x(\d+)\/?$/);
    const season = match ? toInt(match[1], seasonHint || 1) : (seasonHint || 1);
    const ep = match ? toInt(match[2], 0) : 0;
    if (!ep) continue;
    seen.add(url);
    out.push({ season, episode: ep, url });
  }
  return out;
}

async function fetchSeason(post, season, seriesUrl) {
  const variants = [
    { action: 'action_select_season', post, season: String(season) },
    { action: 'action_select_season', post_id: post, season: String(season) },
  ];
  for (const form of variants) {
    try {
      const res = await postForm(SITE + '/wp-admin/admin-ajax.php', form, {
        headers: headers({ 'X-Requested-With': 'XMLHttpRequest', Origin: SITE, Referer: seriesUrl }),
        timeout: 15000,
      });
      const $ = parseHtml(res.text);
      const lis = $('li').map((_, el) => $.html(el)).get();
      const eps = parseEpisodeLis(lis, season);
      if (eps.length) return eps;
    } catch (err) {
      console.warn('[GuardaPlay] season ajax failed:', err.message);
    }
  }
  return [];
}

async function findEpisode(seriesUrl, season, episode) {
  const html = await getText(seriesUrl, { headers: headers() });
  const $ = parseHtml(html);
  const seasons = [];
  $('li.sel-temp a[data-season]').each((_, a) => {
    const num = toInt($(a).attr('data-season'), 0);
    const post = $(a).attr('data-post') || '';
    if (num && !seasons.some((s) => s.season === num)) seasons.push({ season: num, post });
  });
  const inPageLis = $('#episode_by_temp li').map((_, el) => $.html(el)).get();
  const inPage = parseEpisodeLis(inPageLis, 0);
  const current = toInt(cleanText($('.choose-season .n_s').first().text()), 0) || inPage[0]?.season || 1;
  let all = inPage.filter((ep) => ep.season === season || !inPage.some((x) => x.season === season));
  if (season !== current) {
    const entry = seasons.find((s) => s.season === season);
    if (entry?.post) {
      const fetched = await fetchSeason(entry.post, season, seriesUrl);
      if (fetched.length) all = fetched;
    }
  }
  if (!all.some((ep) => ep.season === season)) {
    const entry = seasons.find((s) => s.season === season);
    if (entry?.post) {
      const fetched = await fetchSeason(entry.post, season, seriesUrl);
      if (fetched.length) all = fetched;
    }
  }
  return all.find((ep) => ep.season === season && ep.episode === episode) || null;
}

function extractEmbeds(html, baseUrl) {
  const $ = parseHtml(html);
  const names = new Map();
  $('ul.aa-tbs-video a.btn').each((_, a) => {
    const id = ($(a).attr('href') || '').replace(/^#/, '');
    const server = cleanText($(a).find('.server').first().text()) || cleanText($(a).text());
    if (id) names.set(id, server);
  });
  const embeds = [];
  const seen = new Set();
  const add = (name, src) => {
    const cleaned = String(src || '').replace(/&#0?38;/g, '&').trim();
    if (!cleaned || cleaned.startsWith('about:')) return;
    const url = absoluteUrl(baseUrl, cleaned);
    if (!url || seen.has(url)) return;
    seen.add(url);
    embeds.push({ name: name || 'Server', url });
  };
  $('#aa-options div.video').each((_, div) => {
    const iframe = $(div).find('iframe').first();
    if (!iframe.length) return;
    const src = iframe.attr('data-src') || iframe.attr('src') || '';
    add(names.get($(div).attr('id') || '') || 'Server', src);
  });
  if (!embeds.length) {
    $('iframe[src], iframe[data-src]').each((_, iframe) => {
      const src = $(iframe).attr('data-src') || $(iframe).attr('src') || '';
      if (!/acceptable|a-ads|ads/i.test(src)) add('Server', src);
    });
  }
  return embeds;
}

function findMediaInText(raw) {
  const text = String(raw || '').replace(/\\\//g, '/');
  const out = uniq([
    ...Array.from(text.matchAll(/https?:\/\/[^"'\s<>\\]+?\.m3u8[^"'\s<>\\]*/gi), (m) => m[0]),
    ...Array.from(text.matchAll(/https?:\/\/[^"'\s<>\\]+?\.mp4[^"'\s<>\\]*/gi), (m) => m[0]),
    ...Array.from(text.matchAll(/(?:sources\s*:\s*\[\s*|file\s*:\s*)["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/gi), (m) => m[1]),
  ]);
  return out.filter((url) => /^https?:\/\//i.test(url));
}

async function extractUqload(url, pageReferer) {
  const target = new URL(url);
  const host = target.host;
  const playerReferer = `https://${host}/`;
  const code = target.pathname.replace(/\/+$/, '').split('/').pop().split('.')[0].split('-').pop();
  const h = headers({ Referer: pageReferer, Accept: '*/*' });
  let links = [];
  try {
    const html = await getText(url, { headers: h });
    links = findMediaInText(html);
    if (!links.length && code) {
      const res = await postForm(`https://${host}/dl`, {
        op: 'embed',
        file_code: code,
        auto: '1',
        referer: pageReferer,
      }, { headers: headers({ Referer: url, Origin: `https://${host}`, Accept: '*/*' }) });
      links = findMediaInText(res.text);
      if (!links.length && res.text.includes('eval(function(p,a,c,k,e,d)')) {
        links = findMediaInText(unpackJs(res.text));
      }
    }
  } catch (err) {
    console.warn('[GuardaPlay] uqload failed:', err.message);
  }
  const ordered = links.sort((a, b) => Number(b.toLowerCase().includes('master')) - Number(a.toLowerCase().includes('master')));
  const headersOut = headers({ Referer: playerReferer, Origin: `https://${host}`, 'User-Agent': UA });
  return ordered.slice(0, 1).map((videoUrl) => makeStream({
    url: videoUrl,
    name: 'GuardaPlay',
    title: 'Uqload',
    quality: 'Auto',
    type: /\.m3u8(\?|$)/i.test(videoUrl) ? 'hls' : 'mp4',
    headers: headersOut,
  })).filter(Boolean);
}

async function extractGeneric(target, referer) {
  if (/\.(?:mp4|m3u8)(\?|$)/i.test(target)) {
    return [makeStream({
      url: target,
      name: 'GuardaPlay',
      title: 'Server',
      quality: 'Auto',
      headers: headers({ Referer: referer }),
    })].filter(Boolean);
  }
  try {
    const html = await getText(target, { headers: headers({ Referer: referer }) });
    const unpacked = decodeJsEscapes(unpackJs(html));
    const links = findMediaInText(`${html}\n${unpacked}`);
    return links.slice(0, 2).map((videoUrl) => makeStream({
      url: videoUrl,
      name: 'GuardaPlay',
      title: 'Server',
      quality: 'Auto',
      type: /\.m3u8(\?|$)/i.test(videoUrl) ? 'hls' : 'mp4',
      headers: headers({ Referer: target }),
    })).filter(Boolean);
  } catch (err) {
    console.warn('[GuardaPlay] generic embed failed:', err.message);
    return [];
  }
}

async function resolveEmbed(embed, pageUrl) {
  let target = embed.url;
  try {
    const res = await get(embed.url, { headers: headers({ Referer: pageUrl }), timeout: 15000 });
    const html = res.text || '';
    const finalHost = new URL(res.url).host;
    const mainHost = new URL(SITE).host;
    if (finalHost !== mainHost) {
      target = res.url;
    } else {
      const $ = parseHtml(html);
      const iframe = $('iframe[src]').first().attr('src') || '';
      const fromIframe = iframe && /^https?:\/\//i.test(iframe) ? iframe : '';
      const fromRegex = (html.match(/(?:src|location(?:\.href)?|href)\s*[=:]\s*["'](https?:[^"']+)["']/) || [])[1] || '';
      target = fromIframe || fromRegex || '';
    }
  } catch (err) {
    console.warn('[GuardaPlay] embed page failed:', embed.url, err.message);
    return [];
  }
  if (!target) return [];
  const lower = target.toLowerCase();
  const name = embed.name.toLowerCase();
  if (/loadm|mload|abyss/.test(lower) || /loadm|mload/.test(name)) {
    // The LoadM/Abyss stream uses AES-CTR chunks behind a local range proxy, which the Nuvio runtime cannot host.
    console.warn('[GuardaPlay] LoadM/Abyss server skipped (needs local proxy):', target);
    return [];
  }
  if (/uqload/.test(lower) || /uqload/.test(name)) {
    return extractUqload(target, pageUrl);
  }
  if (/vixsrc/.test(lower)) {
    try {
      const resolved = await extractVixSrc(target);
      return [makeStream({
        url: resolved.url,
        name: 'GuardaPlay',
        title: 'VixSrc',
        quality: 'Auto',
        type: 'hls',
        headers: resolved.headers,
      })].filter(Boolean);
    } catch (err) {
      console.warn('[GuardaPlay] vixsrc failed:', err.message);
      return [];
    }
  }
  try {
    const resolved = await extractEmbed(target, {
      headers: headers({ Referer: pageUrl }),
      referer: target,
      timeout: 15000,
    });
    if (resolved?.url) {
      const stream = makeStream({
        url: resolved.url,
        name: 'GuardaPlay',
        title: resolved.extractor === 'embed' ? 'Server' : resolved.extractor,
        quality: 'Auto',
        type: resolved.type,
        headers: resolved.headers,
      });
      if (stream) return [stream];
    }
  } catch (err) {
    console.warn('[GuardaPlay] embed extractor failed:', target, err.message);
  }
  return extractGeneric(target, embed.url);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const match = await findTitle(media);
    if (!match) {
      console.warn(`[GuardaPlay] no match for "${media.title}"`);
      return results;
    }
    let pageUrl = match.url;
    let episodeTitle = media.title;
    if (media.type === 'tv') {
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const ep = await findEpisode(match.url, wantedSeason, wantedEpisode);
      if (!ep) {
        console.warn(`[GuardaPlay] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
      pageUrl = ep.url;
      episodeTitle = `S${wantedSeason}E${wantedEpisode}`;
    }
    const html = await getText(pageUrl, { headers: headers({ Referer: match.url }) });
    const embeds = extractEmbeds(html, pageUrl).slice(0, 6);
    const resolved = await mapLimit(embeds, 3, async (embed) => {
      try {
        return await resolveEmbed(embed, pageUrl);
      } catch (err) {
        console.warn('[GuardaPlay] embed failed:', embed.url, err.message);
        return [];
      }
    });
    for (const streams of resolved) if (streams?.length) results.push(...streams);
    return finalizeStreams(results, { provider: 'GuardaPlay', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[GuardaPlay]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'GuardaPlay', audio: 'ITA' });
}
