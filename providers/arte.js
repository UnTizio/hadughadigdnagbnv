var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/providers/arte.js
var arte_exports = {};
__export(arte_exports, {
  getStreams: () => getStreams,
  onSettings: () => onSettings
});
module.exports = __toCommonJS(arte_exports);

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
function headerValue(headers, name) {
  var _a;
  if (!headers) return "";
  if (typeof headers.get === "function") {
    try {
      const value = headers.get(name);
      return value == null ? "" : String(value);
    } catch (_) {
      return "";
    }
  }
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return String((_a = headers[key]) != null ? _a : "");
  }
  return "";
}
function copyHeaders(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === "function" && !Array.isArray(headers)) {
    headers.forEach((value, key) => {
      out[String(key).toLowerCase()] = String(value);
    });
    return out;
  }
  if (typeof headers.get === "function") {
    for (const name of ["location", "set-cookie", "content-type", "content-disposition"]) {
      const value = headerValue(headers, name);
      if (value) out[name] = value;
    }
    return out;
  }
  for (const key of Object.keys(headers)) out[String(key).toLowerCase()] = String(headers[key]);
  return out;
}
function setHeader(headers, name, value) {
  if (value === void 0 || value === null) return;
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key];
  }
  headers[name] = String(value);
}
function hasHeader(headers, name) {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === lower);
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
    headers = {},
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
  let currentHeaders = { ...headers };
  if (referer) setHeader(currentHeaders, "Referer", referer);
  const shouldFollow = followRedirects !== void 0 ? followRedirects : redirect !== "manual";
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
          redirect: "manual"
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
      currentUrl = new URL(location, currentUrl).href;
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
      url: currentUrl,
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

// src/core/util.js
function uniq(values) {
  return [...new Set(values.filter((value) => value !== void 0 && value !== null && value !== ""))];
}
function toInt(value, fallback = 0) {
  const n = parseInt(String(value != null ? value : ""), 10);
  return Number.isFinite(n) ? n : fallback;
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
    if (seasonNumber >= 0 && episodeNumber > 0) {
      try {
        const seasonData = await tmdb(`/tv/${id}/season/${seasonNumber}`);
        const ep = (seasonData.episodes || []).find((e) => toInt(e.episode_number, -1) === episodeNumber);
        if (ep) {
          result.episodeTitle = ep.name || "";
          result.episodeAirDate = ep.air_date || "";
        }
      } catch (_) {
      }
    }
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
function normalizeTitle(value) {
  let s = String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " e ").replace(/[’'`]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  return s;
}
function titleVariants(value) {
  const base = normalizeTitle(value);
  const out = [base];
  for (const article of ARTICLES) {
    if (base.startsWith(article) && base.length > article.length + 2) out.push(base.slice(article.length).trim());
  }
  return uniq(out.filter(Boolean));
}
function tokenScore(a, b) {
  const ta = a.split(" ").filter(Boolean);
  const tb = b.split(" ").filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let common = 0;
  for (const token of setA) if (setB.has(token)) common++;
  const precision = common / setA.size;
  const recall = common / setB.size;
  return precision + recall === 0 ? 0 : 2 * precision * recall / (precision + recall);
}
function titleScore(wanted, candidate) {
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
function pickBestMatch(media, items, info, options = {}) {
  var _a, _b;
  const minTitle = (_a = options.minTitle) != null ? _a : 0.58;
  const wantedTitles = ((_b = media.titles) == null ? void 0 : _b.length) ? media.titles : [media.title, media.originalTitle];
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
function normalizeHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(headers || {})) {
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
  const headers = normalizeHeaders(input.headers);
  const name = input.name || "Stream";
  const title = input.title || quality;
  const stream = {
    name,
    title,
    url,
    quality,
    type,
    headers
  };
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
function streamLabel(provider, language) {
  return language ? `${provider} \xB7 ${language}` : provider;
}

// src/providers/arte.js
var API2 = "https://api.arte.tv/api";
var COLLECTION_ZONE = "adcc5a2e-85f2-4dfb-9fc6-72755ff56267";
var LANG_CODES = ["it", "en", "fr", "de", "es", "pl"];
var LANG_NAMES = {
  it: "Italiano",
  en: "English",
  fr: "Fran\xE7ais",
  de: "Deutsch",
  es: "Espa\xF1ol",
  pl: "Polski"
};
var COUNTRIES = { it: "IT", en: "GB", fr: "FR", de: "DE", es: "ES", pl: "PL" };
function onSettings() {
  return [
    {
      type: "select",
      key: "language",
      label: "Lingua",
      defaultValue: "it",
      options: LANG_CODES.map((code) => ({ label: LANG_NAMES[code], value: code }))
    }
  ];
}
function currentLang() {
  const value = String((globalThis.SCRAPER_SETTINGS || {}).language || "it").toLowerCase();
  return LANG_CODES.includes(value) ? value : "it";
}
function itemTitles(item) {
  const title = String((item == null ? void 0 : item.title) || "").trim();
  const subtitle = String((item == null ? void 0 : item.subtitle) || "").trim();
  return uniq([title, subtitle, title && subtitle ? `${title} - ${subtitle}` : ""]);
}
function itemYear(item) {
  var _a;
  const match = String(((_a = item == null ? void 0 : item.availability) == null ? void 0 : _a.start) || "").match(/^(\d{4})/);
  return match ? toInt(match[1]) : 0;
}
function itemInfo(item) {
  return { titles: itemTitles(item), year: itemYear(item) };
}
function isCollection(item) {
  var _a;
  const id = String(playerIdOf(item) || "");
  return Boolean((_a = item == null ? void 0 : item.kind) == null ? void 0 : _a.isCollection) || /^RC-/i.test(id);
}
function playerIdOf(item) {
  var _a;
  if (!item) return "";
  if ((_a = item.player) == null ? void 0 : _a.id) return String(item.player.id);
  const fromUrl = String(item.url || "").match(/\/videos\/([^/]+)\//);
  if (fromUrl) return fromUrl[1];
  return String(item.id || "").replace(/_[a-z]{2}$/i, "");
}
function episodeFromText(item) {
  const text = `${(item == null ? void 0 : item.subtitle) || ""} ${(item == null ? void 0 : item.title) || ""}`;
  const match = text.match(/\((\d+)\s*\/\s*\d+\)/);
  return match ? toInt(match[1]) : 0;
}
function episodeNumberOf(item, index = 0) {
  var _a, _b;
  return toInt((_a = item == null ? void 0 : item.episodeInfo) == null ? void 0 : _a.episode, 0) || episodeFromText(item) || toInt((_b = item == null ? void 0 : item.episodeInfo) == null ? void 0 : _b.absoluteEpisode, 0) || index + 1;
}
async function searchArte(query, lang) {
  var _a, _b;
  const url = `${API2}/emac/v4/${lang}/web/pages/SEARCH/?page=1&query=${encodeURIComponent(query)}`;
  const data = await getJson(url, { timeout: 15e3 });
  const items = [];
  for (const zone of Array.isArray(data == null ? void 0 : data.zones) ? data.zones : []) {
    for (const item of ((_a = zone == null ? void 0 : zone.content) == null ? void 0 : _a.data) || []) {
      if (!item || ((_b = item.kind) == null ? void 0 : _b.code) === "EXTERNAL") continue;
      if (!playerIdOf(item)) continue;
      items.push(item);
    }
  }
  return items;
}
async function findItem(media, mediaType, lang) {
  const queries = uniq([
    ...Array.isArray(media.titles) ? media.titles : [],
    media.title,
    media.originalTitle
  ]).slice(0, 5);
  const seen = /* @__PURE__ */ new Map();
  for (const query of queries) {
    try {
      const items = await searchArte(query, lang);
      for (const item of items) {
        const key = playerIdOf(item) || item.url;
        if (key && !seen.has(key)) seen.set(key, item);
      }
    } catch (err) {
      console.warn(`[Arte] search "${query}" failed: ${err.message}`);
    }
  }
  const all = [...seen.values()];
  if (!all.length) return null;
  if (mediaType === "tv") {
    const collections = all.filter(isCollection);
    const bestCollection = pickBestMatch(media, collections, itemInfo);
    if (bestCollection) return bestCollection.item;
  }
  const best = pickBestMatch(media, all, itemInfo);
  return best ? best.item : null;
}
async function fetchCollection(collectionId, lang) {
  var _a, _b, _c;
  const country = COUNTRIES[lang] || "IT";
  const items = [];
  let page = 1;
  let pages = 1;
  do {
    const url = `${API2}/emac/v4/${lang}/web/zones/${COLLECTION_ZONE}/content?abv=A&authorizedCountry=${country}&collectionId=${encodeURIComponent(collectionId)}&page=${page}&pageId=collection&type=collection&zoneIndexInPage=1`;
    const data = await getJson(url, { timeout: 15e3 });
    for (const item of Array.isArray(data == null ? void 0 : data.data) ? data.data : []) {
      if (item && item.type !== "trailer") items.push(item);
    }
    const total = toInt((_c = (_a = data == null ? void 0 : data.pagination) == null ? void 0 : _a.pages) != null ? _c : (_b = data == null ? void 0 : data.pagination) == null ? void 0 : _b.totalPages, 1);
    pages = Math.min(Math.max(total, 1), 20);
    page++;
  } while (page <= pages);
  return items;
}
async function pickEpisode(media, item, lang) {
  var _a;
  const season = media.season || 1;
  const episode = media.episode || 1;
  if (!isCollection(item)) {
    const epNo = episodeFromText(item) || toInt((_a = item == null ? void 0 : item.episodeInfo) == null ? void 0 : _a.episode, 0);
    if (epNo && epNo !== episode || season !== 1) return null;
    return item;
  }
  const collectionId = playerIdOf(item);
  let episodes;
  try {
    episodes = await fetchCollection(collectionId, lang);
  } catch (err) {
    console.warn(`[Arte] collection ${collectionId} failed: ${err.message}`);
    return null;
  }
  if (!episodes.length) return null;
  const hasSeasons = episodes.some((ep) => {
    var _a2;
    return toInt((_a2 = ep == null ? void 0 : ep.episodeInfo) == null ? void 0 : _a2.season, 0) > 0;
  });
  let pool = episodes;
  if (hasSeasons) {
    const bySeason = episodes.filter((ep) => {
      var _a2;
      return toInt((_a2 = ep == null ? void 0 : ep.episodeInfo) == null ? void 0 : _a2.season, 0) === season;
    });
    if (bySeason.length) pool = bySeason;
  }
  let found = pool.find((ep, index) => episodeNumberOf(ep, index) === episode);
  if (!found && season > 1) {
    const absolute = toInt(media.absoluteEpisode, episode);
    found = episodes.find((ep) => {
      var _a2;
      return toInt((_a2 = ep == null ? void 0 : ep.episodeInfo) == null ? void 0 : _a2.absoluteEpisode, 0) === absolute;
    });
  }
  return found || null;
}
function versionScore(version, lang) {
  let score = 0;
  if ((version == null ? void 0 : version.audioLanguage) === lang) score += 4;
  if ((version == null ? void 0 : version.subtitleLanguage) === lang) score += 2;
  if (String((version == null ? void 0 : version.code) || "").toUpperCase().includes(`[${lang.toUpperCase()}]`)) score += 1;
  return score;
}
async function streamsForId(playerId, lang) {
  var _a, _b;
  const url = `${API2}/player/v2/config/${lang}/${encodeURIComponent(playerId)}`;
  let attrs;
  try {
    const data = await getJson(url, { timeout: 15e3 });
    attrs = (_a = data == null ? void 0 : data.data) == null ? void 0 : _a.attributes;
  } catch (err) {
    console.warn(`[Arte] player config ${playerId} failed: ${err.message}`);
    return [];
  }
  if (!attrs) return [];
  const streams = Array.isArray(attrs.streams) ? attrs.streams : [];
  if (!streams.length) {
    console.warn(`[Arte] no streams for ${playerId}${((_b = attrs.error) == null ? void 0 : _b.code) ? ` (${attrs.error.code})` : ""}`);
    return [];
  }
  const name = streamLabel("Arte", LANG_NAMES[lang] || lang);
  const ranked = streams.map((stream, index) => {
    var _a2, _b2;
    const versions = Array.isArray(stream.versions) ? stream.versions : [];
    let matchScore = 0;
    let bestVersion = versions[0] || {};
    versions.forEach((version, vi) => {
      const score = versionScore(version, lang) + (vi === 0 ? 0.5 : 0);
      if (score > matchScore) {
        matchScore = score;
        bestVersion = version;
      }
    });
    const quality = ((_a2 = stream.mainQuality) == null ? void 0 : _a2.label) || ((_b2 = stream.mainQuality) == null ? void 0 : _b2.code) || "";
    const title = [bestVersion.label, quality].filter(Boolean).join(" \xB7 ") || quality;
    const isHls = /\.m3u8(\?|$)/i.test(String(stream.url || "")) || /HLS/i.test(String(stream.protocol || ""));
    const result = makeStream({
      url: stream.url,
      name,
      title,
      quality,
      type: isHls ? "hls" : void 0,
      headers: { Referer: "https://www.arte.tv/", Origin: "https://www.arte.tv" }
    });
    return { result, matchScore, index };
  }).filter((entry) => entry.result);
  ranked.sort((a, b) => b.matchScore - a.matchScore || a.index - b.index);
  return ranked.map((entry) => entry.result);
}
async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const lang = currentLang();
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const type = /tv|series|show/i.test(String(mediaType || media.type || "")) ? "tv" : "movie";
    const item = await findItem(media, type, lang);
    if (!item) {
      console.warn(`[Arte] no match for "${media.title}" (${media.year})`);
      return results;
    }
    const target = type === "tv" ? await pickEpisode(media, item, lang) : item;
    if (!target) {
      console.warn(`[Arte] episode S${media.season}E${media.episode} not found for "${media.title}"`);
      return results;
    }
    const playerId = playerIdOf(target);
    if (!playerId) {
      console.warn("[Arte] matched item has no player id");
      return results;
    }
    results.push(...await streamsForId(playerId, lang));
  } catch (err) {
    console.warn(`[Arte] ${(err == null ? void 0 : err.message) || err}`);
  }
  return cleanStreams(results);
}
