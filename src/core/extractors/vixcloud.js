import { getText, CookieJar } from '../http.js';

const VIX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:131.0) Gecko/20100101 Firefox/131.0';

function balancedBlock(text, start) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return '';
}

/** Read window.masterPlaylist / canPlayFHD from a VixCloud or VixSrc embed page. */
export function parseVixEmbed(script) {
  const marker = script.search(/window\.masterPlaylist\s*=/);
  if (marker < 0) return null;
  const brace = script.indexOf('{', marker);
  if (brace < 0) return null;
  const block = balancedBlock(script, brace);
  if (!block) return null;
  const url = (block.match(/\burl\s*:\s*['"]([^'"]+)['"]/) || [])[1] || '';
  const token = (block.match(/\btoken['"]?\s*:\s*['"]([^'"]+)['"]/) || [])[1] || '';
  const expires = (block.match(/\bexpires['"]?\s*:\s*['"]?(\d+)['"]?/) || [])[1] || '';
  if (!url || !token || !expires) return null;
  const canPlayFHD = /window\.canPlayFHD\s*=\s*true/.test(script);
  return { url, token, expires, canPlayFHD };
}

export async function extractVixCloud(url, options = {}) {
  const referer = options.referer || '';
  const jar = options.jar || new CookieJar();
  const headers = {
    Accept: '*/*',
    'Cache-Control': 'no-cache',
    'User-Agent': VIX_UA,
    ...(options.headers || {}),
  };
  const target = String(url).replace(/&amp;/g, '&');
  const res = await getText(target, { headers, referer, jar, timeout: options.timeout || 20000 });
  const scripts = res.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) || [];
  let script = '';
  for (const block of scripts) {
    const body = block.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '');
    if (body.includes('masterPlaylist')) {
      script = body;
      break;
    }
  }
  if (!script) throw new Error('VixCloud: masterPlaylist script not found');

  const master = parseVixEmbed(script);
  if (!master) throw new Error('VixCloud: masterPlaylist params not found');

  let playlistUrl = `${master.url}?token=${master.token}&expires=${master.expires}`;
  if (master.canPlayFHD) playlistUrl += '&h=1';

  const outHeaders = { ...headers };
  if (referer) outHeaders.Referer = referer;
  return { url: playlistUrl, headers: outHeaders };
}

export default extractVixCloud;
