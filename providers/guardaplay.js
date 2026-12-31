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

// src/providers/guardaplay.js
var guardaplay_exports = {};
__export(guardaplay_exports, {
  getStreams: () => getStreams
});
module.exports = __toCommonJS(guardaplay_exports);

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
var CookieJar = class {
  constructor() {
    this.cookies = /* @__PURE__ */ new Map();
  }
  setFromHeader(header) {
    if (!header) return;
    const text = Array.isArray(header) ? header.join(", ") : String(header);
    const re = /(?:^|,\s*)([A-Za-z0-9_\-]+)=([^;,\s]*)/g;
    let m;
    while (m = re.exec(text)) this.cookies.set(m[1], m[2]);
  }
  set(name, value) {
    this.cookies.set(name, value);
  }
  header() {
    const out = [];
    for (const [name, value] of this.cookies) out.push(`${name}=${value}`);
    return out.join("; ");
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
async function postForm(url, data, options = {}) {
  return post(url, data, { ...options, isForm: true });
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
function decodeBase64(value) {
  const cleaned = String(value || "").replace(/\s+/g, "");
  const binary = atob(cleaned);
  try {
    return decodeURIComponent(Array.prototype.map.call(binary, (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, "0")}`).join(""));
  } catch (_) {
    return binary;
  }
}
function decodeJsEscapes(value) {
  return String(value || "").replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\\//g, "/").replace(/\\"/g, '"').replace(/\\'/g, "'");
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

// src/core/extractors/vixcloud.js
var VIX_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0";
function balancedBlock(text, start) {
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return "";
}
function parseVixEmbed(script) {
  const marker = script.search(/window\.masterPlaylist\s*=/);
  if (marker < 0) return null;
  const brace = script.indexOf("{", marker);
  if (brace < 0) return null;
  const block = balancedBlock(script, brace);
  if (!block) return null;
  const url = (block.match(/\burl\s*:\s*['"]([^'"]+)['"]/) || [])[1] || "";
  const token = (block.match(/\btoken['"]?\s*:\s*['"]([^'"]+)['"]/) || [])[1] || "";
  const expires = (block.match(/\bexpires['"]?\s*:\s*['"]?(\d+)['"]?/) || [])[1] || "";
  if (!url || !token || !expires) return null;
  const canPlayFHD = /window\.canPlayFHD\s*=\s*true/.test(script);
  return { url, token, expires, canPlayFHD };
}
async function extractVixCloud(url, options = {}) {
  const referer = options.referer || "";
  const jar = options.jar || new CookieJar();
  const headers2 = {
    Accept: "*/*",
    "Cache-Control": "no-cache",
    "User-Agent": VIX_UA,
    ...options.headers || {}
  };
  const target = String(url).replace(/&amp;/g, "&");
  const res = await getText(target, { headers: headers2, referer, jar, timeout: options.timeout || 2e4 });
  const scripts = res.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) || [];
  let script = "";
  for (const block of scripts) {
    const body = block.replace(/^<script\b[^>]*>/i, "").replace(/<\/script>$/i, "");
    if (body.includes("masterPlaylist")) {
      script = body;
      break;
    }
  }
  if (!script) throw new Error("VixCloud: masterPlaylist script not found");
  const master = parseVixEmbed(script);
  if (!master) throw new Error("VixCloud: masterPlaylist params not found");
  let playlistUrl = `${master.url}?token=${master.token}&expires=${master.expires}`;
  if (master.canPlayFHD) playlistUrl += "&h=1";
  const outHeaders = { ...headers2 };
  if (referer) outHeaders.Referer = referer;
  return { url: playlistUrl, headers: outHeaders };
}

// src/core/extractors/vixsrc.js
async function extractVixSrc(url, options = {}) {
  const match = String(url).match(/vixsrc\.to\/(tv|movie)\/([^/?#]+)(?:\/([^/?#]+)\/([^/?#]+))?/i);
  if (!match) throw new Error("VixSrc: unsupported URL");
  const [, type, id, season, episode] = match;
  const apiUrl = type === "tv" ? `https://vixsrc.to/api/tv/${id}/${season}/${episode}?lang=it` : `https://vixsrc.to/api/movie/${id}?lang=it`;
  const data = await getJson(apiUrl, {
    headers: { Accept: "application/json", Referer: "https://vixsrc.to/", ...options.headers || {} },
    timeout: options.timeout || 2e4
  });
  const src = data == null ? void 0 : data.src;
  if (!src) throw new Error("VixSrc: no embed in API response");
  const embedUrl = new URL(src, "https://vixsrc.to/").href;
  const resolved = await extractVixCloud(embedUrl, {
    referer: "https://vixsrc.to/",
    timeout: options.timeout || 2e4
  });
  resolved.headers = { ...resolved.headers, Origin: "https://vixsrc.to", Referer: "https://vixsrc.to/" };
  return resolved;
}

// src/providers/guardaplay.js
var SITE = "https://guardaplay.beauty";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36";
function headers(extra = {}) {
  return { "User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9,en;q=0.8", Referer: SITE + "/", ...extra };
}
function fixPoster(url) {
  if (!url) return "";
  return url.startsWith("//") ? `https:${url}` : url;
}
function parseList(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  $("ul.post-lst > li").each((_, li) => {
    const href = $(li).find("a.lnk-blk").first().attr("href") || "";
    if (!href || href.includes("/episodes/")) return;
    const title = cleanText($(li).find(".entry-title").first().text());
    if (!title) return;
    const url = absoluteUrl(SITE + "/", href);
    if (seen.has(url)) return;
    seen.add(url);
    out.push({
      title,
      url,
      year: toInt(cleanText($(li).find(".year").first().text()), 0),
      poster: fixPoster($(li).find(".post-thumbnail img").first().attr("src") || ""),
      isSeries: url.includes("/series/")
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
var publicConfigPromise = null;
async function publicConfig() {
  if (!publicConfigPromise) {
    publicConfigPromise = getText(SITE + "/", { headers: headers() }).then((home) => decodePublicConfig(home)).catch(() => null);
  }
  return publicConfigPromise;
}
async function searchSuggest(query) {
  try {
    const config = await publicConfig();
    if (!(config == null ? void 0 : config.url) || !(config == null ? void 0 : config.nonce)) return [];
    const res = await postForm(config.url, {
      action: "action_tr_search_suggest",
      nonce: config.nonce,
      term: query
    }, {
      headers: headers({ "X-Requested-With": "XMLHttpRequest", Origin: SITE, Referer: SITE + "/", Accept: "*/*" }),
      timeout: 15e3
    });
    const $ = parseHtml(res.text);
    const items = [];
    const seen = /* @__PURE__ */ new Set();
    $("a[href]").each((_, a) => {
      const url = absoluteUrl(SITE + "/", $(a).attr("href") || "");
      const title = cleanText($(a).text());
      if (!title || !url || !/\/(movies|series)\//.test(url) || seen.has(url)) return;
      seen.add(url);
      items.push({ title, url, year: 0, isSeries: url.includes("/series/") });
    });
    return items;
  } catch (err) {
    console.warn("[GuardaPlay] suggest failed:", err.message);
    return [];
  }
}
async function scanCachedLists() {
  const pages = [SITE + "/", SITE + "/movies/", SITE + "/series/"];
  const results = await Promise.allSettled(pages.map((url) => getText(url, { headers: headers(), timeout: 12e3 })));
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const res of results) {
    if (res.status !== "fulfilled") continue;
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
    const res = await get(withQuery(SITE + "/", { s: query.trim() }), { headers: headers(), timeout: 15e3 });
    if (res.ok) items = parseList(res.text);
  } catch (err) {
    console.warn("[GuardaPlay] search failed:", query, err.message);
  }
  if (!items.length) items = await searchSuggest(query);
  return items;
}
async function findTitle(media) {
  var _a;
  const filter = (item) => media.type === "tv" ? item.isSeries : !item.isSeries;
  const info = (item) => ({ titles: [item.title], year: item.year, url: item.url });
  const { candidates } = await findTitleCandidates(media, searchSite, info, { filter, batchSize: 2 });
  if (candidates.length) return candidates[0].item;
  const scanned = (await scanCachedLists()).filter(filter);
  return ((_a = rankMatches(media, scanned, info)[0]) == null ? void 0 : _a.item) || null;
}
function parseEpisodeLis(lis, seasonHint) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const li of lis) {
    const $ = parseHtml(li);
    const href = $("a.lnk-blk").first().attr("href") || "";
    if (!href) continue;
    const url = absoluteUrl(SITE + "/", href);
    if (seen.has(url)) continue;
    const numText = cleanText($(".num-epi").first().text());
    const match = numText.match(/(\d+)\s*[x×]\s*(\d+)/) || href.match(/(\d+)x(\d+)\/?$/);
    const season = match ? toInt(match[1], seasonHint || 1) : seasonHint || 1;
    const ep = match ? toInt(match[2], 0) : 0;
    if (!ep) continue;
    seen.add(url);
    out.push({ season, episode: ep, url });
  }
  return out;
}
async function fetchSeason(post2, season, seriesUrl) {
  const variants = [
    { action: "action_select_season", post: post2, season: String(season) },
    { action: "action_select_season", post_id: post2, season: String(season) }
  ];
  for (const form of variants) {
    try {
      const res = await postForm(SITE + "/wp-admin/admin-ajax.php", form, {
        headers: headers({ "X-Requested-With": "XMLHttpRequest", Origin: SITE, Referer: seriesUrl }),
        timeout: 15e3
      });
      const $ = parseHtml(res.text);
      const lis = $("li").map((_, el) => $.html(el)).get();
      const eps = parseEpisodeLis(lis, season);
      if (eps.length) return eps;
    } catch (err) {
      console.warn("[GuardaPlay] season ajax failed:", err.message);
    }
  }
  return [];
}
async function findEpisode(seriesUrl, season, episode) {
  var _a;
  const html = await getText(seriesUrl, { headers: headers() });
  const $ = parseHtml(html);
  const seasons = [];
  $("li.sel-temp a[data-season]").each((_, a) => {
    const num = toInt($(a).attr("data-season"), 0);
    const post2 = $(a).attr("data-post") || "";
    if (num && !seasons.some((s) => s.season === num)) seasons.push({ season: num, post: post2 });
  });
  const inPageLis = $("#episode_by_temp li").map((_, el) => $.html(el)).get();
  const inPage = parseEpisodeLis(inPageLis, 0);
  const current = toInt(cleanText($(".choose-season .n_s").first().text()), 0) || ((_a = inPage[0]) == null ? void 0 : _a.season) || 1;
  let all = inPage.filter((ep) => ep.season === season || !inPage.some((x) => x.season === season));
  if (season !== current) {
    const entry = seasons.find((s) => s.season === season);
    if (entry == null ? void 0 : entry.post) {
      const fetched = await fetchSeason(entry.post, season, seriesUrl);
      if (fetched.length) all = fetched;
    }
  }
  if (!all.some((ep) => ep.season === season)) {
    const entry = seasons.find((s) => s.season === season);
    if (entry == null ? void 0 : entry.post) {
      const fetched = await fetchSeason(entry.post, season, seriesUrl);
      if (fetched.length) all = fetched;
    }
  }
  return all.find((ep) => ep.season === season && ep.episode === episode) || null;
}
function extractEmbeds(html, baseUrl) {
  const $ = parseHtml(html);
  const names = /* @__PURE__ */ new Map();
  $("ul.aa-tbs-video a.btn").each((_, a) => {
    const id = ($(a).attr("href") || "").replace(/^#/, "");
    const server = cleanText($(a).find(".server").first().text()) || cleanText($(a).text());
    if (id) names.set(id, server);
  });
  const embeds = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (name, src) => {
    const cleaned = String(src || "").replace(/&#0?38;/g, "&").trim();
    if (!cleaned || cleaned.startsWith("about:")) return;
    const url = absoluteUrl(baseUrl, cleaned);
    if (!url || seen.has(url)) return;
    seen.add(url);
    embeds.push({ name: name || "Server", url });
  };
  $("#aa-options div.video").each((_, div) => {
    const iframe = $(div).find("iframe").first();
    if (!iframe.length) return;
    const src = iframe.attr("data-src") || iframe.attr("src") || "";
    add(names.get($(div).attr("id") || "") || "Server", src);
  });
  if (!embeds.length) {
    $("iframe[src], iframe[data-src]").each((_, iframe) => {
      const src = $(iframe).attr("data-src") || $(iframe).attr("src") || "";
      if (!/acceptable|a-ads|ads/i.test(src)) add("Server", src);
    });
  }
  return embeds;
}
function findMediaInText(raw) {
  const text = String(raw || "").replace(/\\\//g, "/");
  const out = uniq([
    ...Array.from(text.matchAll(/https?:\/\/[^"'\s<>\\]+?\.m3u8[^"'\s<>\\]*/gi), (m) => m[0]),
    ...Array.from(text.matchAll(/https?:\/\/[^"'\s<>\\]+?\.mp4[^"'\s<>\\]*/gi), (m) => m[0]),
    ...Array.from(text.matchAll(/(?:sources\s*:\s*\[\s*|file\s*:\s*)["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/gi), (m) => m[1])
  ]);
  return out.filter((url) => /^https?:\/\//i.test(url));
}
async function extractUqload(url, pageReferer) {
  const target = new URL(url);
  const host = target.host;
  const playerReferer = `https://${host}/`;
  const code = target.pathname.replace(/\/+$/, "").split("/").pop().split(".")[0].split("-").pop();
  const h = headers({ Referer: pageReferer, Accept: "*/*" });
  let links = [];
  try {
    const html = await getText(url, { headers: h });
    links = findMediaInText(html);
    if (!links.length && code) {
      const res = await postForm(`https://${host}/dl`, {
        op: "embed",
        file_code: code,
        auto: "1",
        referer: pageReferer
      }, { headers: headers({ Referer: url, Origin: `https://${host}`, Accept: "*/*" }) });
      links = findMediaInText(res.text);
      if (!links.length && res.text.includes("eval(function(p,a,c,k,e,d)")) {
        links = findMediaInText(unpackJs(res.text));
      }
    }
  } catch (err) {
    console.warn("[GuardaPlay] uqload failed:", err.message);
  }
  const ordered = links.sort((a, b) => Number(b.toLowerCase().includes("master")) - Number(a.toLowerCase().includes("master")));
  const headersOut = headers({ Referer: playerReferer, Origin: `https://${host}`, "User-Agent": UA });
  return ordered.slice(0, 1).map((videoUrl) => makeStream({
    url: videoUrl,
    name: "GuardaPlay",
    title: "Uqload",
    quality: "Auto",
    type: /\.m3u8(\?|$)/i.test(videoUrl) ? "hls" : "mp4",
    headers: headersOut
  })).filter(Boolean);
}
async function extractGeneric(target, referer) {
  if (/\.(?:mp4|m3u8)(\?|$)/i.test(target)) {
    return [makeStream({
      url: target,
      name: "GuardaPlay",
      title: "Server",
      quality: "Auto",
      headers: headers({ Referer: referer })
    })].filter(Boolean);
  }
  try {
    const html = await getText(target, { headers: headers({ Referer: referer }) });
    const unpacked = decodeJsEscapes(unpackJs(html));
    const links = findMediaInText(`${html}
${unpacked}`);
    return links.slice(0, 2).map((videoUrl) => makeStream({
      url: videoUrl,
      name: "GuardaPlay",
      title: "Server",
      quality: "Auto",
      type: /\.m3u8(\?|$)/i.test(videoUrl) ? "hls" : "mp4",
      headers: headers({ Referer: target })
    })).filter(Boolean);
  } catch (err) {
    console.warn("[GuardaPlay] generic embed failed:", err.message);
    return [];
  }
}
async function resolveEmbed(embed, pageUrl) {
  let target = embed.url;
  try {
    const res = await get(embed.url, { headers: headers({ Referer: pageUrl }), timeout: 15e3 });
    const html = res.text || "";
    const finalHost = new URL(res.url).host;
    const mainHost = new URL(SITE).host;
    if (finalHost !== mainHost) {
      target = res.url;
    } else {
      const $ = parseHtml(html);
      const iframe = $("iframe[src]").first().attr("src") || "";
      const fromIframe = iframe && /^https?:\/\//i.test(iframe) ? iframe : "";
      const fromRegex = (html.match(/(?:src|location(?:\.href)?|href)\s*[=:]\s*["'](https?:[^"']+)["']/) || [])[1] || "";
      target = fromIframe || fromRegex || "";
    }
  } catch (err) {
    console.warn("[GuardaPlay] embed page failed:", embed.url, err.message);
    return [];
  }
  if (!target) return [];
  const lower = target.toLowerCase();
  const name = embed.name.toLowerCase();
  if (/loadm|mload|abyss/.test(lower) || /loadm|mload/.test(name)) {
    console.warn("[GuardaPlay] LoadM/Abyss server skipped (needs local proxy):", target);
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
        name: "GuardaPlay",
        title: "VixSrc",
        quality: "Auto",
        type: "hls",
        headers: resolved.headers
      })].filter(Boolean);
    } catch (err) {
      console.warn("[GuardaPlay] vixsrc failed:", err.message);
      return [];
    }
  }
  return extractGeneric(target, embed.url);
}
async function getStreams(tmdbId, mediaType, season, episode) {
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
    if (media.type === "tv") {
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
        console.warn("[GuardaPlay] embed failed:", embed.url, err.message);
        return [];
      }
    });
    for (const streams of resolved) if (streams == null ? void 0 : streams.length) results.push(...streams);
    return finalizeStreams(results, { provider: "GuardaPlay", audio: "ITA", episodeTitle });
  } catch (err) {
    console.warn("[GuardaPlay]", (err == null ? void 0 : err.message) || err);
  }
  return finalizeStreams(results, { provider: "GuardaPlay", audio: "ITA" });
}
