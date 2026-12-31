import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseVixEmbed } from '../src/core/extractors/vixcloud.js';
import { parseUpCaptcha } from '../src/providers/onlineserietv.js';
import { pickBestMatch, parseEpisodeNumber } from '../src/core/match.js';
import { makeStream, cleanStreams } from '../src/core/stream.js';
import { unpackJs, decodeJsEscapes } from '../src/core/util.js';
import { request } from '../src/core/http.js';

test('parseVixEmbed reads masterPlaylist and canPlayFHD', () => {
  const script = `window.streams = [{"name":"Server1"}]; window.masterPlaylist = { params: { 'token': 'abc123', 'expires': '1803862509', 'asn': '', }, url: 'https://vixcloud.cc/playlist/231534', } window.canPlayFHD = true`;
  assert.deepEqual(parseVixEmbed(script), {
    url: 'https://vixcloud.cc/playlist/231534',
    token: 'abc123',
    expires: '1803862509',
    canPlayFHD: true,
  });
  assert.equal(parseVixEmbed('no playlist here'), null);
});

test('parseUpCaptcha extracts field, target and cells', () => {
  const img = (idx) => `<div class="upcaptcha-cell" data-idx="${idx}"><img src="data:image/jpeg;base64,AAAA${idx}"></div>`;
  const html = `<form><input name="upcapt_ab12"><div><strong> Clicca &amp; scegli </strong>${img(3)}${img(7)}</div></form>`;
  const cap = parseUpCaptcha(html);
  assert.equal(cap.field, 'upcapt_ab12');
  assert.equal(cap.target, 'Clicca & scegli');
  assert.deepEqual(cap.cells.map((c) => c.idx), [3, 7]);
});

test('pickBestMatch prefers exact title and rejects unrelated shows', () => {
  const media = { title: 'One Piece', originalTitle: 'One Piece', year: 1999, titles: ['One Piece'] };
  const items = [
    { title: 'One Punch Man', year: 2015 },
    { title: 'One Piece', year: 1999 },
  ];
  const best = pickBestMatch(media, items, (i) => ({ titles: [i.title], year: i.year }));
  assert.equal(best.item.title, 'One Piece');
  assert.equal(pickBestMatch(media, [{ title: 'Peppa Pig', year: 2004 }], (i) => ({ titles: [i.title], year: i.year })), null);
  assert.equal(parseEpisodeNumber('Episodio 12 - Inizio'), 12);
});

test('unpackJs decodes a p,a,c,k,e,d payload', () => {
  const packed = `eval(function(p,a,c,k,e,d){e=function(c){return c};if(!''.replace(/^/,String)){while(c--)d[c]=k[c]||c;k=[function(e){return d[e]}];e=function(){return'\\\\w+'};c=1};while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+e(c)+'\\\\b','g'),k[c]);return p}('0="1";',2,2,'file|https://a/b.m3u8'.split('|'),0,{}))`;
  assert.match(unpackJs(packed), /file="https:\/\/a\/b\.m3u8"/);
  assert.equal(decodeJsEscapes('https:\\/\\/x.test\\/a'), 'https://x.test/a');
});

test('makeStream and cleanStreams normalize and dedupe', () => {
  const a = makeStream({ url: 'https://cdn.test/master.m3u8', name: 'Test', title: '1080p', quality: '1080p' });
  const b = makeStream({ url: 'https://cdn.test/master.m3u8', name: 'Test', title: '1080p', quality: '1080p' });
  assert.equal(a.type, 'hls');
  assert.equal(a.quality, '1080p');
  assert.ok(a.headers['User-Agent']);
  assert.equal(cleanStreams([a, b]).length, 1);
  assert.equal(makeStream({ url: 'ftp://bad' }), null);
});

test('request works without timer globals and reads get-only headers', async () => {
  const previous = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    fetch: globalThis.fetch,
  };
  try {
    globalThis.setTimeout = undefined;
    globalThis.clearTimeout = undefined;
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: {
        get: (name) => ({
          'content-type': 'application/json',
          location: '/next',
          'set-cookie': 'a=1; Path=/',
        })[String(name).toLowerCase()] || null,
      },
      text: async () => '{"ok":true}',
    });
    const res = await request('https://example.test/data', { timeout: 50 });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { ok: true });
    assert.deepEqual(res.headers, {
      location: '/next',
      'set-cookie': 'a=1; Path=/',
      'content-type': 'application/json',
    });
  } finally {
    globalThis.setTimeout = previous.setTimeout;
    globalThis.clearTimeout = previous.clearTimeout;
    globalThis.fetch = previous.fetch;
  }
});

test('manifest lists every source provider with a built bundle', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  const ids = manifest.scrapers.map((s) => s.id).sort();
  assert.deepEqual(ids, [
    'altadefinizione', 'animesaturn', 'animeunion', 'animeunity', 'animeworld', 'arte',
    'cb01', 'guardaplay', 'guardaserie', 'onlineserietv', 'streamingcommunity',
  ]);
  for (const entry of manifest.scrapers) {
    assert.match(entry.filename, /^providers\/[a-z0-9]+\.js$/);
    assert.ok(!/github/i.test(JSON.stringify(entry)));
  }
});
