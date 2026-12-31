export async function mapLimit(items, limit, fn) {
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
        results[index] = undefined;
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export function uniq(values) {
  return [...new Set(values.filter((value) => value !== undefined && value !== null && value !== ''))];
}

export function toInt(value, fallback = 0) {
  const n = parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
}

export function stripTags(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function firstMatch(text, regex, group = 1) {
  const m = String(text || '').match(regex);
  return m ? m[group] : '';
}

export function decodeBase64(value) {
  const cleaned = String(value || '').replace(/\s+/g, '');
  const binary = atob(cleaned);
  try {
    return decodeURIComponent(Array.prototype.map.call(binary, (ch) => `%${ch.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''));
  } catch (_) {
    return binary;
  }
}

export function decodeJsEscapes(value) {
  return String(value || '')
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'");
}

/**
 * Classic Dean Edwards p,a,c,k,e,d packer unpacker.
 * Returns the unpacked source, or the input unchanged when it is not packed.
 */
export function unpackJs(source) {
  const input = String(source || '');
  const match = input.match(/eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/);
  if (!match) return input;
  const payload = match[1];
  const radix = Number(match[2]);
  const count = Number(match[3]);
  const words = match[4].split('|');
  if (!Number.isFinite(radix) || !Number.isFinite(count) || radix < 2 || radix > 62) return input;
  return payload.replace(/\b[a-zA-Z0-9]+\b/g, (token) => {
    const index = parseInt(token, 36);
    return Number.isFinite(index) && index < words.length && words[index] ? words[index] : token;
  });
}
