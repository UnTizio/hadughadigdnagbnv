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

// src/providers/animeunion.js
var animeunion_exports = {};
__export(animeunion_exports, {
  getStreams: () => getStreams
});
module.exports = __toCommonJS(animeunion_exports);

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

// src/providers/animeunion.js
var SITE = "https://animeunion.tv";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36";
function headers(extra = {}) {
  return { "User-Agent": UA, "Accept-Language": "it-IT,it;q=0.9,en;q=0.8", Referer: SITE + "/", ...extra };
}
function parseCards(html) {
  const $ = parseHtml(html);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  $('a[href^="/anime/"]').each((_, el) => {
    const href = $(el).attr("href") || "";
    if (href.startsWith("/anime/genere/")) return;
    const img = $(el).find("img").first();
    if (!img.length) return;
    const slug = href.replace(/^\/anime\//, "").split("?")[0].split("/")[0];
    if (!slug || seen.has(slug)) return;
    const title = cleanText(img.attr("alt")) || cleanText($(el).find("h3").first().text());
    if (!title) return;
    seen.add(slug);
    out.push({ title, url: `${SITE}/anime/${slug}` });
  });
  return out;
}
async function findAnime(media) {
  const queries = uniq([...media.titles || [], media.title, media.originalTitle]).slice(0, 4);
  const seen = /* @__PURE__ */ new Map();
  for (const query of queries) {
    for (const param of ["q", "search", "query"]) {
      try {
        const html = await getText(withQuery(SITE + "/anime", { [param]: query.trim() }), { headers: headers() });
        const cards = parseCards(html);
        for (const card of cards) if (!seen.has(card.url)) seen.set(card.url, card);
        if (cards.length) break;
      } catch (err) {
        console.warn("[AnimeUnion] search failed:", err.message);
      }
    }
  }
  const best = pickBestMatch(media, [...seen.values()], (item) => ({ titles: [item.title], year: 0 }));
  return (best == null ? void 0 : best.item) || null;
}
function parseEpisodes(html, slug) {
  const $ = parseHtml(html);
  const episodes = [];
  const seen = /* @__PURE__ */ new Set();
  $(`a[href^="/anime/${slug}/"]`).each((_, el) => {
    if ($(el).hasClass("group") || $(el).find("img").length) return;
    const href = ($(el).attr("href") || "").split("?")[0];
    if (seen.has(href)) return;
    const numText = cleanText($(el).find("span.text-primary").first().text());
    const number = toInt(numText, 0) || toInt((href.match(/\/(\d+)\/?$/) || [])[1], 0);
    if (!number) return;
    seen.add(href);
    const name = cleanText($(el).find("div.flex-1 span").first().text()).replace(/\s*\d+\s*$/, "").trim();
    episodes.push({ number, url: absoluteUrl(SITE + "/", href), name: name || "Episodio" });
  });
  return episodes.sort((a, b) => a.number - b.number);
}
function str(segment, key) {
  const match = segment.match(new RegExp(`\\b${key}:"((?:[^"\\\\]|\\\\.)*)"`));
  return match ? decodeJsEscapes(match[1]) : "";
}
function parseStreams(html) {
  const start = html.indexOf("streamLinks:[");
  if (start < 0) return [];
  const rest = html.slice(start + "streamLinks:[".length);
  const end = rest.indexOf("]");
  const body = end >= 0 ? rest.slice(0, end) : rest;
  const out = [];
  for (const obj of body.split("},{")) {
    if (obj.includes("isActive:false")) continue;
    const url = str(obj, "url").replace(/\\u002F/gi, "/").replace(/\\\//g, "/");
    if (!/^https?:\/\//i.test(url)) continue;
    out.push({
      url,
      quality: str(obj, "quality"),
      language: str(obj, "language"),
      server: str(obj, "server")
    });
  }
  return out;
}
function qualityLabel(q) {
  return String(q || "").replace(/^Q_/, "").replace(/_PLUS/g, "+").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}
function langLabel(language) {
  if (language === "SUB_ITA") return "Sub ITA";
  if (language === "DUB_ITA") return "Dub ITA";
  return String(language || "").replace(/_/g, " ").trim();
}
async function resolveEpisode(episodeUrl) {
  const html = await getText(episodeUrl, { headers: headers() });
  let streams = parseStreams(html);
  if (!streams.length) {
    const $ = parseHtml(html);
    const src = $("video[src]").first().attr("src") || "";
    if (/^https?:\/\//i.test(src)) streams = [{ url: src, quality: "", language: "", server: "" }];
  }
  return streams.map((s) => {
    const quality = qualityLabel(s.quality);
    const type = /\.m3u8(\?|$)/i.test(s.url) ? "hls" : "mp4";
    return makeStream({
      url: s.url,
      name: streamLabel("AnimeUnion", langLabel(s.language)),
      title: [quality, s.server].filter(Boolean).join(" \xB7 ") || "AnimeUnion",
      quality: quality || "Auto",
      type,
      headers: headers({ Referer: SITE + "/", Accept: "*/*" })
    });
  }).filter(Boolean);
}
async function getStreams(tmdbId, mediaType, season, episode) {
  var _a;
  const results = [];
  try {
    const media = await resolveMedia(tmdbId, mediaType, season, episode);
    const anime = await findAnime(media);
    if (!anime) {
      console.warn(`[AnimeUnion] no match for "${media.title}"`);
      return results;
    }
    const slug = anime.url.split("/anime/")[1];
    const pageHtml = await getText(anime.url, { headers: headers() });
    const episodes = parseEpisodes(pageHtml, slug);
    const wanted = media.type === "movie" ? (_a = episodes[0]) == null ? void 0 : _a.number : media.absoluteEpisode || media.episode;
    const target = episodes.find((ep) => ep.number === wanted);
    if (!target) {
      console.warn(`[AnimeUnion] episode ${wanted} not found for "${media.title}" (${episodes.length} episodes)`);
      return results;
    }
    results.push(...await resolveEpisode(target.url));
  } catch (err) {
    console.warn("[AnimeUnion]", (err == null ? void 0 : err.message) || err);
  }
  return cleanStreams(results);
}
