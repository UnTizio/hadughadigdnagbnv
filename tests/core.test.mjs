import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseVixEmbed } from '../src/core/extractors/vixcloud.js';
import { parseUpCaptcha } from '../src/providers/onlineserietv.js';
import {
  buildSearchQueries,
  pickBestMatch,
  parseEpisodeNumber,
  rankMatches,
  titleScore,
  pickEpisodeFor,
} from '../src/core/match.js';
import {
  makeStream,
  cleanStreams,
  finalizeStreams,
  formatStreamName,
  parseMasterPlaylistQuality,
} from '../src/core/stream.js';
import { unpackJs, decodeJsEscapes } from '../src/core/util.js';
import { request } from '../src/core/http.js';
import { resolveMedia, clearTmdbCache } from '../src/core/tmdb.js';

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

test('title queries split punctuation and match localized titles', () => {
  for (const title of ["Vivy ~Fluorite Eye's Song~", "Vivy -Fluorite Eye's Song-", "Vivy: Fluorite Eye's Song"]) {
    const queries = buildSearchQueries({ title, originalTitle: title, titles: [] });
    assert.ok(queries.includes('Vivy'), `missing Vivy query for ${title}`);
    assert.ok(queries.includes("Fluorite Eye's Song"), `missing subtitle query for ${title}`);
  }
  assert.ok(titleScore("Vivy -Fluorite Eye's Song-", 'Vivy: Fluorite Eye’s Song') > 0.95);
});

test('rankMatches prefers the requested season over another entry', () => {
  const media = { type: 'tv', title: 'Attack on Titan', titles: ['Attack on Titan'], year: 2017, season: 2, episode: 3 };
  const ranked = rankMatches(media, [
    { title: 'Attack on Titan', year: 2013 },
    { title: 'Attack on Titan Season 2', year: 2017 },
  ], (item) => ({ titles: [item.title], year: item.year }));
  assert.equal(ranked[0].item.title, 'Attack on Titan Season 2');
  assert.equal(ranked[0].candidateSeason, 2);
});

test('pickEpisodeFor handles unified and season-local numbering', () => {
  const media = { type: 'tv', season: 2, episode: 3, absoluteEpisode: 15 };
  assert.equal(pickEpisodeFor([{ number: 15 }], media).number, 15);
  assert.equal(pickEpisodeFor([{ number: 3 }], media, { candidateSeason: 2 }).number, 3);
  assert.equal(pickEpisodeFor([{ number: 3 }], media, { candidateSeason: 1 }), null);
  assert.equal(pickEpisodeFor([{ number: 1 }, { number: 2 }], { type: 'movie' }).number, 1);
});

test('quality and stream labels use DUB flag, SUB text and resolution', async () => {
  const master = '#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1280x720\n720.m3u8\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080\n1080.m3u8';
  assert.equal(parseMasterPlaylistQuality(master), '1080p');
  assert.equal(parseMasterPlaylistQuality('#EXTM3U\n#EXTINF:4,\nseg.ts'), '');
  assert.equal(formatStreamName('AnimeSaturn', 'DUB', '1080p'), 'AnimeSaturn - DUB 🇮🇹 - 1080p');
  assert.equal(formatStreamName('AnimeSaturn', 'SUB', '1080p'), 'AnimeSaturn - SUB - 1080p');

  const streams = [
    makeStream({
      url: 'https://cdn.test/a.mp4',
      title: 'Server',
      quality: '1080p',
      provider: 'AnimeSaturn',
      audio: 'DUB',
      episodeTitle: 'Episodio 1',
    }),
    makeStream({
      url: 'https://cdn.test/b.mp4',
      title: 'Server',
      quality: '1080p',
      provider: 'AnimeSaturn',
      audio: 'SUB',
      episodeTitle: 'Episodio 1',
    }),
  ];
  const out = await finalizeStreams(streams);
  assert.equal(out[0].name, 'AnimeSaturn - DUB 🇮🇹 - 1080p');
  assert.equal(out[0].title, 'Episodio 1 · Server');
  assert.equal(out[1].name, 'AnimeSaturn - SUB - 1080p');
  assert.equal(out[0]._meta, undefined);
});

test('finalizeStreams orders 1080p before Auto before 720p', async () => {
  const streams = [
    makeStream({ url: 'https://cdn.test/720.mp4', quality: '720p', provider: 'Test', audio: 'SUB' }),
    makeStream({ url: 'https://cdn.test/auto.mp4', quality: 'Auto', provider: 'Test', audio: 'SUB' }),
    makeStream({ url: 'https://cdn.test/1080.mp4', quality: '1080p', provider: 'Test', audio: 'SUB' }),
    makeStream({ url: 'https://cdn.test/2160.mp4', quality: '2160p', provider: 'Test', audio: 'SUB' }),
  ];
  const out = await finalizeStreams(streams);
  assert.deepEqual(out.map((stream) => stream.quality), ['2160p', '1080p', 'Auto', '720p']);
});

test('resolveMedia survives missing series coordinates and non-TMDB anime ids', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.TMDB_API_KEY = 'test-key';
  clearTmdbCache();
  try {
    globalThis.fetch = async (url) => {
      const target = String(url);
      if (target.startsWith('https://api.themoviedb.org/3/tv/777')) {
        return new Response(JSON.stringify({
          id: 777,
          name: 'Test Series',
          original_name: 'Test Series',
          first_air_date: '2020-01-01',
          seasons: [{ season_number: 1, episode_count: 12 }, { season_number: 2, episode_count: 10 }],
          external_ids: {},
          alternative_titles: { results: [] },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (target.startsWith('https://kitsu.io/api/edge/anime/43933')) {
        return new Response(JSON.stringify({
          data: {
            id: '43933',
            attributes: {
              canonicalTitle: "Vivy -Fluorite Eye's Song-",
              titles: { en: "Vivy: Fluorite Eye's Song", en_jp: "Vivy: Fluorite Eye's Song", ja_jp: 'Vivy' },
              abbreviatedTitles: ['Vivy'],
              startDate: '2021-04-03',
            },
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (target === 'https://graphql.anilist.co') {
        return new Response(JSON.stringify({
          data: { Media: { title: { romaji: 'Cowboy Bebop', english: 'Cowboy Bebop', native: 'Cowboy Bebop' }, startDate: { year: 1998 } } },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error('unexpected URL ' + target);
    };

    const missing = await resolveMedia('777', 'series', null, null);
    assert.equal(missing.season, 1);
    assert.equal(missing.episode, 1);
    assert.equal(missing.absoluteEpisode, 1);

    const absolute = await resolveMedia('777', 'series', null, 14);
    assert.equal(absolute.season, 1);
    assert.equal(absolute.episode, 14);
    assert.equal(absolute.absoluteEpisode, 14);

    const seasonTwo = await resolveMedia('777', 'tv', 2, 3);
    assert.equal(seasonTwo.absoluteEpisode, 15);

    const kitsu = await resolveMedia('kitsu:43933', 'series', null, 5);
    assert.equal(kitsu.type, 'tv');
    assert.equal(kitsu.title, "Vivy -Fluorite Eye's Song-");
    assert.equal(kitsu.year, 2021);
    assert.equal(kitsu.episode, 5);
    assert.equal(kitsu.absoluteEpisode, 5);
    assert.ok(kitsu.titles.includes('Vivy'));

    const anilist = await resolveMedia('anilist:1', 'tv', null, 3);
    assert.equal(anilist.title, 'Cowboy Bebop');
    assert.equal(anilist.year, 1998);
    assert.equal(anilist.episode, 3);
    assert.equal(anilist.absoluteEpisode, 3);
  } finally {
    globalThis.fetch = previousFetch;
    clearTmdbCache();
  }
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
    'altadefinizione', 'animemars', 'animesaturn', 'animeunion', 'animeunity', 'animeworld', 'arte',
    'cb01', 'guardaplay', 'guardaserie', 'ilgeniodellostreaming', 'onlineserietv', 'streamingcommunity', 'videasy', 'vixsrc',
  ]);
  for (const entry of manifest.scrapers) {
    assert.match(entry.filename, /^providers\/[a-z0-9]+\.js$/);
    assert.ok(!/github/i.test(JSON.stringify(entry)));
  }
});
