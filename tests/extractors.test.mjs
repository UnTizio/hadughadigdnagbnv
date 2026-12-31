import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJwPlayerConfig, parseJwPlayerPlatform, extractJwPlayerPlaylist } from '../src/core/extractors/jwplayer.js';
import { parseVidstack } from '../src/core/extractors/vidstack.js';
import { parseMixDrop } from '../src/core/extractors/mixdrop.js';
import { parseStreamable, extractStreamable } from '../src/core/extractors/streamable.js';
import { extractEmbed } from '../src/core/extractors/index.js';

function xorBase64(text, key) {
  let out = '';
  for (let i = 0; i < text.length; i++) out += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  return Buffer.from(out, 'binary').toString('base64');
}

async function withFetch(handler, fn) {
  const previous = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = previous;
  }
}

test('JWPlayer config and playlist-platform extraction', async () => {
  const config = parseJwPlayerConfig(`jwplayer("p").setup({sources:[{file:"https://cdn.test/master.m3u8",type:"hls"}]});`, 'https://embed.test/e/1');
  assert.equal(config.url, 'https://cdn.test/master.m3u8');
  assert.equal(config.type, 'hls');

  globalThis.atob = globalThis.atob || ((value) => Buffer.from(value, 'base64').toString('binary'));
  const token = 'abc123';
  const encoded = xorBase64('https://cdn.test/hls/master.m3u8', token);
  await withFetch(async (url) => {
    assert.match(String(url), /play\.saturncdn\.net\/embed\/6084\/playlist\?token=abc123&expires=999/);
    return new Response(JSON.stringify({ d: encoded }), { status: 200, headers: { 'content-type': 'application/json' } });
  }, async () => {
    const playlist = await extractJwPlayerPlaylist('https://play.saturncdn.net/embed/6084?token=abc123&expires=999');
    assert.equal(playlist.url, 'https://cdn.test/hls/master.m3u8');
    assert.equal(playlist.extractor, 'jwplayer');

    const platform = await parseJwPlayerPlatform('window.__E={i:6084,k:"abc123",e:999};window.__JW={};', 'https://play.saturncdn.net/embed/6084');
    assert.equal(platform.url, 'https://cdn.test/hls/master.m3u8');
  });
});

test('Vidstack markup extraction prefers the HLS source', () => {
  const html = `<media-player src="https://cdn.test/master.m3u8"><media-provider><source src="https://cdn.test/master.m3u8" type="application/x-mpegURL"></media-provider></media-player>`;
  const parsed = parseVidstack(html, 'https://embed.test/v/1');
  assert.equal(parsed.url, 'https://cdn.test/master.m3u8');
  assert.equal(parsed.type, 'hls');
  assert.equal(parsed.extractor, 'vidstack');
});

test('MixDrop wurl and direct media parsing', () => {
  const parsed = parseMixDrop('MDCore.wurl="https://cdn.test/mixdrop.mp4";', 'https://mixdrop.top/e/abc');
  assert.equal(parsed.url, 'https://cdn.test/mixdrop.mp4');
  assert.equal(parsed.type, 'mp4');
  assert.equal(parsed.extractor, 'mixdrop');
});

test('Streamable page and API fallback extraction', async () => {
  const fromPage = parseStreamable('{"video_url":"https://cdn.test/streamable.mp4"}', 'https://streamable.com/e/abc');
  assert.equal(fromPage.url, 'https://cdn.test/streamable.mp4');

  await withFetch(async (url) => {
    if (String(url).includes('/e/abc')) return new Response('<html>no media</html>', { status: 200 });
    return new Response(JSON.stringify({ files: { mp4: { url: '//cdn.test/api-stream.mp4' } } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }, async () => {
    const resolved = await extractStreamable('https://streamable.com/e/abc');
    assert.equal(resolved.url, 'https://cdn.test/api-stream.mp4');
    assert.equal(resolved.extractor, 'streamable');
  });
});

test('dispatcher resolves a generic JWPlayer page', async () => {
  await withFetch(async () => new Response(
    '<html><script>jwplayer("p").setup({file:"https://cdn.test/page/master.m3u8"});</script></html>',
    { status: 200 }
  ), async () => {
    const resolved = await extractEmbed('https://embed.test/page');
    assert.equal(resolved.url, 'https://cdn.test/page/master.m3u8');
    assert.equal(resolved.extractor, 'jwplayer');
  });
});
