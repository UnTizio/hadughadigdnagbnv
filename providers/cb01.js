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

// src/providers/cb01.js
var cb01_exports = {};
__export(cb01_exports, {
  getStreams: () => getStreams
});
module.exports = __toCommonJS(cb01_exports);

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
function uniq(values) {
  return [...new Set(values.filter((value) => value !== void 0 && value !== null && value !== ""))];
}
function toInt(value, fallback = 0) {
  const n = parseInt(String(value != null ? value : ""), 10);
  return Number.isFinite(n) ? n : fallback;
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

// src/providers/cb01.js
var SITE_CANDIDATES = ["https://cb01official.uno", "https://cb01uno.today"];
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
function headers(extra = {}) {
  return { "User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9,en;q=0.8", ...extra };
}
var rootPromise = null;
async function openRoot() {
  if (!rootPromise) {
    rootPromise = (async () => {
      for (const root of SITE_CANDIDATES) {
        try {
          const res = await get(root + "/", { headers: headers() });
          const html = res.text || "";
          if (res.ok && !/Sito Illegale/i.test(html) && /sequex|cb01/i.test(html)) return root;
        } catch (err) {
          console.warn("[CB01] site unavailable:", root, err.message);
        }
      }
      return "";
    })();
  }
  return rootPromise;
}
function fixTitle(title, isMovie) {
  const raw = cleanText(title);
  if (isMovie) return raw.replace(/(\[HD\]\s*)*\(\d{4}\)\s*$/i, "").trim();
  return raw.replace(/[-–]\s*Stagione\s*\d+/i, "").replace(/[-–]\s*ITA\b/i, "").replace(/[-–]\s*\d+\s*[x×]\s*\d*(?:\/\d*)*/i, "").replace(/[-–]\s*COMPLETA\b/i, "").trim();
}
function parsePosts(html) {
  const $ = parseHtml(html);
  const posts = [];
  $(".sequex-one-columns .post").each((_, el) => {
    const poster = $(el).find("img").first().attr("src") || "";
    const script = $(el).find("script").first().html() || "";
    const raw = script.slice(script.indexOf("=") + 1, script.indexOf(";")).trim();
    if (!raw.startsWith("{")) return;
    try {
      const post2 = JSON.parse(raw);
      if (post2 && post2.title && post2.permalink) posts.push({ ...post2, poster });
    } catch (_2) {
    }
  });
  return posts;
}
async function findTitle(root, media) {
  const queries = uniq([...media.titles || [], media.title, media.originalTitle]).slice(0, 4);
  const seen = /* @__PURE__ */ new Map();
  const isTv = media.type === "tv";
  for (const query of queries) {
    const base = isTv ? `${root}/serietv/` : `${root}/`;
    try {
      const html = await getText(withQuery(base, { s: query.trim() }), { headers: headers({ Referer: root + "/" }) });
      for (const post2 of parsePosts(html)) {
        const key = post2.permalink;
        if (seen.has(key)) continue;
        const year = isTv ? 0 : toInt((String(post2.title).match(/\((\d{4})\)/) || [])[1], 0);
        seen.set(key, {
          title: fixTitle(post2.title, !isTv),
          rawTitle: post2.title,
          url: absoluteUrl(root + "/", post2.permalink),
          year
        });
      }
    } catch (err) {
      console.warn("[CB01] search failed:", err.message);
    }
  }
  const best = pickBestMatch(media, [...seen.values()], (item) => ({ titles: [item.title, item.rawTitle], year: item.year }));
  return (best == null ? void 0 : best.item) || null;
}
function parseMovieLinks(html) {
  const $ = parseHtml(html);
  const links = [];
  $("table.cbtable a").each((_, el) => {
    const text = cleanText($(el).text());
    const href = $(el).attr("href") || "";
    if (/Maxstream|Mixdrop/i.test(text) && href) links.push(href);
  });
  if (links.length) return uniq(links).slice(-2);
  return uniq($("table.cbtable a").map((_, el) => $(el).attr("href") || "").get().filter(Boolean)).slice(-4);
}
function parseEpisodes(html) {
  const $ = parseHtml(html);
  const episodes = [];
  $(".sp-wrap").each((seasonIndex, dropdown) => {
    const seasonName = cleanText($(dropdown).find("div.sp-head").first().text());
    const seasonNumber = toInt((seasonName.match(/\d+/) || [])[0], seasonIndex + 1);
    $(dropdown).find("div.sp-body strong p").each((index, p) => {
      const epName = cleanText($(p).text()).split(/[–—]/)[0].trim();
      const afterDash = cleanText($(p).text()).split(/[-–—]/).slice(1).join("-");
      const episode = toInt((afterDash.match(/\d+/) || [])[0], 0) || toInt((epName.match(/\d+/) || [])[0], 0) || index + 1;
      const links = $(p).find("a").map((_, a) => $(a).attr("href") || "").get().filter(Boolean);
      if (links.length) episodes.push({ season: seasonNumber, episode, name: epName, links });
    });
  });
  return episodes;
}
async function unshortenUprot(url) {
  var _a;
  let current = url;
  const visited = /* @__PURE__ */ new Set();
  while (/uprot\.(?:net|org|com)/i.test(current) && !visited.has(current)) {
    visited.add(current);
    let res;
    try {
      res = await get(current, { headers: headers(), followRedirects: false, timeout: 1e4 });
    } catch (err) {
      console.warn("[CB01] uprot hop failed:", err.message);
      break;
    }
    const location = ((_a = res.headers) == null ? void 0 : _a.location) || "";
    if (!location) break;
    current = absoluteUrl(current, location);
  }
  return current;
}
async function bypassStayOnline(link) {
  var _a;
  const pageHtml = await getText(link, { headers: headers() });
  let linkId = link.split("/").filter(Boolean).pop() || "";
  const idMatch = pageHtml.match(/var\s+linkId\s*=\s*["']([^"']+)["']/);
  if (idMatch) linkId = idMatch[1];
  const host = new URL(link).host;
  const res = await postForm("https://stayonline.pro/ajax/linkView.php", { id: linkId, ref: "" }, {
    headers: headers({
      Origin: "https://stayonline.pro",
      Referer: link,
      Host: host,
      "X-Requested-With": "XMLHttpRequest",
      Accept: "application/json, text/javascript, */*; q=0.01",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
    })
  });
  let data;
  try {
    data = JSON.parse(res.text);
  } catch (_) {
    return "";
  }
  if ((data == null ? void 0 : data.status) !== "success" || !((_a = data == null ? void 0 : data.data) == null ? void 0 : _a.value)) return "";
  let realUrl = String(data.data.value);
  if (realUrl.includes("m1xdrop.net/f/")) {
    const videoId = realUrl.split("/").filter(Boolean).pop();
    realUrl = `https://mixdrop.top/e/${videoId}`;
  }
  return realUrl;
}
async function resolveEpisodeLink(link, episode) {
  if (/uprot/i.test(link)) {
    const finalUrl = await unshortenUprot(link);
    if (/stayonline/i.test(finalUrl)) return bypassStayOnline(finalUrl);
    if (/uprot/i.test(finalUrl)) {
      try {
        const html = await getText(finalUrl, { headers: headers() });
        const $ = parseHtml(html);
        const rows = $("tr");
        if (rows.length >= episode) {
          const href = rows.eq(episode - 1).find("td").eq(1).find("a").attr("href") || "";
          if (href) return href;
        }
      } catch (_) {
      }
    }
    return finalUrl;
  }
  if (/stayonline/i.test(link)) return bypassStayOnline(link);
  return link;
}
async function extractMaxStream(url) {
  const html = await getText(url, { headers: headers({ Referer: "https://maxstream.video/" }) });
  const unpacked = decodeJsEscapes(unpackJs(html));
  const text = `${html}
${unpacked}`;
  const src = (text.match(/src\s*:\s*["']([^"']+)["']/) || [])[1] || "";
  const m3u8 = src && /\.m3u8/i.test(src) ? src : (text.match(/https?:\/\/[^"'\s<>\\]+?\.m3u8[^"'\s<>\\]*/i) || [])[0] || "";
  return m3u8;
}
async function extractMixDrop(url) {
  const html = await getText(url, { headers: headers({ Referer: "https://mixdrop.top/" }) });
  const unpacked = decodeJsEscapes(unpackJs(html));
  const text = `${html}
${unpacked}`;
  const patterns = [
    /MDCore\.wurl\s*=\s*["']([^"']+)["']/i,
    /\bwurl\s*:\s*["']([^"']+)["']/i,
    /\bfile\s*:\s*["']([^"']+\.(?:mp4|m3u8)[^"']*)["']/i
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match && /^https?:\/\//i.test(match[1])) return match[1];
  }
  const direct = text.match(/https?:\/\/[^"'\s<>\\]+?\.(?:mp4|m3u8)[^"'\s<>\\]*/i);
  return direct ? direct[0] : "";
}
async function resolveFinalLink(url, episode) {
  if (!/^https?:\/\//i.test(url)) return [];
  const streams = [];
  try {
    if (/maxstream/i.test(url)) {
      const m3u8 = await extractMaxStream(url);
      if (m3u8) {
        streams.push(makeStream({
          url: m3u8,
          name: streamLabel("CB01", "ITA"),
          title: "MaxStream",
          quality: "Auto",
          type: "hls",
          headers: headers({ Referer: "https://maxstream.video/" })
        }));
      }
    } else if (/mixdrop|m1xdrop/i.test(url)) {
      const videoUrl = await extractMixDrop(url);
      if (videoUrl) {
        streams.push(makeStream({
          url: videoUrl,
          name: streamLabel("CB01", "ITA"),
          title: "MixDrop",
          quality: "Auto",
          type: /\.m3u8/i.test(videoUrl) ? "hls" : "mp4",
          headers: headers({ Referer: "https://mixdrop.top/" })
        }));
      }
    }
  } catch (err) {
    console.warn("[CB01] extractor failed:", url, err.message);
  }
  return streams.filter(Boolean);
}
async function getStreams(tmdbId, mediaType, season, episode) {
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const root = await openRoot();
    if (!root) {
      console.warn("[CB01] no reachable site domain");
      return results;
    }
    const match = await findTitle(root, media);
    if (!match) {
      console.warn(`[CB01] no match for "${media.title}"`);
      return results;
    }
    const html = await getText(match.url, { headers: headers({ Referer: root + "/" }) });
    let links = [];
    if (media.type === "tv") {
      const episodes = parseEpisodes(html);
      const wantedSeason = media.season || 1;
      const wantedEpisode = media.episode || 1;
      const target = episodes.find((ep) => ep.season === wantedSeason && ep.episode === wantedEpisode);
      if (!target) {
        console.warn(`[CB01] S${wantedSeason}E${wantedEpisode} not found for "${media.title}"`);
        return results;
      }
      links = target.links;
      const uprot = links.find((l) => /uprot/i.test(l));
      if (uprot && links.length === 1) {
        const resolved = await resolveEpisodeLink(uprot, wantedEpisode);
        links = resolved ? [resolved] : links;
      } else {
        const resolved = [];
        for (const link of links) {
          try {
            const out = await resolveEpisodeLink(link, wantedEpisode);
            if (out) resolved.push(out);
          } catch (err) {
            console.warn("[CB01] link resolve failed:", err.message);
          }
        }
        links = resolved;
      }
    } else {
      const raw = parseMovieLinks(html);
      const resolved = [];
      for (const link of raw) {
        try {
          const out = await resolveEpisodeLink(link, 1);
          if (out) resolved.push(out);
        } catch (err) {
          console.warn("[CB01] link resolve failed:", err.message);
        }
      }
      links = resolved;
    }
    const filtered = links.filter((l) => /uprot|stayonline|maxstream|mixdrop|m1xdrop/i.test(l));
    const chosen = filtered.length > 2 ? filtered.slice(0, 2) : filtered;
    for (const link of chosen) {
      results.push(...await resolveFinalLink(link, media.episode || 1));
    }
  } catch (err) {
    console.warn("[CB01]", (err == null ? void 0 : err.message) || err);
  }
  return cleanStreams(results);
}
