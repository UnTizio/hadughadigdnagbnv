import * as cheerio from 'cheerio';

export function parseHtml(html) {
  return cheerio.load(String(html || ''));
}

export function loadHtml(html) {
  return parseHtml(html);
}

export function cleanText(value) {
  return String(value || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
}

export function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

export function attrAll($, selector, attr, root) {
  const out = [];
  const scope = root ? $(root).find(selector) : $(selector);
  scope.each((_, el) => {
    const value = $(el).attr(attr);
    if (value) out.push(value);
  });
  return out;
}

export function jsonFromScript(html, marker) {
  const scripts = String(html || '').match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of scripts) {
    const body = block.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '');
    if (!marker || body.includes(marker)) {
      const start = body.indexOf('{');
      const end = body.lastIndexOf('}');
      if (start >= 0 && end > start) {
        try {
          return JSON.parse(body.slice(start, end + 1));
        } catch (_) {
          // try the next matching script
        }
      }
    }
  }
  return null;
}
