import { getText, postForm, absoluteUrl } from '../core/http.js';
import { parseHtml, cleanText } from '../core/html.js';
import { resolveMedia } from '../core/tmdb.js';
import { findTitleCandidates } from '../core/match.js';
import { makeStream, finalizeStreams } from '../core/stream.js';
import { extractEmbed } from '../core/extractors/index.js';
import { toInt, uniq, mapLimit } from '../core/util.js';

const SITE = 'https://il-geniodellostreaming.pics';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';

function headers(extra = {}) {
  return { 'User-Agent': UA, 'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8', Referer: SITE + '/', ...extra };
}

export function parseCards(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = new Set();
  $('#dle-content .item, .items .item').each((_, el) => {
    const box = $(el);
    const anchor = box.find('h3 a, .data h3 a, .title a').first().length
      ? box.find('h3 a, .data h3 a, .title a').first()
      : box.find('a').first();
    const href = anchor.attr('href') || '';
    const title = cleanText(anchor.text() || box.find('img').first().attr('alt') || '');
    if (!href || !title) return;
    const url = absoluteUrl(SITE + '/', href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({
      title,
      url,
      isSeries: url.includes('/serie-tv/') || box.find('.se_num').length > 0,
    });
  });
  return out;
}

export function parseMovieMirrors(html) {
  const $ = parseHtml(html);
  const mirrors = [];
  const add = (value) => {
    const link = String(value || '').replace(/\\\//g, '/').trim();
    if (!/^https?:\/\//i.test(link) || /youtube|javascript/i.test(link)) return;
    mirrors.push(link);
  };
  const iframe = $('iframe').first().attr('src') || $('div.player_sist iframe').first().attr('src') || '';
  if (iframe) add(absoluteUrl(SITE + '/', iframe));
  $('script').each((_, el) => {
    const data = $(el).html() || '';
    for (const match of data.matchAll(/data-link\s*=\s*["'](https?:\/\/[^"']+)["']/gi)) add(match[1]);
    for (const match of data.matchAll(/(https?:\/\/(?:dropload|dr0pstream|supervideo|mixdrop|streamhg|guardahd)\.[^"'\s<>]+)/gi)) add(match[1]);
  });
  $('[data-link]').each((_, el) => {
    const link = $(el).attr('data-link') || '';
    if (link && !link.includes('#') && !/youtube/i.test(link)) add(absoluteUrl(SITE + '/', link));
  });
  $("script[type*='json']").each((_, el) => {
    const data = $(el).html() || '';
    for (const match of data.matchAll(/"file"\s*:\s*"([^"]+)"/gi)) add(match[1]);
  });
  return uniq(mirrors);
}

export function parseSeriesEpisodes(html) {
  const $ = parseHtml(html);
  const episodes = [];
  const seen = new Set();
  $('#tv_tabs .tt_season ul li a, .tt_season ul li a').each((_, tab) => {
    const season = toInt(cleanText($(tab).text()), 0);
    const seasonId = ($(tab).attr('href') || '').replace(/^#/, '');
    if (!season || !seasonId) return;
    $(`#${seasonId} ul li, .tab-pane#${seasonId} ul li`).each((__, item) => {
      const link = $(item).find('a').first();
      const dataNum = link.attr('data-num') || '';
      const episode = toInt(dataNum.split('x').pop(), 0) || toInt(cleanText(link.text()), 0);
      if (!episode) return;
      const mirrors = $(item).find('.mirrors a[data-link]').map((___, a) => $(a).attr('data-link') || '').get().filter(Boolean);
      if (!mirrors.length) return;
      const key = `${season}:${episode}`;
      if (seen.has(key)) return;
      seen.add(key);
      const rawTitle = cleanText(link.attr('data-title') || '');
      episodes.push({
        season,
        episode,
        name: rawTitle && rawTitle.length < 60 ? rawTitle : `Episodio ${episode}`,
        mirrors,
      });
    });
  });
  return episodes;
}

async function searchSite(query) {
  const res = await postForm(SITE + '/index.php?do=search', {
    do: 'search',
    subaction: 'search',
    story: query.trim(),
  }, {
    headers: headers({ Referer: SITE + '/', 'Content-Type': 'application/x-www-form-urlencoded' }),
    timeout: 15000,
  });
  return parseCards(res.text);
}

async function resolveMirrors(mirrors, episodeTitle) {
  const unique = uniq(mirrors.filter((link) => /^https?:\/\//i.test(link)));
  const resolved = await mapLimit(unique, 3, async (link) => {
    try {
      const result = await extractEmbed(link, {
        headers: headers({ Referer: SITE + '/' }),
        referer: SITE + '/',
        timeout: 15000,
      });
      if (!result?.url) return null;
      return makeStream({
        url: result.url,
        name: 'IlGenioDelloStreaming',
        title: result.extractor === 'embed' ? 'Server' : result.extractor,
        quality: 'Auto',
        type: result.type,
        provider: 'IlGenioDelloStreaming',
        audio: 'ITA',
        episodeTitle,
        headers: result.headers || headers({ Referer: SITE + '/' }),
      });
    } catch (err) {
      console.warn('[IlGenioDelloStreaming] mirror failed:', link, err.message);
      return null;
    }
  });
  return resolved.filter(Boolean);
}

export async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const { candidates } = await findTitleCandidates(media, searchSite, (item) => ({
      titles: [item.title],
      year: 0,
      url: item.url,
    }), {
      filter: (item) => (media.type === 'tv' ? item.isSeries : !item.isSeries),
      onError: (query, err) => console.warn('[IlGenioDelloStreaming] search failed:', query, err.message),
    });
    if (!candidates.length) {
      console.warn(`[IlGenioDelloStreaming] no match for "${media.title}"`);
      return results;
    }
    const wantedSeason = media.season || 1;
    const wantedEpisode = media.episode || 1;
    for (const candidate of candidates.slice(0, 3)) {
      const item = candidate.item;
      try {
        const html = await getText(item.url, { headers: headers({ Referer: SITE + '/' }) });
        if (media.type === 'tv') {
          const target = parseSeriesEpisodes(html).find((ep) => ep.season === wantedSeason && ep.episode === wantedEpisode);
          if (!target) continue;
          results.push(...await resolveMirrors(target.mirrors, target.name));
        } else {
          results.push(...await resolveMirrors(parseMovieMirrors(html), media.title));
        }
        if (results.length) break;
      } catch (err) {
        console.warn('[IlGenioDelloStreaming] candidate failed:', item.title, err.message);
      }
    }
    if (!results.length) console.warn(`[IlGenioDelloStreaming] no playable streams for "${media.title}"`);
  } catch (err) {
    console.warn('[IlGenioDelloStreaming]', err?.message || err);
  }
  return finalizeStreams(results, { provider: 'IlGenioDelloStreaming', audio: 'ITA' });
}
