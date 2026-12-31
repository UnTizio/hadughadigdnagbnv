var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/providers/animesaturn.js
var animesaturn_exports = {};
__export(animesaturn_exports, {
  getStreams: () => getStreams
});
module.exports = __toCommonJS(animesaturn_exports);

// src/core/http.js
var DEFAULT_UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
var HttpError = class extends Error {
  constructor(message, status = 0, url = "") {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
  }
};
function headerValue(headers2, name) {
  var _a;
  if (!headers2) return "";
  if (typeof headers2.get === "function") {
    try {
      const value = headers2.get(name);
      return value == null ? "" : String(value);
    } catch (_) {
      return "";
    }
  }
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers2)) {
    if (key.toLowerCase() === lower) return String((_a = headers2[key]) != null ? _a : "");
  }
  return "";
}
function copyHeaders(headers2) {
  const out = {};
  if (!headers2) return out;
  if (typeof headers2.forEach === "function" && !Array.isArray(headers2)) {
    headers2.forEach((value, key) => {
      out[String(key).toLowerCase()] = String(value);
    });
    return out;
  }
  if (typeof headers2.get === "function") {
    for (const name of ["location", "set-cookie", "content-type", "content-disposition"]) {
      const value = headerValue(headers2, name);
      if (value) out[name] = value;
    }
    return out;
  }
  for (const key of Object.keys(headers2)) out[String(key).toLowerCase()] = String(headers2[key]);
  return out;
}
function setHeader(headers2, name, value) {
  if (value === void 0 || value === null) return;
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers2)) {
    if (key.toLowerCase() === lower) delete headers2[key];
  }
  headers2[name] = String(value);
}
function hasHeader(headers2, name) {
  const lower = name.toLowerCase();
  return Object.keys(headers2).some((key) => key.toLowerCase() === lower);
}
function withTimeout(promise, ms, url) {
  if (typeof setTimeout !== "function" || typeof clearTimeout !== "function") return promise;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(`Timeout after ${ms}ms: ${url}`, 0, url)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
function parseBody(text) {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed || trimmed[0] !== "{" && trimmed[0] !== "[" && trimmed !== "null") return null;
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    return null;
  }
}
async function request(url, options = {}) {
  var _a;
  const {
    method = "GET",
    headers: headers2 = {},
    body,
    referer,
    timeout = 2e4,
    jar,
    redirect,
    followRedirects,
    maxRedirects = 5,
    throwOnError = false
  } = options;
  let currentUrl = String(url);
  let currentMethod = String(method).toUpperCase();
  let currentBody = body;
  let currentHeaders = { ...headers2 };
  if (referer) setHeader(currentHeaders, "Referer", referer);
  const shouldFollow = followRedirects !== void 0 ? followRedirects : redirect !== "manual";
  const nativeFollow = shouldFollow && !jar && options.manualRedirects !== true;
  for (let hop = 0; ; hop++) {
    const requestHeaders = { ...currentHeaders };
    if (!hasHeader(requestHeaders, "user-agent")) setHeader(requestHeaders, "User-Agent", DEFAULT_UA);
    if (!hasHeader(requestHeaders, "accept")) setHeader(requestHeaders, "Accept", "*/*");
    if (!hasHeader(requestHeaders, "accept-language")) setHeader(requestHeaders, "Accept-Language", "it-IT,it;q=0.9,en;q=0.7");
    if (jar) {
      const cookie = jar.header();
      if (cookie) setHeader(requestHeaders, "Cookie", cookie);
    }
    let res;
    try {
      res = await withTimeout(
        fetch(currentUrl, {
          method: currentMethod,
          headers: requestHeaders,
          body: currentMethod === "GET" || currentMethod === "HEAD" ? void 0 : currentBody,
          redirect: nativeFollow ? "follow" : "manual"
        }),
        timeout,
        currentUrl
      );
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(`Network request failed: ${err && err.message ? err.message : err}`, 0, currentUrl);
    }
    if (jar) {
      const cookies = typeof ((_a = res.headers) == null ? void 0 : _a.getSetCookie) === "function" ? res.headers.getSetCookie() : headerValue(res.headers, "set-cookie");
      jar.setFromHeader(cookies);
    }
    const location = headerValue(res.headers, "location");
    if (shouldFollow && [301, 302, 303, 307, 308].includes(res.status) && location) {
      if (hop >= maxRedirects) throw new HttpError(`Too many redirects: ${url}`, res.status, currentUrl);
      currentUrl = new URL(location, res.url || currentUrl).href;
      if (res.status === 303 || (res.status === 301 || res.status === 302) && currentMethod === "POST") {
        currentMethod = "GET";
        currentBody = void 0;
        currentHeaders = {};
      }
      continue;
    }
    const text = await res.text();
    const result = {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      url: res.url || currentUrl,
      headers: copyHeaders(res.headers),
      text,
      data: parseBody(text)
    };
    if (throwOnError && !result.ok) {
      throw new HttpError(`HTTP ${res.status} for ${currentUrl}`, res.status, currentUrl);
    }
    return result;
  }
}
async function get(url, options = {}) {
  return request(url, { ...options, method: options.method || "GET" });
}
async function getText(url, options = {}) {
  const res = await get(url, options);
  if (!res.ok) throw new HttpError(`HTTP ${res.status} for ${url}`, res.status, url);
  return res.text;
}
async function getJson(url, options = {}) {
  const res = await get(url, { ...options, headers: { Accept: "application/json", ...options.headers || {} } });
  if (!res.ok) throw new HttpError(`HTTP ${res.status} for ${url}`, res.status, url);
  if (res.data === null) throw new HttpError(`Invalid JSON from ${url}`, res.status, res.url);
  return res.data;
}
function encodeForm(data) {
  return Object.entries(data || {}).filter(([, value]) => value !== void 0 && value !== null).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");
}
function withQuery(url, params) {
  const query = encodeForm(params);
  if (!query) return url;
  return `${url}${url.includes("?") ? "&" : "?"}${query}`;
}
function absoluteUrl(base, href) {
  try {
    return new URL(String(href), base).href;
  } catch (_) {
    return "";
  }
}

// src/core/html.js
var cheerio = __toESM(require("cheerio"));
function parseHtml(html) {
  return cheerio.load(String(html || ""));
}
function cleanText(value) {
  return String(value || "").replace(/\u00a0/g, " ").replace(/[ \t\r\n]+/g, " ").trim();
}

// src/core/util.js
function uniq(values) {
  return [...new Set(values.filter((value) => value !== void 0 && value !== null && value !== ""))];
}
function toInt(value, fallback = 0) {
  const n = parseInt(String(value != null ? value : ""), 10);
  return Number.isFinite(n) ? n : fallback;
}
function decodeBase64(value) {
  const cleaned = String(value || "").replace(/\s+/g, "");
  const binary = atob(cleaned);
  try {
    return decodeURIComponent(Array.prototype.map.call(binary, (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""));
  } catch (_) {
    return binary;
  }
}

// src/core/tmdb.js
var API = "https://api.themoviedb.org/3";
var cache = /* @__PURE__ */ new Map();
function apiKey() {
  const key = typeof globalThis !== "undefined" ? globalThis.TMDB_API_KEY : "";
  if (!key) throw new HttpError("TMDB_API_KEY is not available in this runtime", 0, API);
  return String(key);
}
async function tmdb(path, params = {}) {
  const url = withQuery(`${API}${path}`, { api_key: apiKey(), language: "it-IT", ...params });
  if (!cache.has(url)) cache.set(url, getJson(url, { timeout: 15e3 }));
  try {
    return await cache.get(url);
  } catch (err) {
    cache.delete(url);
    throw err;
  }
}
function collectTitles(detail, type) {
  var _a, _b, _c;
  const titles = [];
  const add = (value) => {
    if (typeof value === "string" && value.trim()) titles.push(value.trim());
  };
  add(detail.title || detail.name);
  add(detail.original_title || detail.original_name);
  const alt = detail.alternative_titles || {};
  for (const item of [...alt.titles || [], ...alt.results || []]) add(item.title || item.name);
  for (const tr of ((_a = detail.translations) == null ? void 0 : _a.translations) || []) {
    add(((_b = tr == null ? void 0 : tr.data) == null ? void 0 : _b.title) || ((_c = tr == null ? void 0 : tr.data) == null ? void 0 : _c.name));
  }
  add(detail.original_language && type === "movie" ? detail.original_title : null);
  return uniq(titles);
}
async function resolveMedia(tmdbId, mediaType, season, episode) {
  const id = toInt(tmdbId);
  if (!id) throw new HttpError("Invalid TMDB id", 0, API);
  const type = /tv|series|show/i.test(String(mediaType || "")) ? "tv" : "movie";
  const append = "alternative_titles,translations";
  const detail = await tmdb(`/${type}/${id}`, { append_to_response: append });
  const seasonNumber = toInt(season, 0);
  const episodeNumber = toInt(episode, 0);
  const result = {
    id,
    type,
    title: detail.title || detail.name || "",
    originalTitle: detail.original_title || detail.original_name || "",
    titles: collectTitles(detail, type),
    year: toInt(String(detail.release_date || detail.first_air_date || "").slice(0, 4), 0),
    originalLanguage: detail.original_language || "",
    overview: detail.overview || "",
    season: seasonNumber,
    episode: episodeNumber,
    episodeTitle: "",
    episodeAirDate: "",
    absoluteEpisode: episodeNumber,
    seasonEpisodeCounts: {},
    detail
  };
  if (type === "tv") {
    const seasons = Array.isArray(detail.seasons) ? detail.seasons : [];
    let absolute = episodeNumber;
    for (const s of seasons) {
      const n = toInt(s.season_number, -1);
      if (n > 0 && n < seasonNumber) {
        absolute += toInt(s.episode_count, 0);
      }
      if (n >= 0) result.seasonEpisodeCounts[n] = toInt(s.episode_count, 0);
    }
    result.absoluteEpisode = absolute;
  }
  return result;
}

// src/core/match.js
var ARTICLES = [
  "il ",
  "lo ",
  "la ",
  "i ",
  "gli ",
  "le ",
  "l'",
  "l ",
  "un ",
  "uno ",
  "una ",
  "the ",
  "a ",
  "an ",
  "le ",
  "la ",
  "les ",
  "der ",
  "die ",
  "das "
];
var STOPWORDS = /* @__PURE__ */ new Set([
  "il",
  "lo",
  "la",
  "i",
  "gli",
  "le",
  "l",
  "un",
  "uno",
  "una",
  "the",
  "a",
  "an",
  "of",
  "and",
  "or",
  "to",
  "in",
  "on",
  "at",
  "for",
  "with",
  "from",
  "by",
  "di",
  "del",
  "dello",
  "della",
  "dei",
  "degli",
  "delle",
  "da",
  "dal",
  "dallo",
  "dalla",
  "dai",
  "dagli",
  "dalle",
  "in",
  "con",
  "su",
  "sul",
  "sullo",
  "sulla",
  "sui",
  "sugli",
  "sulle",
  "per",
  "tra",
  "fra",
  "e",
  "ed",
  "o",
  "od",
  "che",
  "non",
  "nel",
  "nello",
  "nella",
  "nei",
  "negli",
  "nelle",
  "al",
  "allo",
  "alla",
  "ai",
  "agli",
  "alle",
  "col",
  "coi",
  "season",
  "stagione",
  "part",
  "parte",
  "sub",
  "ita",
  "dub"
]);
function stripDiacritics(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}
function normalizeTitle(value) {
  return stripDiacritics(value).toLowerCase().replace(/&/g, " e ").replace(/[\u2018\u2019\u02BC\u0060\u00B4']/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}
function stripSeasonMarkers(value) {
  return String(value || "").replace(/\b(?:season|stagione)\s*[.\-_]?\s*\d{1,2}\b/gi, " ").replace(/\b\d{1,2}(?:nd|rd|th)\s+season\b/gi, " ").replace(/(^|[\s([\-–—])s\s*\d{1,2}(?=$|[\s)\]])/gi, " ").replace(/\s+/g, " ").trim();
}
function seasonFromTitle(value) {
  const s = String(value || "");
  let m = s.match(/\b(?:season|stagione)\s*[.\-_]?\s*(\d{1,2})\b/i);
  if (m) return toInt(m[1], 0);
  m = s.match(/\b(\d{1,2})(?:nd|rd|th)\s+season\b/i);
  if (m) return toInt(m[1], 0);
  m = s.match(/(?:^|[\s([\-–—])s\s*(\d{1,2})(?=$|[\s)\]])/i);
  return m ? toInt(m[1], 0) : 0;
}
function cleanQuery(value) {
  return String(value || "").normalize("NFC").replace(/[\u2018\u2019\u02BC\u0060\u00B4']/g, "").replace(/[~:;,.!?…"“”«»()\[\]{}<>|/\\–—−_-]+/g, " ").replace(/\s+/g, " ").trim();
}
function splitTitleParts(value) {
  const text = String(value || "").replace(/[~–—−|/\\:;()\[\]{}]+/g, "|").replace(/\s+-+/g, "|").replace(/-+\s+/g, "|").replace(/^-+|-+$/g, "").replace(/\s+-\s+/g, "|");
  return uniq(
    text.split("|").map((part) => part.replace(/\s+/g, " ").replace(/^[\s\-'"]+|[\s\-'"]+$/g, "").trim()).filter(Boolean)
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
    normalizeTitle(stripSeasonMarkers(value))
  ]);
}
function titleVariants(value) {
  const out = [...fullTitleVariants(value)];
  for (const part of splitTitleParts(value)) out.push(normalizeTitle(part));
  return withoutLeadingArticle(out);
}
function contentTokenList(value) {
  const tokens = normalizeTitle(value).split(" ").filter(Boolean);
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
  return precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall);
}
function bigramScore(a, b) {
  if (a.length < 4 || b.length < 4) return 0;
  const grams = (s) => {
    const map = /* @__PURE__ */ new Map();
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
  return total ? 2 * common / total : 0;
}
function titleScore(wanted, candidate) {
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
        best = Math.max(best, 0.8);
        continue;
      }
      const shorter = x.length <= y.length ? x : y;
      const longer = x.length <= y.length ? y : x;
      if (shorter.length >= 4 && longer.includes(shorter)) {
        const ratio = shorter.length / longer.length;
        best = Math.max(best, 0.68 + 0.28 * ratio);
      }
      best = Math.max(best, tokenScore(x, y) * 0.86, bigramScore(x, y) * 0.72);
    }
  }
  return best;
}
function yearScore(wantedYear, candidateYear) {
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
  if (!media || media.type !== "tv") return { delta: 0, candidateSeason: 0, compatible: true };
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
function rankMatches(media, items, info, options = {}) {
  var _a, _b, _c;
  const minTitle = (_a = options.minTitle) != null ? _a : 0.58;
  const minScore = (_b = options.minScore) != null ? _b : 0.5;
  const wantedTitles = ((_c = media.titles) == null ? void 0 : _c.length) ? media.titles : [media.title, media.originalTitle];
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
      seasonCompatible: season.compatible
    });
  }
  ranked.sort((left, right) => right.score - left.score || right.titleScore - left.titleScore);
  return ranked;
}
function validQuery(query) {
  const tokens = normalizeTitle(query).split(" ").filter(Boolean);
  if (!tokens.length) return false;
  if (tokens.length === 1 && tokens[0].length < 2) return false;
  if (tokens.every((token) => STOPWORDS.has(token))) return false;
  return true;
}
function buildSearchQueries(media, options = {}) {
  const limit = options.limit || 12;
  const titles = uniq([
    ...Array.isArray(media == null ? void 0 : media.titles) ? media.titles : [],
    media == null ? void 0 : media.title,
    media == null ? void 0 : media.originalTitle
  ].filter(Boolean));
  const queries = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (value) => {
    const query = String(value || "").replace(/\s+/g, " ").trim();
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
    const keywords = contentTokenList(title).join(" ");
    if (keywords.split(" ").length >= 2) add(keywords);
  }
  return queries.slice(0, limit);
}
async function findTitleCandidates(media, searchFn, info, options = {}) {
  var _a, _b, _c, _d, _e;
  const queries = options.queries || buildSearchQueries(media, options);
  const seen = /* @__PURE__ */ new Map();
  const batchSize = Math.max(1, options.batchSize || 3);
  const maxQueries = Math.min(queries.length, options.maxQueries || queries.length);
  let ranked = [];
  let tried = 0;
  for (let start = 0; start < maxQueries; start += batchSize) {
    const batch = queries.slice(start, Math.min(start + batchSize, maxQueries));
    const batches = await Promise.all(batch.map(async (query) => {
      try {
        return await searchFn(query) || [];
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
        const key = (_c = (_b = (_a = meta.key) != null ? _a : meta.url) != null ? _b : meta.id) != null ? _c : JSON.stringify(item);
        if (!seen.has(key)) seen.set(key, item);
      }
    }
    ranked = rankMatches(media, [...seen.values()], info, options);
    if (ranked.length && ranked[0].score >= ((_d = options.stopScore) != null ? _d : 0.86) && ranked[0].titleScore >= ((_e = options.stopTitle) != null ? _e : 0.78)) {
      break;
    }
  }
  return { candidates: ranked, queriesTried: tried };
}
function episodeNumbersFor(media, options = {}) {
  if (!media || media.type !== "tv") return [];
  const local = toInt(media.episode, 0);
  const absolute = toInt(media.absoluteEpisode, 0) || local;
  const season = toInt(media.season, 1) || 1;
  const candidateSeason = toInt(options.candidateSeason, 0);
  if (candidateSeason > 0 && candidateSeason !== season) return [];
  const order = candidateSeason > 0 ? [local, absolute] : [absolute, local];
  return uniq(order.filter((number) => number > 0));
}
function pickEpisodeFor(episodes, media, options = {}) {
  const list = Array.isArray(episodes) ? episodes : [];
  if (!list.length) return null;
  if (!media || media.type === "movie") return list[0] || null;
  for (const number of episodeNumbersFor(media, options)) {
    const found = list.find((ep) => {
      var _a;
      return toInt((_a = ep == null ? void 0 : ep.number) != null ? _a : ep == null ? void 0 : ep.episode, 0) === number;
    });
    if (found) return found;
  }
  return null;
}

// src/core/stream.js
function detectQuality(text) {
  const s = String(text || "").toLowerCase();
  if (/2160|\b4k\b|\buhd\b/.test(s)) return "2160p";
  if (/1440/.test(s)) return "1440p";
  if (/1080|\bfhd\b/.test(s)) return "1080p";
  if (/720|\bhd\b/.test(s)) return "720p";
  if (/480/.test(s)) return "480p";
  if (/360/.test(s)) return "360p";
  if (/240/.test(s)) return "240p";
  return "";
}
function detectType(url, type) {
  if (type) return String(type).toLowerCase();
  if (/\.m3u8(\?|$)/i.test(url) || /\/playlist\//i.test(url)) return "hls";
  if (/\.mpd(\?|$)/i.test(url)) return "dash";
  return "mp4";
}
function normalizeHeaders(headers2) {
  const out = {};
  for (const [key, value] of Object.entries(headers2 || {})) {
    if (value !== void 0 && value !== null && String(value).trim()) out[key] = String(value);
  }
  const hasUa = Object.keys(out).some((key) => key.toLowerCase() === "user-agent");
  if (!hasUa) out["User-Agent"] = DEFAULT_UA;
  return out;
}
function makeStream(input) {
  if (!input || !input.url || !/^https?:\/\//i.test(String(input.url))) return null;
  const url = String(input.url);
  const quality = detectQuality(input.quality) || detectQuality(input.title) || detectQuality(url) || "Auto";
  const type = detectType(url, input.type);
  const headers2 = normalizeHeaders(input.headers);
  const name = input.name || "Stream";
  const title = input.title || quality;
  const stream = {
    name,
    title,
    url,
    quality,
    type,
    headers: headers2
  };
  if (input.provider || input.audio || input.episodeTitle || input.siteTitle) {
    stream._meta = {
      provider: input.provider || "",
      audio: input.audio || "",
      episodeTitle: input.episodeTitle || "",
      siteTitle: input.siteTitle || ""
    };
  }
  if (Array.isArray(input.subtitles) && input.subtitles.length) {
    stream.subtitles = input.subtitles.filter((sub) => sub && sub.url).map((sub) => ({
      url: String(sub.url),
      language: sub.language || sub.lang || "und",
      name: sub.name || sub.label || sub.language || "Sub"
    }));
  }
  return stream;
}
function cleanStreams(streams) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const stream of streams || []) {
    if (!stream || !stream.url) continue;
    const key = `${stream.url}|${stream.name}|${stream.quality}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(stream);
  }
  return out;
}
function formatAudioLabel(audio) {
  const raw = String(audio || "").trim();
  if (!raw) return "";
  const upper = raw.toUpperCase();
  if (upper === "DUB" || upper === "DUB ITA" || upper === "DUBBED" || upper === "DOPPIAGGIO") return "DUB \u{1F1EE}\u{1F1F9}";
  if (upper === "SUB" || upper === "SUB ITA" || upper === "SUBBED" || upper === "SOTTOTITOLI") return "SUB";
  return raw;
}
function formatStreamName(provider, audio, quality) {
  return [provider, formatAudioLabel(audio), quality || "Auto"].filter(Boolean).join(" - ");
}
function parseMasterPlaylistQuality(text) {
  let best = 0;
  for (const match of String(text || "").matchAll(/RESOLUTION=\d+x(\d+)/gi)) {
    best = Math.max(best, Number(match[1]) || 0);
  }
  if (!best) {
    for (const match of String(text || "").matchAll(/NAME="[^"]*?\b(\d{3,4})p\b[^"]*"/gi)) {
      best = Math.max(best, Number(match[1]) || 0);
    }
  }
  return best ? `${best}p` : "";
}
async function resolveStreamQuality(stream, options = {}) {
  if (stream.quality && stream.quality !== "Auto") return stream.quality;
  if (stream.type !== "hls" || !/\.m3u8|\/playlist\//i.test(stream.url)) return stream.quality || "Auto";
  try {
    const text = await getText(stream.url, { headers: stream.headers, timeout: options.timeout || 1e4 });
    return parseMasterPlaylistQuality(text) || stream.quality || "Auto";
  } catch (_) {
    return stream.quality || "Auto";
  }
}
async function finalizeStreams(streams, context = {}) {
  const list = cleanStreams(streams);
  const cache2 = /* @__PURE__ */ new Map();
  const qualities = await Promise.all(list.map(async (stream) => {
    if (stream.quality && stream.quality !== "Auto") return stream.quality;
    let pending = cache2.get(stream.url);
    if (!pending) {
      pending = resolveStreamQuality(stream, context);
      cache2.set(stream.url, pending);
    }
    return await pending || stream.quality || "Auto";
  }));
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const stream = list[i];
    const meta = stream._meta || {};
    const provider = meta.provider || context.provider || "";
    const audio = meta.audio || context.audio || "";
    const episodeTitle = meta.episodeTitle || context.episodeTitle || "";
    if (qualities[i]) stream.quality = qualities[i];
    if (provider) stream.name = formatStreamName(provider, audio, stream.quality);
    if (episodeTitle && !String(stream.title || "").includes(episodeTitle)) {
      stream.title = [episodeTitle, stream.title].filter(Boolean).join(" \xB7 ");
    }
    delete stream._meta;
    out.push(stream);
  }
  return cleanStreams(out);
}

// src/providers/animesaturn.js
var SITE = "https://www.animesaturn.net";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
function headers(extra = {}) {
  return { "User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9,en;q=0.8", ...extra };
}
function cleanTitle(value) {
  return cleanText(value).replace(/\s+Sub ITA$/i, "").replace(/\s*\(ITA\)$/i, "").replace(/\s+ITA$/i, "").replace(/\s+Sub$/i, "").trim();
}
async function searchSite(query) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (title, url, year) => {
    const clean = cleanTitle(title);
    if (!clean || !url || seen.has(url)) return;
    seen.add(url);
    out.push({ title: clean, url, year: toInt(year, 0) });
  };
  try {
    const data = await getJson(withQuery(SITE + "/api/search", { q: query.trim() }), {
      headers: headers({ Referer: SITE + "/", Accept: "application/json" })
    });
    for (const r of (data == null ? void 0 : data.results) || []) add(r.title, absoluteUrl(SITE + "/", r.url), r.year);
    return out;
  } catch (err) {
    console.warn("[AnimeSaturn] api search failed:", err.message);
  }
  for (const url of [withQuery(SITE + "/filter", { key: query.trim() }), withQuery(SITE + "/animelist", { search: query.trim() })]) {
    try {
      const html = await getText(url, { headers: headers() });
      const $ = parseHtml(html);
      $('a[href*="/anime/"]').each((_, el) => {
        const href = $(el).attr("href") || "";
        if (!/\/anime\/[^/]+/.test(href)) return;
        const img = $(el).find("img").first();
        const title = img.attr("alt") || $(el).find(".ac__title, .title, h3").first().text() || $(el).text();
        add(title, absoluteUrl(SITE + "/", href), 0);
      });
      if (out.length) return out;
    } catch (err) {
      console.warn("[AnimeSaturn] search failed:", url, err.message);
    }
  }
  return out;
}
async function findAnimeCandidates(media) {
  const { candidates } = await findTitleCandidates(media, searchSite, (item) => ({
    titles: [item.title],
    year: item.year,
    url: item.url
  }), {
    onError: (query, err) => console.warn("[AnimeSaturn] search failed:", query, err.message)
  });
  return candidates;
}
function parseEpisodes(html) {
  const $ = parseHtml(html);
  const episodes = [];
  const seen = /* @__PURE__ */ new Set();
  $('a[href*="/episode/"], a[href*="/ep/"]').each((_, el) => {
    const href = $(el).attr("href") || "";
    const url = absoluteUrl(SITE + "/", href);
    if (!url || seen.has(url)) return;
    const text = cleanText($(el).text());
    const fromHref = href.match(/\/ep-(\d+)/i) || href.match(/\/ep\/(\d+)/i) || href.match(/\/episode\/[^/]+\/(\d+)/i);
    const number = toInt(fromHref == null ? void 0 : fromHref[1], 0) || toInt((text.match(/\d+/) || [])[0], 0);
    if (!number) return;
    seen.add(url);
    episodes.push({ number, url, name: text || `Episodio ${number}` });
  });
  return episodes.sort((a, b) => a.number - b.number);
}
function xorDecode(encoded, key) {
  const raw = decodeBase64(encoded);
  let out = "";
  for (let i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  return out;
}
async function resolveSaturnEmbed(embedUrl) {
  const target = new URL(embedUrl);
  const idMatch = target.pathname.match(/\/embed\/(\d+)/);
  const token = target.searchParams.get("token") || "";
  const expires = target.searchParams.get("expires") || "";
  if (!idMatch || !token) throw new Error("AnimeSaturn: unsupported embed URL");
  const playlistUrl = `${target.origin}/embed/${idMatch[1]}/playlist?token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}`;
  const data = await getJson(playlistUrl, { headers: headers({ Referer: embedUrl, Accept: "*/*" }) });
  const encoded = (data == null ? void 0 : data.d) || "";
  if (!encoded) throw new Error("AnimeSaturn: empty playlist response");
  return xorDecode(encoded, token);
}
async function resolveEpisode(episodeUrl, episodeTitle) {
  const streams = [];
  const addStream = (url, title, type) => {
    if (!/^https?:\/\//i.test(url)) return;
    const stream = makeStream({
      url,
      name: "AnimeSaturn",
      title,
      quality: "Auto",
      type,
      provider: "AnimeSaturn",
      audio: "SUB",
      episodeTitle,
      headers: headers({ Referer: "https://play.saturncdn.net/", Accept: "*/*" })
    });
    if (stream) streams.push(stream);
  };
  const apiPath = new URL(episodeUrl).pathname.replace(/^\/episode\//, "/api/watch/");
  try {
    const data = await getJson(SITE + apiPath, {
      headers: headers({ Referer: episodeUrl, Accept: "application/json" })
    });
    if (data == null ? void 0 : data.ok) {
      const embed = data.videoUrl || "";
      if (/\.(?:m3u8|mp4)(\?|$)/i.test(embed)) {
        addStream(embed, "Server principale", /\.m3u8/i.test(embed) ? "hls" : "mp4");
      } else if (embed) {
        try {
          addStream(await resolveSaturnEmbed(embed), "Server principale", "hls");
        } catch (err) {
          console.warn("[AnimeSaturn] embed failed:", err.message);
        }
      }
      for (const server of data.servers || []) {
        if (!(server == null ? void 0 : server.link) || server.link === embed) continue;
        if (/\.(?:m3u8|mp4)(\?|$)/i.test(server.link)) addStream(server.link, server.name || "Server", /\.m3u8/i.test(server.link) ? "hls" : "mp4");
      }
    }
  } catch (err) {
    console.warn("[AnimeSaturn] watch api failed:", err.message);
  }
  if (!streams.length) {
    try {
      const html = await getText(episodeUrl, { headers: headers({ Referer: SITE + "/" }) });
      const $ = parseHtml(html);
      const watchHref = $('a[href*="/watch?file="]').first().attr("href") || "";
      if (watchHref) {
        const watchUrl = absoluteUrl(SITE + "/", watchHref);
        try {
          const playerHtml = await getText(watchUrl, { headers: headers({ Referer: episodeUrl }) });
          const player$ = parseHtml(playerHtml);
          const videoUrl = player$("video source").first().attr("src") || (playerHtml.match(/src="([^"]+\.mp4[^"]*)"/) || [])[1] || (playerHtml.match(/file:\s*"([^"]+)"/) || [])[1] || "";
          if (videoUrl) addStream(absoluteUrl(watchUrl, videoUrl), "Server principale", /\.m3u8/i.test(videoUrl) ? "hls" : "mp4");
        } catch (err) {
          console.warn("[AnimeSaturn] watch page failed:", err.message);
        }
      }
      const direct = uniq([
        ...Array.from(html.matchAll(/<video[^>]+src=["']([^"']+)["']/gi), (m) => m[1]),
        ...Array.from(html.matchAll(/<source[^>]+src=["']([^"']+)["']/gi), (m) => m[1]),
        ...Array.from(html.matchAll(/file:\s*["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/gi), (m) => m[1])
      ]);
      for (const url of direct) addStream(absoluteUrl(episodeUrl, url), "Server principale", /\.m3u8/i.test(url) ? "hls" : "mp4");
    } catch (err) {
      console.warn("[AnimeSaturn] episode page failed:", err.message);
    }
  }
  return streams;
}
async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const candidates = await findAnimeCandidates(media);
    if (!candidates.length) {
      console.warn(`[AnimeSaturn] no match for "${media.title}"`);
      return results;
    }
    for (const candidate of candidates.slice(0, 3)) {
      const anime = candidate.item;
      try {
        const pageHtml = await getText(anime.url, { headers: headers({ Referer: SITE + "/" }) });
        const episodes = parseEpisodes(pageHtml);
        const target = pickEpisodeFor(episodes, media, { candidateSeason: candidate.candidateSeason });
        if (!target) continue;
        const episodeTitle = target.name || (media.type === "movie" ? anime.title : `Episodio ${target.number}`);
        results.push(...await resolveEpisode(target.url, episodeTitle));
        if (results.length) break;
      } catch (err) {
        console.warn("[AnimeSaturn] candidate failed:", anime.title, err.message);
      }
    }
    if (!results.length) console.warn(`[AnimeSaturn] no playable episode for "${media.title}"`);
  } catch (err) {
    console.warn("[AnimeSaturn]", (err == null ? void 0 : err.message) || err);
  }
  return finalizeStreams(results, { provider: "AnimeSaturn", audio: "SUB" });
}
