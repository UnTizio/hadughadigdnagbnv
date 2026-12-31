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

// src/providers/onlineserietv.js
var onlineserietv_exports = {};
__export(onlineserietv_exports, {
  getStreams: () => getStreams,
  parseUpCaptcha: () => parseUpCaptcha,
  resolveUprotLink: () => resolveUprotLink,
  uprotKey: () => uprotKey
});
module.exports = __toCommonJS(onlineserietv_exports);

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
async function post(url, body, options = {}) {
  const headers2 = { ...options.headers || {} };
  const isObject = body && typeof body === "object";
  const payload = isObject && !options.isForm ? JSON.stringify(body) : options.isForm ? encodeForm(body) : body;
  if (isObject && !hasHeader(headers2, "content-type")) {
    setHeader(headers2, "Content-Type", options.isForm ? "application/x-www-form-urlencoded" : "application/json");
  }
  return request(url, { ...options, method: "POST", headers: headers2, body: payload });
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
async function mapLimit(items, limit, fn) {
  const list = Array.from(items || []);
  const results = new Array(list.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit || 1), list.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= list.length) return;
      try {
        results[index] = await fn(list[index], index);
      } catch (_) {
        results[index] = void 0;
      }
    }
  });
  await Promise.all(workers);
  return results;
}
function uniq(values) {
  return [...new Set(values.filter((value) => value !== void 0 && value !== null && value !== ""))];
}
function toInt(value, fallback = 0) {
  const n = parseInt(String(value != null ? value : ""), 10);
  return Number.isFinite(n) ? n : fallback;
}
function unpackJs(source) {
  const input = String(source || "");
  const match = input.match(/eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/);
  if (!match) return input;
  const payload = match[1];
  const radix = Number(match[2]);
  const count = Number(match[3]);
  const words = match[4].split("|");
  if (!Number.isFinite(radix) || !Number.isFinite(count) || radix < 2 || radix > 62) return input;
  return payload.replace(/\b[a-zA-Z0-9]+\b/g, (token) => {
    const index = parseInt(token, 36);
    return Number.isFinite(index) && index < words.length && words[index] ? words[index] : token;
  });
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

// src/providers/onlineserietv.js
var SITE = "https://onlineserietv.lol";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
function headers(extra = {}) {
  return { "User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9,en;q=0.8", ...extra };
}
var WORKER_URL = "https://upcaptcha-vision.diegon7771.workers.dev";
var WORKER_KEY = "df07388fea754e54b0e19a1ab7dc994ef0af7cc2627845ce";
var UP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36";
var UP_COOKIE2 = "ccd14f7d7ee32ff386eefcfda920a476";
var FIELD_RE = /name=["'](upcapt_[A-Za-z0-9]+)["']/;
var CELL_START_RE = /<[^>]+class=["'][^"']*upcaptcha-cell[^"']*["'][^>]*data-idx=/i;
var STRONG_RE = /<strong>([^<]{1,40})<\/strong>/g;
var CELL_RE = /<[^>]+class=["'][^"']*upcaptcha-cell[^"']*["'][^>]*data-idx=["'](\d+)["'][^>]*>[\s\S]*?<img[^>]+src=["'](data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+)["']/gi;
var COMMENT_RE = /<!--[\s\S]*?-->/g;
var HIDDEN_DIV_RE = /<div[^>]*style=["'][^"']*display\s*:\s*none[^"']*["'][^>]*>[\s\S]*?<\/div>/gi;
var BUTTOK_RE = /href=["'](https?:\/\/[^"'/]+\/uprot[a-z]{0,4}\/[^/"']+\/[^/"']+\/?)[\"'][^>]*>\s*<button/i;
var MS_PLAYER_RE = /^https?:\/\/(?:www\.)?maxstream\.video\/(?!uprot)[A-Za-z0-9]+\/[A-Za-z0-9]+\/?$/i;
var RAW_HEX_RE = /rawHex\s*=\s*["']([a-fA-F0-9]{20,8192})["']/;
var VID_RE1 = /\/freeswatcee\/([A-Za-z0-9]+)/;
var VID_RE2 = /\/videostreax\/[A-Za-z0-9]+\/([A-Za-z0-9]+)/;
var UPROT_KEY_RE = /^https?:\/\/uprot\.net\/(ms(?:fi?|ei)\/[A-Za-z0-9+/=_.-]{4,300}?)\/?$/i;
var EVAL_RE = /eval\(function\(p,a,c,k,e,d\)[\s\S]*?\}\([\s\S]*?\.split\(['"]\|['"]\)[\s\S]*?\)\s*\)/g;
function decodeEntities(input) {
  return String(input || "").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-fA-F]+);/g, (m, n) => String.fromCharCode(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
function uprotKey(link) {
  const match = String(link || "").trim().match(UPROT_KEY_RE);
  return match ? match[1] : "";
}
function parseUpCaptcha(html) {
  const fieldMatch = html.match(FIELD_RE);
  if (!fieldMatch) return null;
  const first = html.search(CELL_START_RE);
  if (first < 0) return null;
  const before = html.slice(Math.max(0, first - 4e3), first);
  let target = "";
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
    "User-Agent": UP_UA,
    Origin: "https://uprot.net",
    Referer: "https://uprot.net/",
    "Content-Type": "application/x-www-form-urlencoded",
    ...jar ? { Cookie: jar.header() } : {},
    ...extra
  };
}
function makeUpJar() {
  return {
    map: /* @__PURE__ */ new Map([["cookie2", UP_COOKIE2], ["uprot_session_pxx", "1"]]),
    header() {
      return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    merge(setCookies) {
      var _a;
      for (const raw of setCookies || []) {
        const first = String(raw).split(";")[0];
        const name = (_a = first.split("=")[0]) == null ? void 0 : _a.trim();
        const value = first.slice(first.indexOf("=") + 1).trim();
        if (name && first.includes("=")) this.map.set(name, value);
      }
    }
  };
}
async function upPost(link, body, jar) {
  var _a, _b;
  const res = await post(link, body, {
    headers: upHeaders(jar),
    followRedirects: false,
    timeout: 35e3
  });
  const setCookies = (_a = res.headers) == null ? void 0 : _a["set-cookie"];
  if (setCookies) jar.merge(String(setCookies).split(/,(?=\s*[A-Za-z0-9_\-]+=)/));
  return { html: res.text || "", location: ((_b = res.headers) == null ? void 0 : _b.location) || "" };
}
async function solveUpCaptcha(cap) {
  try {
    const res = await post(`${WORKER_URL}/solve`, {
      target: cap.target,
      images: cap.cells.map((cell) => cell.src)
    }, {
      headers: { "x-worker-auth": WORKER_KEY, "Content-Type": "application/json; charset=utf-8" },
      timeout: 35e3
    });
    if (!res.ok) {
      console.warn("[OnlineSerieTV] worker", res.status, String(res.text || "").slice(0, 200));
      return "";
    }
    const obj = res.data;
    const array = obj == null ? void 0 : obj.indices;
    if (!Array.isArray(array)) return "";
    const picked = [...new Set(array.map((i) => toInt(i, -1)).filter((i) => i >= 0 && i < cap.cells.length))].sort((a, b) => a - b);
    if (!picked.length) return "";
    return picked.map((i) => cap.cells[i].idx).join(",");
  } catch (err) {
    console.warn("[OnlineSerieTV] worker failed:", err.message);
    return "";
  }
}
function findButtok(html) {
  const clean = String(html || "").replace(COMMENT_RE, "").replace(HIDDEN_DIV_RE, "");
  const match = clean.match(BUTTOK_RE);
  return match ? match[1] : "";
}
async function attemptUprot(link, html, jar, left, lastLocation) {
  var _a;
  const found = findButtok(html);
  if (found) return found;
  if (lastLocation && lastLocation.includes("/uprot")) {
    try {
      const res = await get(absoluteUrl(link, lastLocation), {
        headers: { "User-Agent": UP_UA, Referer: link, Cookie: jar.header() },
        followRedirects: false,
        timeout: 35e3
      });
      const setCookies = (_a = res.headers) == null ? void 0 : _a["set-cookie"];
      if (setCookies) jar.merge(String(setCookies).split(/,(?=\s*[A-Za-z0-9_\-]+=)/));
      const extra = findButtok(res.text || "");
      if (extra) return extra;
    } catch (err) {
      console.warn("[OnlineSerieTV] uprot hop failed:", err.message);
    }
  }
  const cap = parseUpCaptcha(html);
  if (!cap || !jar.map.has("PHPSESSID") || left <= 0) return "";
  const answer = await solveUpCaptcha(cap);
  if (!answer) return "";
  const form = `${encodeURIComponent(cap.field)}=${encodeURIComponent(answer)}`;
  const next = await upPost(link, form, jar);
  return attemptUprot(link, next.html, jar, left - 1, next.location);
}
async function unlockUprot(link) {
  const jar = makeUpJar();
  const first = await upPost(link, "", jar);
  return attemptUprot(link, first.html, jar, 3, first.location);
}
function vidFrom(url) {
  if (!url) return "";
  const a = String(url).match(VID_RE1);
  if (a) return a[1];
  const b = String(url).match(VID_RE2);
  return b ? b[1] : "";
}
function playerFromHex(body) {
  const match = String(body || "").match(RAW_HEX_RE);
  if (!match) return "";
  const hex = match[1];
  let decoded = "";
  for (let i = 0; i < hex.length; i += 2) {
    const code = parseInt(hex.slice(i, i + 2), 16);
    if (Number.isFinite(code)) decoded += String.fromCharCode(code);
  }
  decoded = decoded.split("").reverse().join("");
  return /^https?:\/\/[^\s"'<>]+$/.test(decoded) ? decoded : "";
}
async function maxstreamPlayerUrl(uprotsUrl) {
  let vid = "";
  const guess = () => vid ? `https://maxstream.video/emilpy0n/${vid}` : "";
  const hop = async (url, referer, left) => {
    var _a;
    const res = await get(url, {
      headers: { "User-Agent": UP_UA, Referer: referer },
      followRedirects: false,
      timeout: 35e3
    });
    const location = ((_a = res.headers) == null ? void 0 : _a.location) || "";
    const body = res.text || "";
    if (!vid) vid = vidFrom(url) || vidFrom(res.url) || vidFrom(location);
    const player = playerFromHex(body);
    if (player) return player;
    const next = location ? absoluteUrl(url, location) : "";
    if (!vid && MS_PLAYER_RE.test(next)) return next;
    if (!vid && MS_PLAYER_RE.test(res.url)) return res.url;
    if (next && left > 0) return hop(next, url, left - 1);
    return guess();
  };
  try {
    return await hop(uprotsUrl, "https://maxstream.video/", 1);
  } catch (err) {
    console.warn("[OnlineSerieTV] maxstream hop failed:", err.message);
    return guess();
  }
}
async function maxstreamM3u8(playerUrl) {
  const res = await get(playerUrl, { headers: { "User-Agent": UP_UA, Referer: "https://maxstream.video/" }, timeout: 35e3 });
  let text = res.text || "";
  if (!text) return "";
  for (const match of text.matchAll(EVAL_RE)) {
    const unpacked = unpackJs(match[0]);
    if (unpacked && unpacked !== match[0]) text += `
${unpacked}`;
  }
  const src = text.match(/src\s*:\s*["'](https?:\/\/[^"'\s]+\.m3u8[^"'\s]*)["']/i);
  if (src) return src[1];
  const any = text.match(/["'](https?:\/\/[^"'\s]+\.m3u8[^"'\s]*)["']/i);
  return any ? any[1] : "";
}
async function cachedPlayer(key) {
  var _a;
  if (!key) return "";
  try {
    const res = await get(`${WORKER_URL}/player?k=${encodeURIComponent(key)}`, {
      headers: { "x-worker-auth": WORKER_KEY },
      timeout: 2e4
    });
    const player = String(((_a = res.data) == null ? void 0 : _a.player) || "");
    return MS_PLAYER_RE.test(player) ? player : "";
  } catch (_) {
    return "";
  }
}
async function storePlayer(key, player) {
  if (!key) return;
  const match = String(player).match(/^https?:\/\/(?:www\.)?maxstream\.video\/([A-Za-z0-9]+)\/([A-Za-z0-9]+)\/?$/i);
  if (!match) return;
  const canonical = `https://maxstream.video/${match[1]}/${match[2]}`;
  try {
    await post(`${WORKER_URL}/player`, { k: key, player: canonical }, {
      headers: { "x-worker-auth": WORKER_KEY, "Content-Type": "application/json; charset=utf-8" },
      timeout: 2e4
    });
  } catch (_) {
  }
}
async function resolveUprotLink(link) {
  const key = uprotKey(link);
  const cached = await cachedPlayer(key);
  if (cached) {
    const m3u82 = await maxstreamM3u8(cached);
    if (m3u82) return m3u82;
  }
  const uprots = await unlockUprot(link);
  if (!uprots) return "";
  const player = await maxstreamPlayerUrl(uprots);
  if (!player) return "";
  const m3u8 = await maxstreamM3u8(player);
  if (!m3u8) return "";
  await storePlayer(key, player);
  return m3u8;
}
function cleanTitle(value) {
  return cleanText(value).replace(/\d{4}$/, "").trim();
}
function parseCards(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  $("#box_movies .movie, .uagb-post__inner-wrap").each((_, el) => {
    const box = $(el);
    const anchor = box.find("a").first();
    const href = anchor.attr("href") || "";
    const title = cleanTitle(box.find("h2, .uagb-post__title").first().text());
    if (!href || !title) return;
    const url = absoluteUrl(SITE + "/", href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({ title, url });
  });
  return out;
}
async function findTitle(media) {
  var _a;
  const searchFn = async (query) => {
    const html = await getText(withQuery(SITE + "/", { s: query.trim() }), { headers: headers({ Referer: SITE + "/" }) });
    return parseCards(html);
  };
  const { candidates } = await findTitleCandidates(media, searchFn, (item) => ({
    titles: [item.title],
    year: 0,
    url: item.url
  }), { onError: (query, err) => console.warn("[OnlineSerieTV] search failed:", query, err.message) });
  return ((_a = candidates[0]) == null ? void 0 : _a.item) || null;
}
function parseMovieLinks(html) {
  const $ = parseHtml(html);
  return uniq($("#hostlinks a").map((_, a) => $(a).attr("href") || "").get().filter(Boolean));
}
function parseEpisodes(html) {
  const $ = parseHtml(html);
  const table = $("#hostlinks > table").first();
  const episodes = [];
  if (!table.length) return episodes;
  let season = 1;
  table.find("tr").each((_, row) => {
    const tds = $(row).children("td");
    if (tds.length === 0) return;
    if (tds.length === 1) {
      const text = cleanText(tds.eq(0).text()).split("- Episodi disponibi")[0];
      const num = toInt((text.match(/\d+/) || [])[0], 0);
      if (num) season = num;
      return;
    }
    const title = cleanText(tds.eq(0).text());
    const links = $(row).find("a").map((__, a) => $(a).attr("href") || "").get().filter(Boolean);
    const ep = toInt(title.split("x").slice(1).join("x").split(" ")[0], 0);
    if (links.length) episodes.push({ season, episode: ep, links });
  });
  return episodes;
}
async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const match = await findTitle(media);
    if (!match) {
      console.warn(`[OnlineSerieTV] no match for "${media.title}"`);
      return results;
    }
    const html = await getText(match.url, { headers: headers({ Referer: SITE + "/" }) });
    let links = [];
    let episodeTitle = media.title;
    if (media.type === "movie") {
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
          console.warn("[OnlineSerieTV] resolve failed:", link);
          return null;
        }
        return makeStream({
          url: m3u8,
          name: "OnlineSerieTV",
          title: "MaxStream",
          quality: "Auto",
          type: "hls",
          headers: headers({ Referer: "https://maxstream.video/" })
        });
      } catch (err) {
        console.warn("[OnlineSerieTV] resolve error:", err.message);
        return null;
      }
    });
    results.push(...resolved.filter(Boolean));
    return finalizeStreams(results, { provider: "OnlineSerieTV", audio: "ITA", episodeTitle });
  } catch (err) {
    console.warn("[OnlineSerieTV]", (err == null ? void 0 : err.message) || err);
  }
  return finalizeStreams(results, { provider: "OnlineSerieTV", audio: "ITA" });
}
