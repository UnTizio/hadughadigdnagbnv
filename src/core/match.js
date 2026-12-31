import { toInt, uniq } from './util.js';

const ARTICLES = [
  'il ', 'lo ', 'la ', 'i ', 'gli ', 'le ', "l'", 'un ', 'uno ', 'una ',
  'the ', 'a ', 'an ', 'le ', 'la ', 'les ', 'der ', 'die ', 'das ',
];

export function normalizeTitle(value) {
  let s = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' e ')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

export function titleVariants(value) {
  const base = normalizeTitle(value);
  const out = [base];
  for (const article of ARTICLES) {
    if (base.startsWith(article) && base.length > article.length + 2) out.push(base.slice(article.length).trim());
  }
  return uniq(out.filter(Boolean));
}

function tokenScore(a, b) {
  const ta = a.split(' ').filter(Boolean);
  const tb = b.split(' ').filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let common = 0;
  for (const token of setA) if (setB.has(token)) common++;
  const precision = common / setA.size;
  const recall = common / setB.size;
  return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
}

/** Similarity of two title lists, from 0 to 1. */
export function titleScore(wanted, candidate) {
  const a = uniq((Array.isArray(wanted) ? wanted : [wanted]).flatMap(titleVariants));
  const b = uniq((Array.isArray(candidate) ? candidate : [candidate]).flatMap(titleVariants));
  let best = 0;
  for (const x of a) {
    for (const y of b) {
      if (!x || !y) continue;
      if (x === y) return 1;
      const shorter = x.length <= y.length ? x : y;
      const longer = x.length <= y.length ? y : x;
      if (shorter.length >= 4 && longer.includes(shorter)) {
        best = Math.max(best, 0.8 + 0.15 * (shorter.length / longer.length));
      } else {
        const token = tokenScore(x, y);
        best = Math.max(best, token * 0.82);
      }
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

/**
 * Pick the best site result for a TMDB title. info(item) returns { titles, year }.
 * Weak matches return null instead of silently playing the wrong show.
 */
export function pickBestMatch(media, items, info, options = {}) {
  const minTitle = options.minTitle ?? 0.58;
  const wantedTitles = media.titles?.length ? media.titles : [media.title, media.originalTitle];
  let best = null;
  for (const item of items || []) {
    const meta = info(item) || {};
    const candidateTitles = meta.titles || [meta.title];
    const t = titleScore(wantedTitles, candidateTitles);
    if (t < minTitle) continue;
    const y = yearScore(media.year, meta.year);
    const score = t * 0.78 + y * 0.22;
    if (!best || score > best.score) best = { item, score, titleScore: t, yearScore: y };
  }
  return best && best.score >= 0.5 ? best : null;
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
