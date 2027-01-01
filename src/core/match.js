import { toInt, uniq } from './util.js';

const ARTICLES = [
  'il ', 'lo ', 'la ', 'i ', 'gli ', 'le ', "l'", 'l ', 'un ', 'uno ', 'una ',
  'the ', 'a ', 'an ', 'le ', 'la ', 'les ', 'der ', 'die ', 'das ',
];

const STOPWORDS = new Set([
  'il', 'lo', 'la', 'i', 'gli', 'le', 'l', 'un', 'uno', 'una',
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'with', 'from', 'by',
  'di', 'del', 'dello', 'della', 'dei', 'degli', 'delle', 'da', 'dal', 'dallo', 'dalla',
  'dai', 'dagli', 'dalle', 'in', 'con', 'su', 'sul', 'sullo', 'sulla', 'sui', 'sugli', 'sulle',
  'per', 'tra', 'fra', 'e', 'ed', 'o', 'od', 'che', 'non', 'nel', 'nello', 'nella', 'nei',
  'negli', 'nelle', 'al', 'allo', 'alla', 'ai', 'agli', 'alle', 'col', 'coi',
  'season', 'stagione', 'part', 'parte', 'sub', 'ita', 'dub',
]);

function stripDiacritics(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeTitle(value) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/&/g, ' e ')
    .replace(/[\u2018\u2019\u02BC\u0060\u00B4']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripSeasonMarkers(value) {
  return String(value || '')
    .replace(/\b(?:season|stagione)\s*[.\-_]?\s*\d{1,2}\b/gi, ' ')
    .replace(/\b\d{1,2}(?:nd|rd|th)\s+season\b/gi, ' ')
    .replace(/(^|[\s([\-–—])s\s*\d{1,2}(?=$|[\s)\]])/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function seasonFromTitle(value) {
  const s = String(value || '');
  let m = s.match(/\b(?:season|stagione)\s*[.\-_]?\s*(\d{1,2})\b/i);
  if (m) return toInt(m[1], 0);
  m = s.match(/\b(\d{1,2})(?:nd|rd|th)\s+season\b/i);
  if (m) return toInt(m[1], 0);
  m = s.match(/(?:^|[\s([\-–—])s\s*(\d{1,2})(?=$|[\s)\]])/i);
  return m ? toInt(m[1], 0) : 0;
}

function cleanQuery(value) {
  return String(value || '')
    .normalize('NFC')
    .replace(/[\u2018\u2019\u02BC\u0060\u00B4']/g, '')
    .replace(/[~:;,.!?…"“”«»()\[\]{}<>|/\\–—−_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTitleParts(value) {
  const text = String(value || '')
    .replace(/[~–—−|/\\:;()\[\]{}]+/g, '|')
    .replace(/\s+-+/g, '|')
    .replace(/-+\s+/g, '|')
    .replace(/^-+|-+$/g, '')
    .replace(/\s+-\s+/g, '|');
  return uniq(
    text.split('|')
      .map((part) => part.replace(/\s+/g, ' ').replace(/^[\s\-'"]+|[\s\-'"]+$/g, '').trim())
      .filter(Boolean)
  );
}

function withoutLeadingArticle(variants) {
  const expanded = [];
  for (const variant of uniq(variants.filter(Boolean))) {
    expanded.push(variant);
    for (const article of ARTICLES) {
      if (variant.startsWith(article) && variant.length > article.length + 2) {
        expanded.push(variant.slice(article.length).trim());
      }
    }
  }
  return uniq(expanded.filter(Boolean));
}

function fullTitleVariants(value) {
  return withoutLeadingArticle([
    normalizeTitle(value),
    normalizeTitle(stripSeasonMarkers(value)),
  ]);
}

export function titleVariants(value) {
  const out = [...fullTitleVariants(value)];
  for (const part of splitTitleParts(value)) out.push(normalizeTitle(part));
  return withoutLeadingArticle(out);
}

function contentTokenList(value) {
  const tokens = normalizeTitle(value).split(' ').filter(Boolean);
  const kept = tokens.filter((token) => !STOPWORDS.has(token));
  return kept.length ? kept : tokens;
}

function tokenScore(a, b) {
  const ta = contentTokenList(a);
  const tb = contentTokenList(b);
  if (!ta.length || !tb.length) return 0;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let common = 0;
  for (const token of setA) if (setB.has(token)) common++;
  const precision = common / setA.size;
  const recall = common / setB.size;
  return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
}

function bigramScore(a, b) {
  if (a.length < 4 || b.length < 4) return 0;
  const grams = (s) => {
    const map = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const gram = s.slice(i, i + 2);
      map.set(gram, (map.get(gram) || 0) + 1);
    }
    return map;
  };
  const ga = grams(a);
  const gb = grams(b);
  let common = 0;
  let total = 0;
  for (const [gram, count] of ga) {
    total += count;
    if (gb.has(gram)) common += Math.min(count, gb.get(gram));
  }
  for (const count of gb.values()) total += count;
  return total ? (2 * common) / total : 0;
}

/** Similarity of two title lists, from 0 to 1. */
export function titleScore(wanted, candidate) {
  const wantedList = Array.isArray(wanted) ? wanted : [wanted];
  const candidateList = Array.isArray(candidate) ? candidate : [candidate];
  const fullA = uniq(wantedList.flatMap(fullTitleVariants));
  const fullB = uniq(candidateList.flatMap(fullTitleVariants));
  for (const x of fullA) {
    for (const y of fullB) {
      if (x && y && x === y) return 1;
    }
  }
  const a = uniq(wantedList.flatMap(titleVariants));
  const b = uniq(candidateList.flatMap(titleVariants));
  let best = 0;
  for (const x of a) {
    for (const y of b) {
      if (!x || !y) continue;
      if (x === y) {
        // A shared split segment (e.g. a franchise name) is not a full-title match.
        best = Math.max(best, 0.8);
        continue;
      }
      const shorter = x.length <= y.length ? x : y;
      const longer = x.length <= y.length ? y : x;
      const ratio = shorter.length / longer.length;
      const wholeWords = shorter.length >= 4 && ` ${longer} `.includes(` ${shorter} `);
      if (wholeWords && ratio >= 0.5) {
        best = Math.max(best, 0.66 + 0.28 * ratio);
      }
      best = Math.max(best, tokenScore(x, y) * 0.86, bigramScore(x, y) * 0.72);
    }
  }
  return best;
}

export function yearScore(wantedYear, candidateYear) {
  const a = toInt(wantedYear, 0);
  const b = toInt(candidateYear, 0);
  if (!a || !b) return 0.55;
  const diff = Math.abs(a - b);
  if (diff === 0) return 1;
  if (diff === 1) return 0.82;
  if (diff === 2) return 0.38;
  return 0;
}

function seasonCompatibility(media, meta, candidateTitles) {
  if (!media || media.type !== 'tv') return { delta: 0, candidateSeason: 0, compatible: true };
  const wanted = toInt(media.season, 1) || 1;
  let candidateSeason = toInt(meta.season, 0);
  if (!candidateSeason) {
    for (const title of candidateTitles) {
      candidateSeason = seasonFromTitle(title);
      if (candidateSeason) break;
    }
  }
  if (!candidateSeason) return { delta: 0, candidateSeason: 0, compatible: true };
  if (candidateSeason === wanted) return { delta: 0.08, candidateSeason, compatible: true };
  return { delta: -0.28, candidateSeason, compatible: false };
}

/** Rank all plausible matches, best first. info(item) returns { titles, year, season? }. */
export function rankMatches(media, items, info, options = {}) {
  const minTitle = options.minTitle ?? 0.64;
  const minScore = options.minScore ?? 0.5;
  const wantedTitles = media.titles?.length ? media.titles : [media.title, media.originalTitle];
  const ranked = [];
  for (const item of items || []) {
    const meta = info(item) || {};
    const candidateTitles = (meta.titles || [meta.title]).filter(Boolean);
    if (!candidateTitles.length) continue;
    const t = titleScore(wantedTitles, candidateTitles);
    if (t < minTitle) continue;
    const y = yearScore(media.year, meta.year);
    const season = seasonCompatibility(media, meta, candidateTitles);
    const score = Math.max(0, Math.min(1, t * 0.78 + y * 0.22 + season.delta));
    if (score < minScore) continue;
    ranked.push({
      item,
      score,
      titleScore: t,
      yearScore: y,
      candidateSeason: season.candidateSeason,
      seasonCompatible: season.compatible,
    });
  }
  ranked.sort((left, right) => right.score - left.score || right.titleScore - left.titleScore);
  return ranked;
}

/** Pick the best site result for a TMDB title. Weak matches return null. */
export function pickBestMatch(media, items, info, options = {}) {
  return rankMatches(media, items, info, options)[0] || null;
}

function validQuery(query) {
  const tokens = normalizeTitle(query).split(' ').filter(Boolean);
  if (!tokens.length) return false;
  if (tokens.length === 1 && tokens[0].length < 2) return false;
  if (tokens.every((token) => STOPWORDS.has(token))) return false;
  return true;
}

/**
 * Search queries ordered from most specific to looser keyword variants.
 * Splits "Vivy ~Fluorite Eye's Song~" into "Vivy" and "Fluorite Eye's Song".
 */
export function buildSearchQueries(media, options = {}) {
  const limit = options.limit || 12;
  const titles = uniq([
    ...(Array.isArray(media?.titles) ? media.titles : []),
    media?.title,
    media?.originalTitle,
  ].filter(Boolean));
  const queries = [];
  const seen = new Set();
  const add = (value) => {
    const query = String(value || '').replace(/\s+/g, ' ').trim();
    if (!query || !validQuery(query)) return;
    const key = query.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(query);
  };

  for (const title of titles) {
    add(title);
    add(cleanQuery(title));
    const base = cleanQuery(stripSeasonMarkers(title));
    add(base);
    for (const part of splitTitleParts(title)) {
      add(part);
      add(cleanQuery(part));
    }
    const keywords = contentTokenList(title).join(' ');
    if (keywords.split(' ').length >= 2) add(keywords);
  }
  return queries.slice(0, limit);
}

/**
 * Run a provider's search(query) through the generated query list and return ranked candidates.
 * Stops early once a confident match is found.
 */
export async function findTitleCandidates(media, searchFn, info, options = {}) {
  const queries = options.queries || buildSearchQueries(media, options);
  const seen = new Map();
  const batchSize = Math.max(1, options.batchSize || 3);
  const maxQueries = Math.min(queries.length, options.maxQueries || queries.length);
  let ranked = [];
  let tried = 0;
  for (let start = 0; start < maxQueries; start += batchSize) {
    const batch = queries.slice(start, Math.min(start + batchSize, maxQueries));
    const batches = await Promise.all(batch.map(async (query) => {
      try {
        return (await searchFn(query)) || [];
      } catch (err) {
        if (options.onError) options.onError(query, err);
        return [];
      }
    }));
    tried += batch.length;
    for (const items of batches) {
      for (const item of items) {
        if (options.filter && !options.filter(item)) continue;
        const meta = info(item) || {};
        const key = meta.key ?? meta.url ?? meta.id ?? JSON.stringify(item);
        if (!seen.has(key)) seen.set(key, item);
      }
    }
    ranked = rankMatches(media, [...seen.values()], info, options);
    if (
      ranked.length &&
      ranked[0].score >= (options.stopScore ?? 0.86) &&
      ranked[0].titleScore >= (options.stopTitle ?? 0.78)
    ) {
      break;
    }
  }
  return { candidates: ranked, queriesTried: tried };
}

/** Episode numbers to try for a TV request, in preference order. */
export function episodeNumbersFor(media, options = {}) {
  if (!media || media.type !== 'tv') return [];
  const local = toInt(media.episode, 0) || 1;
  const absolute = toInt(media.absoluteEpisode, 0) || local;
  const season = toInt(media.season, 1) || 1;
  const candidateSeason = toInt(options.candidateSeason, 0);
  if (candidateSeason > 0 && candidateSeason !== season) return [];
  const order = candidateSeason > 0 ? [local, absolute] : [absolute, local];
  return uniq(order.filter((number) => number > 0));
}

/** Pick the requested episode from a site episode list. Movies use the first entry. */
export function pickEpisodeFor(episodes, media, options = {}) {
  const list = Array.isArray(episodes) ? episodes : [];
  if (!list.length) return null;
  if (!media || media.type === 'movie') return list[0] || null;
  for (const number of episodeNumbersFor(media, options)) {
    const found = list.find((ep) => toInt(ep?.number ?? ep?.episode, 0) === number);
    if (found) return found;
  }
  return null;
}

/** Parse an episode number from common Italian/English labels. */
export function parseEpisodeNumber(text) {
  const s = String(text || '');
  let m = s.match(/\b(?:episodio|episode|ep|e)\s*[.\-_]?\s*(\d{1,4})\b/i);
  if (m) return toInt(m[1]);
  m = s.match(/(?:^|[\s\-_[(])(\d{1,4})(?:\s*\)|\s*\]|\s*$|\s*[-–])/);
  if (m) return toInt(m[1]);
  m = s.match(/\b(\d{1,4})\b/);
  return m ? toInt(m[1]) : 0;
}

export function parseSeasonNumber(text) {
  const m = String(text || '').match(/\b(?:stagione|season|s)\s*[.\-_]?\s*(\d{1,2})\b/i);
  return m ? toInt(m[1]) : 0;
}
