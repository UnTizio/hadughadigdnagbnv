import { getText } from '../http.js';
import { extractVixCloud } from './vixcloud.js';
import { extractVixSrc } from './vixsrc.js';
import { extractMixDrop } from './mixdrop.js';
import { extractStreamable } from './streamable.js';
import { extractVidxGo } from './vidxgo.js';
import { parseJwPlayerConfig, parseJwPlayerPlatform } from './jwplayer.js';
import { parseVidstack } from './vidstack.js';
import { bestMediaUrl, embedResult, mediaUrlsFromText, unwrapHtml } from './media.js';

export { extractJwPlayer, extractJwPlayerPlaylist } from './jwplayer.js';
export { extractVidstack } from './vidstack.js';
export { extractMixDrop } from './mixdrop.js';
export { extractStreamable } from './streamable.js';
export { extractVidxGo } from './vidxgo.js';
export { extractVixCloud } from './vixcloud.js';
export { extractVixSrc } from './vixsrc.js';

/** Resolve any supported embed page to one direct HLS/MP4 stream. */
export async function extractEmbed(url, options = {}) {
  const target = String(url || '');
  if (!/^https?:\/\//i.test(target)) return null;
  try {
    if (/vixsrc\.to\/(?:tv|movie)\//i.test(target)) {
      const resolved = await extractVixSrc(target, options);
      return { url: resolved.url, type: 'hls', headers: resolved.headers, extractor: 'vixsrc' };
    }
    if (/vixcloud\./i.test(target)) {
      const resolved = await extractVixCloud(target, options);
      return { url: resolved.url, type: 'hls', headers: resolved.headers, extractor: 'vixcloud' };
    }
    if (/mixdrop|m1xdrop/i.test(target)) return await extractMixDrop(target, options);
    if (/streamable\.com/i.test(target)) return await extractStreamable(target, options);
    if (/vidxgo\./i.test(target)) return await extractVidxGo(target, options);

    const html = await getText(target, {
      headers: { ...(options.headers || {}), Accept: 'text/html,application/xhtml+xml,*/*' },
      timeout: options.timeout || 15000,
    });
    const platform = await parseJwPlayerPlatform(html, target, options);
    if (platform) return platform;
    const jw = parseJwPlayerConfig(html, target);
    if (jw) return embedResult(jw.url, target, options, 'jwplayer');
    const vidstack = parseVidstack(html, target);
    if (vidstack) return embedResult(vidstack.url, target, options, 'vidstack');
    const media = bestMediaUrl(mediaUrlsFromText(unwrapHtml(html), target));
    return media ? embedResult(media, target, options, 'embed') : null;
  } catch (err) {
    console.warn('[embed] extraction failed:', target, err?.message || err);
    return null;
  }
}
