import { getText, postForm, withQuery, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt, uniq, unpackJs, decodeJsEscapes, mapLimit } from '../core/util.js';

const SITES = {
  v1: 'https://altadefinizione.autos',
  v2: 'https://altadefinizione-01.stream',
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function onSettings() {
  return [
    {
      type: 'select',
      key: 'siteVersion',
      label: 'Versione sito',
      defaultValue: 'v1',
      options: [
        { label: 'V1 (altadefinizione.autos)', value: 'v1' },
        { label: 'V2 (altadefinizione-01.stream)', value: 'v2' },
      ],
    },
  ];
}

function version() {
  const value = String((globalThis.SCRAPER_SETTINGS || {}).siteVersion || 'v1').toLowerCase();
  return value === 'v2' ? 'v2' : 'v1';
}

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', ...extra };
}

function parseSearch(html, ver) {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  const selector = ver === 'v2' ? '#dle-content > .col-lg-3' : '#dle-content div.movie';
  $(selector).each((_, el) => {
    const box = $(el);
    const href = ver === 'v2'
      ? box.find('.wrapperImage a').first().attr('href') || box.find('a').first().attr('href')
      : box.find('a').first().attr('href');
    const title = cleanText(box.find('h2 a, h2.titleFilm a').first().text() || box.find('h2').first().text());
    if (!href || !title) return;
    const url = absoluteUrl(SITES[ver] + '/', href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({ title, url });
  });
  return out;
}

async function findTitle(media) {
  const ver = version();
  const site = SITES[ver];
  const searchFn = async (query) => {
    const html = ver === 'v2'
      ? await getText(withQuery(site + '/', { story: query.trim(), do: 'search', subaction: 'search' }), { headers: headers() })
      : await postForm(site, { story: query.trim(), do: 'search', subaction: 'search' }, {
        headers: headers({ 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: site + '/' }),
      }).then((r) => r.text);
    return parseSearch(html, ver);
  };
  const { candidates } = await findTitleCandidates(media, searchFn, (item) => ({
    titles: [item.title],
    year: 0,
    url: item.url,
  }), { onError: (query, err) => console.warn('[AltaDefinizione] search failed:', query, err.message) });
  return candidates[0]?.item || null;
}

function isTvUrl(url) {
  return /\/serie-tv\//i.test(url);
}

async function mirrorsFromMostraguarda(url) {
  const html = await getText(url, { headers: headers({ Referer: SITES[version()] + '/' }) });
  const $ = parseHtml(html);
  return $('ul._player-mirrors > li').map((_, el) => $(el).attr('data-link') || '').get()
    .filter((link) => link && !link.includes('mostraguarda'));
}

async function loadPage(url, ver) {
  const site = SITES[ver];
  const html = await getText(url, { headers: headers({ Referer: site + '/' }) });
  const $ = parseHtml(html);
  const isTv = isTvUrl(url);
  if (isTv) {
    const episodes = [];
    if (ver === 'v2') {
      $('div.tab-content div.tab-pane').each((_, pane) => {
        const season = toInt(($(pane).attr('id') || '').replace(/^season-/, ''), 0);
        $(pane).find('li').each((__, li) => {
          const epAnchor = $(li).find('a[data-num]').first();
          const epNum = toInt((epAnchor.attr('data-num') || '').split('x').pop(), 0);
          const mirrors = $(li).find('div.mirrors > a.mr').map((___, m) => $(m).attr('data-link') || '').get().filter(Boolean);
          if (epNum && mirrors.length) episodes.push({ season, episode: epNum, mirrors });
        });
      });
    } else {
      $('div.series-select div.dropdown.mirrors').each((_, drop) => {
        const season = toInt($(drop).attr('data-season'), 0);
        const episode = toInt(($(drop).attr('data-episode') || '').split('-').pop(), 0);
        const mirrors = $(drop).find('span').map((__, m) => $(m).attr('data-link') || '').get().filter(Boolean);
        if (episode && mirrors.length) episodes.push({ season, episode, mirrors });
      });
    }
    return { isTv: true, episodes };
  }

  let iframe = ver === 'v2'
    ? $('#player1 > iframe').first().attr('src')
    : $('#movie-details iframe, iframe').first().attr('src');
  iframe = iframe || '';
  const mirrors = [];
  if (iframe) {
    const absolute = absoluteUrl(url, iframe);
    if (/mostraguarda/i.test(absolute)) mirrors.push(...await mirrorsFromMostraguarda(absolute));
    else if (/^https?:\/\//i.test(absolute)) mirrors.push(absolute);
  }
  return { isTv: false, mirrors: uniq(mirrors) };
}

async function extractDropload(url) {
  const html = await getText(url, { headers: headers({ Referer: 'https://dropload.pro/' }) });
  let unpacked = html;
  let videoUrl = '';
  for (let i = 0; i < 5; i++) {
    const next = unpackJs(unpacked);
    if (next === unpacked) break;
    unpacked = next;
    const match = unpacked.match(/file\s*:\s*["']([^"']+\.m3u8[^"']*)["']/);
    if (match) {
      videoUrl = match[1];
      break;
    }
  }
  if (!videoUrl) {
    const match = decodeJsEscapes(unpacked).match(/https?:\/\/[^"'\s<>\\]+?\.m3u8[^"'\s<>\\]*/i);
    if (match) videoUrl = match[0];
  }
  return videoUrl;
}

async function extractGenericEmbed(url) {
  const html = await getText(url, { headers: headers({ Referer: url }) });
  const text = decodeJsEscapes(unpackJs(html));
  const direct = uniq([
    ...Array.from(text.matchAll(/https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)[^"'\s<>\\]*/gi), (m) => m[0]),
    ...Array.from(text.matchAll(/(?:file|src)\s*:\s*["']([^"']+\.(?:m3u8|mp4)[^"']*)["']/gi), (m) => m[1]),
  ]);
  return direct;
}

async function resolveMirror(url) {
  const streams = [];
  try {
    const generic = await extractEmbed(url, {
      headers: headers({ Referer: url }),
      referer: url,
      timeout: 15000,
    });
    if (generic?.url) {
      const stream = makeStream({
        url: generic.url,
        name: 'AltaDefinizione',
        title: generic.extractor === 'embed' ? 'Server' : generic.extractor,
        quality: 'Auto',
        type: generic.type,
        headers: generic.headers,
      });
      if (stream) return [stream];
    }
    if (/dropload\./i.test(url)) {
      const videoUrl = await extractDropload(url);
      if (videoUrl) {
        streams.push(makeStream({
          url: videoUrl,
          name: 'AltaDefinizione',
          title: 'Dropload',
          quality: 'Auto',
          type: /\.m3u8/i.test(videoUrl) ? 'hls' : 'mp4',
          headers: headers({ Referer: url }),
        }));
      }
    } else {
      const urls = await extractGenericEmbed(url);
      for (const videoUrl of urls) {
        streams.push(makeStream({
          url: videoUrl,
          name: 'AltaDefinizione',
          title: 'Supervideo',
          quality: 'Auto',
          type: /\.m3u8/i.test(videoUrl) ? 'hls' : 'mp4',
          headers: headers({ Referer: url }),
        }));
      }
    }
  } catch (err) {
    console.warn('[AltaDefinizione] mirror failed:', url, err.message);
  }
  return streams.filter(Boolean);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const ver = version();
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const match = await findTitle(media);
    if (!match) {
      console.warn(`[AltaDefinizione] no match for "${media.title}"`);
      return results;
    }
    const page = await loadPage(match.url, ver);
    let mirrors = page.mirrors || [];
    let episodeTitle = media.title;
    if (page.isTv) {
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const ep = page.episodes.find((item) => item.season === wantedSeason && item.episode === wantedEpisode);
      if (!ep) {
        console.warn(`[AltaDefinizione] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
      mirrors = ep.mirrors;
      episodeTitle = `S${wantedSeason}E${wantedEpisode}`;
    }
    const resolved = await mapLimit(mirrors, 3, (mirror) => resolveMirror(mirror));
    for (const streams of resolved) if (streams?.length) results.push(...streams);
    return finalizeStreams(results, { provider: 'AltaDefinizione', audio: 'ITA', episodeTitle });
  } catch (err) {
    console.warn('[AltaDefinizione]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'AltaDefinizione', audio: 'ITA' });
}
