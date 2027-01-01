import { getText } from '../http.js';
import { decodeJsEscapes } from '../util.js';
import { embedResult, mediaUrlsFromText } from './media.js';

const ORIGIN = 'https://v.vidxgo.co';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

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

export function parseVidxGo(html, pageUrl) {
  const text = String(html || '');
  const jsonUrl = text.match(/"url"\s*:\s*"([^"]+)"/);
  if (jsonUrl) {
    const url = decodeJsEscapes(jsonUrl[1]);
    if (/^https?:\/\//i.test(url)) return url;
  }
  const scripts = text.match(/<script[\s\S]*?>[\s\S]*?\(function\(\)\s*\{[\s\S]*?\}\s*\)\s*\(\s*\)\s*;[\s\S]*?<\/script>/gi) || [];
  if (scripts.length >= 5) {
    const target = scripts[4];
    const key = (target.match(/var\s+k\s*=\s*['"]([^'"]+)['"]/) || [])[1];
    const data = (target.match(/atob\(\s*['"]([^'"]+)['"]\s*\)/) || [])[1];
    if (key && data) {
      const decrypted = xorBase64(data, key);
      const currentSrc = decrypted.match(/currentSrc\s*=\s*['"]([^'"]+)['"]/);
      if (currentSrc) {
        const url = decodeJsEscapes(currentSrc[1]);
        if (/^https?:\/\//i.test(url)) return url;
      }
    }
  }
  const direct = mediaUrlsFromText(decodeJsEscapes(text), pageUrl || ORIGIN);
  return direct[0] || '';
}

export async function extractVidxGo(url, options = {}) {
  const target = String(url || '');
  if (!/vidxgo\./i.test(target)) return null;
  try {
    const isTv = /\/t\//i.test(target) || /v\.vidxgo\.co\/[^/?#]+\/\d+\/\d+(?:[/?#]|$)/i.test(target);
    // Token refresh is not scheduled here (no timers on TV); the returned URL carries
    // its short-lived token.
    const html = await getText(target, {
      headers: {
        'User-Agent': options.userAgent || UA,
        Referer: options.referer || `${ORIGIN}/`,
        ...(isTv ? {} : { 'sec-fetch-dest': 'iframe' }),
        ...(options.headers || {}),
      },
      timeout: options.timeout || 15000,
    });
    const source = parseVidxGo(html, target);
    if (!source) return null;
    return embedResult(source, target, { ...options, referer: `${ORIGIN}/` }, 'vidxgo', {
      Origin: ORIGIN,
      Referer: `${ORIGIN}/`,
      'sec-fetch-dest': 'empty',
      'sec-fetch-site': 'cross-site',
    });
  } catch (err) {
    console.warn('[vidxgo] extraction failed:', target, err?.message || err);
    return null;
  }
}
