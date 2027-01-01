// HTTP helpers that work with Nuvio's fetch bridge and Node's global fetch.
export const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

export class HttpError extends Error {
  constructor(message, status = 0, url = '') {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

export class CookieJar {
  constructor() {
    this.cookies = new Map();
  }

  setFromHeader(header) {
    if (!header) return;
    const text = Array.isArray(header) ? header.join(', ') : String(header);
    const re = /(?:^|,\s*)([A-Za-z0-9_\-]+)=([^;,\s]*)/g;
    let m;
    while ((m = re.exec(text))) this.cookies.set(m[1], m[2]);
  }

  set(name, value) {
    this.cookies.set(name, value);
  }

  header() {
    const out = [];
    for (const [name, value] of this.cookies) out.push(`${name}=${value}`);
    return out.join('; ');
  }
}

function headerValue(headers, name) {
  if (!headers) return '';
  if (typeof headers.get === 'function') {
    try {
      const value = headers.get(name);
      return value == null ? '' : String(value);
    } catch (_) {
      return '';
    }
  }
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return String(headers[key] ?? '');
  }
  return '';
}

function copyHeaders(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === 'function' && !Array.isArray(headers)) {
    headers.forEach((value, key) => {
      out[String(key).toLowerCase()] = String(value);
    });
    return out;
  }
  if (typeof headers.get === 'function') {
    for (const name of ['location', 'set-cookie', 'content-type', 'content-disposition']) {
      const value = headerValue(headers, name);
      if (value) out[name] = value;
    }
    return out;
  }
  for (const key of Object.keys(headers)) out[String(key).toLowerCase()] = String(headers[key]);
  return out;
}

function setHeader(headers, name, value) {
  if (value === undefined || value === null) return;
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

function secFetchSite(referer, target) {
  if (!referer) return 'none';
  try {
    return new URL(referer).origin === new URL(target).origin ? 'same-origin' : 'cross-site';
  } catch (_) {
    return 'none';
  }
}

function withTimeout(promise, ms, url) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') return promise;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(`Timeout after ${ms}ms: ${url}`, 0, url)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function parseBody(text) {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[' && trimmed !== 'null')) return null;
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    return null;
  }
}

/**
 * Fetch a URL and return a plain result: { ok, status, url, headers, text, data }.
 * Redirects are followed manually so cookie-setting hops can be captured.
 */
export async function request(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    referer,
    timeout = 20000,
    jar,
    redirect,
    followRedirects,
    maxRedirects = 5,
    throwOnError = false,
    html = false,
  } = options;

  let currentUrl = String(url);
  let currentMethod = String(method).toUpperCase();
  let currentBody = body;
  let currentHeaders = { ...headers };
  if (referer) setHeader(currentHeaders, 'Referer', referer);
  const shouldFollow = followRedirects !== undefined ? followRedirects : redirect !== 'manual';
  const nativeFollow = shouldFollow && !jar && options.manualRedirects !== true;

  for (let hop = 0; ; hop++) {
    const requestHeaders = { ...currentHeaders };
    if (!hasHeader(requestHeaders, 'user-agent')) setHeader(requestHeaders, 'User-Agent', DEFAULT_UA);
    if (!hasHeader(requestHeaders, 'accept-language')) setHeader(requestHeaders, 'Accept-Language', 'it-IT,it;q=0.9,en;q=0.7');
    if (html) {
      if (!hasHeader(requestHeaders, 'accept')) {
        setHeader(requestHeaders, 'Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8');
      }
      if (!hasHeader(requestHeaders, 'upgrade-insecure-requests')) setHeader(requestHeaders, 'Upgrade-Insecure-Requests', '1');
      if (!hasHeader(requestHeaders, 'sec-fetch-dest')) setHeader(requestHeaders, 'Sec-Fetch-Dest', 'document');
      if (!hasHeader(requestHeaders, 'sec-fetch-mode')) setHeader(requestHeaders, 'Sec-Fetch-Mode', 'navigate');
      if (!hasHeader(requestHeaders, 'sec-fetch-site')) {
        setHeader(requestHeaders, 'Sec-Fetch-Site', secFetchSite(headerValue(requestHeaders, 'referer'), currentUrl));
      }
    } else if (!hasHeader(requestHeaders, 'accept')) {
      setHeader(requestHeaders, 'Accept', '*/*');
    }
    if (jar) {
      const cookie = jar.header();
      if (cookie) setHeader(requestHeaders, 'Cookie', cookie);
    }

    let res;
    try {
      res = await withTimeout(
        fetch(currentUrl, {
          method: currentMethod,
          headers: requestHeaders,
          body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
          redirect: nativeFollow ? 'follow' : 'manual',
        }),
        timeout,
        currentUrl
      );
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(`Network request failed: ${err && err.message ? err.message : err}`, 0, currentUrl);
    }

    if (jar) {
      const cookies = typeof res.headers?.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : headerValue(res.headers, 'set-cookie');
      jar.setFromHeader(cookies);
    }

    const location = headerValue(res.headers, 'location');
    if (shouldFollow && [301, 302, 303, 307, 308].includes(res.status) && location) {
      if (hop >= maxRedirects) throw new HttpError(`Too many redirects: ${url}`, res.status, currentUrl);
      currentUrl = new URL(location, res.url || currentUrl).href;
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET';
        currentBody = undefined;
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
      data: parseBody(text),
    };
    if (throwOnError && !result.ok) {
      throw new HttpError(`HTTP ${res.status} for ${currentUrl}`, res.status, currentUrl);
    }
    return result;
  }
}

export async function get(url, options = {}) {
  return request(url, { ...options, method: options.method || 'GET' });
}

export async function getText(url, options = {}) {
  const res = await get(url, options);
  if (!res.ok) throw new HttpError(`HTTP ${res.status} for ${url}`, res.status, url);
  return res.text;
}

export async function getJson(url, options = {}) {
  const res = await get(url, { ...options, headers: { Accept: 'application/json', ...(options.headers || {}) } });
  if (!res.ok) throw new HttpError(`HTTP ${res.status} for ${url}`, res.status, url);
  if (res.data === null) throw new HttpError(`Invalid JSON from ${url}`, res.status, res.url);
  return res.data;
}

export function encodeForm(data) {
  return Object.entries(data || {})
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
}

export async function post(url, body, options = {}) {
  const headers = { ...(options.headers || {}) };
  const isObject = body && typeof body === 'object';
  const payload = isObject && !options.isForm ? JSON.stringify(body) : (options.isForm ? encodeForm(body) : body);
  if (isObject && !hasHeader(headers, 'content-type')) {
    setHeader(headers, 'Content-Type', options.isForm ? 'application/x-www-form-urlencoded' : 'application/json');
  }
  return request(url, { ...options, method: 'POST', headers, body: payload });
}

export async function postForm(url, data, options = {}) {
  return post(url, data, { ...options, isForm: true });
}

export function withQuery(url, params) {
  const query = encodeForm(params);
  if (!query) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

export function absoluteUrl(base, href) {
  try {
    return new URL(String(href), base).href;
  } catch (_) {
    return '';
  }
}

export { setHeader as setRequestHeader };
