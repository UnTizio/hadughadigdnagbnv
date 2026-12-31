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

// src/providers/streamingcommunity.js
var streamingcommunity_exports = {};
__export(streamingcommunity_exports, {
  getStreams: () => getStreams
});
module.exports = __toCommonJS(streamingcommunity_exports);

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

// src/core/html.js
var cheerio = __toESM(require("cheerio"));
function parseHtml(html) {
  return cheerio.load(String(html || ""));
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
  const headers = {
    Accept: "*/*",
    "Cache-Control": "no-cache",
    "User-Agent": VIX_UA,
    ...options.headers || {}
  };
  const target = String(url).replace(/&amp;/g, "&");
  const res = await getText(target, { headers, referer, jar, timeout: options.timeout || 2e4 });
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
  const outHeaders = { ...headers };
  if (referer) outHeaders.Referer = referer;
  return { url: playlistUrl, headers: outHeaders };
}

// src/providers/streamingcommunity.js
var DEFAULT_SITES = [
  "https://sc.streaming-community.dance/",
  "https://streamingcommunityz.llc/",
  "https://streamingcommunityz.tours/",
  "https://streamingunity.fun/",
  "https://streamingunity.so/"
];
var LANG = "it";
var UA = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
function siteCandidates() {
  const custom = (globalThis.SCRAPER_SETTINGS || {}).siteUrl;
  return uniq([custom, ...DEFAULT_SITES]).map((s) => String(s).endsWith("/") ? String(s) : String(s) + "/");
}
function pageJsonFromHtml(html) {
  const $ = parseHtml(html);
  const raw = $("#app").attr("data-page") || $("[data-page]").first().attr("data-page");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    try {
      return JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    } catch (__) {
      return null;
    }
  }
}
function parseInertia(payload) {
  const text = String(payload || "").trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      return JSON.parse(text);
    } catch (_) {
    }
  }
  return pageJsonFromHtml(text);
}
function siteHeaders(session, extra = {}) {
  return {
    "User-Agent": UA,
    Accept: "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
    "X-Inertia": "true",
    "X-Inertia-Version": session.version || "",
    ...extra
  };
}
async function openSite() {
  for (const root of siteCandidates()) {
    const jar = new CookieJar();
    const main = root + LANG;
    try {
      const archive = await get(main + "/archive", { jar, timeout: 12e3, headers: { "User-Agent": UA } });
      const page = archive.ok ? parseInertia(archive.text) : null;
      if (!page || !page.version) continue;
      const csrf = await get(root + "sanctum/csrf-cookie", {
        jar,
        timeout: 1e4,
        headers: { "User-Agent": UA, Referer: main + "/", "X-Requested-With": "XMLHttpRequest" }
      });
      if (!csrf.ok && !jar.cookies.size) continue;
      const xsrf = jar.cookies.get("XSRF-TOKEN") ? decodeURIComponent(jar.cookies.get("XSRF-TOKEN")) : "";
      return { root, main, jar, version: page.version, xsrf };
    } catch (err) {
      console.warn("[StreamingCommunity] site unavailable:", root, err.message);
    }
  }
  return null;
}
async function searchSite(session, query) {
  var _a;
  const url = withQuery(session.main + "/search", { q: query });
  const res = await get(url, { jar: session.jar, timeout: 15e3, headers: { "User-Agent": UA, Referer: session.main + "/" } });
  if (!res.ok) throw new Error("search HTTP " + res.status);
  const data = parseInertia(res.text);
  return Array.isArray((_a = data == null ? void 0 : data.props) == null ? void 0 : _a.titles) ? data.props.titles : [];
}
async function findTitle(session, media) {
  const queries = uniq([...media.titles || [], media.title, media.originalTitle]).slice(0, 4);
  const seen = /* @__PURE__ */ new Map();
  for (const query of queries) {
    try {
      for (const title of await searchSite(session, query)) {
        if ((title.type === "movie" || title.type === "tv") && title.id && title.slug && !seen.has(title.id)) seen.set(title.id, title);
      }
    } catch (err) {
      console.warn("[StreamingCommunity] search failed:", err.message);
    }
  }
  const best = pickBestMatch(media, [...seen.values()], (title) => ({ titles: [title.name], year: 0 }));
  if (!best) return null;
  if (best.item.type === "tv" && media.type !== "tv") return null;
  if (best.item.type === "movie" && media.type !== "movie") return null;
  return best.item;
}
async function titlePage(session, title, seasonNumber) {
  const path = seasonNumber ? `/titles/${title.id}-${title.slug}/season-${seasonNumber}` : `/titles/${title.id}-${title.slug}`;
  const res = await get(session.main + path, {
    jar: session.jar,
    timeout: 15e3,
    headers: siteHeaders(session, { Accept: "text/html, application/xhtml+xml", "X-Inertia": "true" })
  });
  if (!res.ok) throw new Error("title HTTP " + res.status);
  const data = parseInertia(res.text);
  if (!(data == null ? void 0 : data.props)) throw new Error("title page has no Inertia props");
  return data.props;
}
function iframeUrl(session, title, episode) {
  if (title.type === "tv") return `${session.main}/iframe/${title.id}?episode_id=${episode.id}&canPlayFHD=1`;
  return `${session.main}/iframe/${title.id}&canPlayFHD=1`;
}
async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const session = await openSite();
    if (!session) {
      console.warn("[StreamingCommunity] no reachable site domain");
      return results;
    }
    const title = await findTitle(session, media);
    if (!title) {
      console.warn(`[StreamingCommunity] no match for "${media.title}"`);
      return results;
    }
    let target = null;
    if (title.type === "tv") {
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const props = await titlePage(session, title, wantedSeason);
      let loaded = props.loadedSeason;
      if (!loaded || toInt(loaded.number, -1) !== wantedSeason) {
        const bySeason = await titlePage(session, title, wantedSeason);
        loaded = bySeason.loadedSeason;
      }
      target = ((loaded == null ? void 0 : loaded.episodes) || []).find((ep) => toInt(ep.number, -1) === wantedEpisode);
      if (!target) {
        console.warn(`[StreamingCommunity] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
    }
    const iframe = await getText(iframeUrl(session, title, target), { jar: session.jar, timeout: 15e3, headers: { "User-Agent": UA, Referer: session.main + "/" } });
    const $ = parseHtml(iframe);
    const embed = $("iframe").first().attr("src");
    if (!embed) {
      console.warn("[StreamingCommunity] iframe src not found");
      return results;
    }
    const resolved = await extractVixCloud(embed, { referer: session.root, jar: session.jar, timeout: 2e4 });
    const stream = makeStream({
      url: resolved.url,
      name: streamLabel("StreamingCommunity", "ITA"),
      title: "VixCloud",
      quality: "Auto",
      type: "hls",
      headers: { ...resolved.headers, Referer: session.root }
    });
    if (stream) results.push(stream);
  } catch (err) {
    console.warn("[StreamingCommunity]", (err == null ? void 0 : err.message) || err);
  }
  return cleanStreams(results);
}
