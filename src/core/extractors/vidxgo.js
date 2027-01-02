import { get, post } from '../http.js';
import { decodeJsEscapes } from '../util.js';
import { embedResult, mediaUrlsFromText } from './media.js';

const ORIGIN = 'https://v.vidxgo.co';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8';

function atobRaw(value) {
  try {
    return atob(String(value || '').replace(/\s+/g, ''));
  } catch (_) {
    return '';
  }
}

function xorBase64(encoded, key) {
  const raw = atobRaw(encoded);
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    out += String.fromCharCode((raw.charCodeAt(i) & 0xff) ^ (key.charCodeAt(i % key.length) & 0xff));
  }
  return out;
}

function randomUuid() {
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += '-';
    else if (i === 14) out += '4';
    else if (i === 19) out += hex[8 + Math.floor(Math.random() * 4)];
    else out += hex[Math.floor(Math.random() * 16)];
  }
  return out;
}

function pageHeaders(referer) {
  return {
    'user-agent': UA,
    accept: HTML_ACCEPT,
    'accept-language': 'it-IT,it;q=0.9,en;q=0.8',
    'accept-encoding': 'identity',
    'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'upgrade-insecure-requests': '1',
    'sec-fetch-dest': 'iframe',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-site': 'cross-site',
    referer,
  };
}

function contentPath(url) {
  try {
    let path = String(new URL(url).pathname || '').replace(/^\/+|\/+$/g, '');
    if (/^v\//i.test(path)) path = path.slice(2);
    return /^[A-Za-z0-9_-]+(?:\/\d+\/\d+)?$/.test(path) ? path : '';
  } catch (_) {
    return '';
  }
}

function parseVidxGoPage(html, pageUrl) {
  const text = String(html || '');
  let currentSrc = '';
  let pagePs = '';
  const readScript = (script) => {
    if (!pagePs) {
      const ps = script.match(/\bPAGE_PS\s*[:=]\s*['"]([^'"]+)['"]/);
      if (ps) pagePs = decodeJsEscapes(ps[1]);
    }
    if (!currentSrc) {
      const src = script.match(/\bcurrentSrc\s*[:=]\s*['"]([^'"]+)['"]/);
      if (src) {
        const url = decodeJsEscapes(src[1]);
        if (/^https?:\/\//i.test(url)) currentSrc = url;
      }
    }
  };

  for (const script of text.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || []) {
    const key = (script.match(/(?:var|let|const)\s+k\s*=\s*['"]([^'"]+)['"]/) || [])[1];
    const data = (script.match(/atob\(\s*['"]([^'"]+)['"]\s*\)/) || [])[1];
    if (!key || !data) continue;
    readScript(xorBase64(data, key));
    if (pagePs && currentSrc) break;
  }
  if (!pagePs || !currentSrc) readScript(text);
  if (!currentSrc && !pagePs) {
    const jsonUrl = text.match(/"url"\s*:\s*"([^"]+)"/);
    if (jsonUrl) {
      const url = decodeJsEscapes(jsonUrl[1]);
      if (/^https?:\/\//i.test(url)) return { url, pagePs: '' };
    }
    const direct = mediaUrlsFromText(decodeJsEscapes(text), pageUrl || ORIGIN);
    currentSrc = direct[0] || '';
  }
  return { url: currentSrc, pagePs };
}

export function parseVidxGo(html, pageUrl) {
  return parseVidxGoPage(html, pageUrl).url;
}

// shortcut: VidxGo CDN tokens last ~180s and Nuvio cannot refresh a path token;
// upgrade when a long-lived endpoint or refresh hook exists.
export async function extractVidxGo(url, options = {}) {
  const target = String(url || '');
  if (!/vidxgo\./i.test(target)) return null;
  const timeout = options.timeout || 15000;
  try {
    const referer = options.referer || `${ORIGIN}/`;
    const res = await get(target, {
      headers: { ...pageHeaders(referer), ...(options.headers || {}) },
      timeout,
    });
    if (!res.ok) throw new Error(`VidxGo page HTTP ${res.status}`);
    const page = parseVidxGoPage(res.text, target);
    let source = page.url;
    const path = contentPath(target);

    if (page.pagePs && path) {
      const pageReferer = `${ORIGIN}/${path}`;
      const cs = randomUuid();
      const apiHeaders = {
        'user-agent': options.userAgent || UA,
        'accept-language': 'it-IT,it;q=0.9,en;q=0.8',
        origin: ORIGIN,
        referer: pageReferer,
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
        'x-cs': cs,
      };
      const bt = await post(`${ORIGIN}/bt/${path}`, '', {
        headers: {
          ...apiHeaders,
          accept: '*/*',
          'x-pt': page.pagePs,
        },
        timeout,
      });
      if (!bt.ok) throw new Error(`VidxGo /bt HTTP ${bt.status}`);
      const token = bt.data && typeof bt.data.b === 'string' ? bt.data.b : '';
      if (!token) throw new Error('VidxGo /bt response missing token');

      const t = await get(`${ORIGIN}/t/${path}`, {
        headers: {
          ...apiHeaders,
          accept: 'application/json, text/plain, */*',
          'x-bt': token,
          'x-opq': '1',
          'x-pr': '',
        },
        timeout,
      });
      if (!t.ok) throw new Error(`VidxGo /t HTTP ${t.status}`);
      const finalUrl = t.data && typeof t.data.url === 'string' ? t.data.url : '';
      if (/^https?:\/\//i.test(finalUrl)) source = finalUrl;
    }

    if (!source) return null;
    return embedResult(source, target, { ...options, referer: `${ORIGIN}/` }, 'vidxgo', {
      Origin: ORIGIN,
      Referer: `${ORIGIN}/`,
      'User-Agent': options.userAgent || UA,
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'cross-site',
    });
  } catch (err) {
    console.warn('[vidxgo] extraction failed:', target, err?.message || err);
    return null;
  }
}
