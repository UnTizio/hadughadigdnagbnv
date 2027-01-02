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

test('finalizeStreams skips the quality lookup when probeQuality is false', async () => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080\n1080.m3u8', { status: 200 });
    };
    const stream = makeStream({ url: 'https://cdn.test/playlist/1', quality: 'Auto', provider: 'VixSrc', audio: 'DUB' });
    const out = await finalizeStreams([stream], { probeQuality: false });
    assert.equal(calls, 0);
    assert.equal(out[0].quality, 'Auto');

    const probed = await finalizeStreams([makeStream({ url: 'https://cdn.test/playlist/2', quality: 'Auto' })]);
    assert.equal(calls, 1);
    assert.equal(probed[0].quality, '1080p');
  } finally {
    globalThis.fetch = previousFetch;
  }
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

test('request gives HTML page fetches browser navigation headers', async () => {
  const previousFetch = globalThis.fetch;
  const sent = [];
  try {
    globalThis.fetch = async (_url, init) => {
      sent.push(init.headers);
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => '<html></html>',
      };
    };
    await request('https://cb01.test/?s=matrix', { html: true, referer: 'https://cb01.test/' });
    assert.equal(sent[0].Accept, 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8');
    assert.equal(sent[0]['Upgrade-Insecure-Requests'], '1');
    assert.equal(sent[0]['Sec-Fetch-Dest'], 'document');
    assert.equal(sent[0]['Sec-Fetch-Mode'], 'navigate');
    assert.equal(sent[0]['Sec-Fetch-Site'], 'same-origin');

    await request('https://cb01.test/page', { html: true, referer: 'https://other.test/' });
    assert.equal(sent[1]['Sec-Fetch-Site'], 'cross-site');
    await request('https://cb01.test/page', { html: true });
    assert.equal(sent[2]['Sec-Fetch-Site'], 'none');

    await request('https://api.test/data');
    assert.equal(sent[3].Accept, '*/*');
    assert.equal(sent[3]['Sec-Fetch-Dest'], undefined);
  } finally {
    globalThis.fetch = previousFetch;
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
    assert.equal(entry.limited, undefined, `${entry.id} still has a limited flag`);
    assert.doesNotMatch(entry.description || '', /cloudflare|agcom/i, `${entry.id} still advertises blocking`);
  }
});

test('titleScore rejects tiny word fragments inside longer titles', () => {
  assert.ok(titleScore('The Twin', 'Gonna be the Twin-Tail!!') < 0.64);
  assert.equal(pickBestMatch(
    { type: 'tv', title: 'The Twin', titles: ['The Twin'], year: 2027 },
    [{ title: 'Gonna be the Twin-Tail!!', year: 2014 }],
    (item) => ({ titles: [item.title], year: item.year })
  ), null);
  assert.ok(titleScore('The Twin', 'The Twin 2027') > 0.64);
  assert.ok(titleScore("Vivy -Fluorite Eye's Song-", "Vivy: Fluorite Eye's Song") > 0.95);
});

test('resolveMedia marks only animation with Japanese origin as anime', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.TMDB_API_KEY = 'test-key';
  clearTmdbCache();
  const respond = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const base = {
    name: 'Show',
    original_name: 'Show',
    first_air_date: '2020-01-01',
    seasons: [],
    external_ids: {},
    alternative_titles: { results: [] },
    translations: { translations: [] },
  };
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes('/tv/101')) return respond({ ...base, genres: [{ id: 16 }], original_language: 'ja', origin_country: ['JP'] });
    if (target.includes('/tv/102')) return respond({ ...base, genres: [{ id: 16 }], original_language: 'en', origin_country: ['US'] });
    if (target.includes('/tv/103')) return respond({ ...base, genres: [{ id: 18 }], original_language: 'ja', origin_country: ['JP'] });
    throw new Error('unexpected URL ' + target);
  };
  try {
    assert.equal((await resolveMedia('101', 'tv', 1, 1)).isAnime, true);
    assert.equal((await resolveMedia('102', 'tv', 1, 1)).isAnime, false);
    assert.equal((await resolveMedia('103', 'tv', 1, 1)).isAnime, false);
  } finally {
    globalThis.fetch = previousFetch;
    clearTmdbCache();
  }
});

test('anime providers skip non-anime titles before searching', async () => {
  const { withMockTmdb } = await import('../scripts/harness.mjs');
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('offline');
  };
  try {
    for (const id of ['animesaturn', 'animemars', 'animeunity', 'animeworld', 'animeunion']) {
      const mod = await import(`../src/providers/${id}.js`);
      calls = 0;
      clearTmdbCache();
      const skipped = await withMockTmdb(
        { title: 'The Twin', year: 2027, seasons: 1, seasonEpisodes: 1 },
        () => mod.getStreams(1, 'tv', 1, 1)
      );
      assert.deepEqual(skipped, [], `${id} should skip non-anime`);
      assert.equal(calls, 0, `${id} should not search for non-anime`);

      calls = 0;
      clearTmdbCache();
      await withMockTmdb(
        { title: 'Test Anime', year: 2020, genres: [16], originalLanguage: 'ja', seasons: 1, seasonEpisodes: 1 },
        () => mod.getStreams(1, 'tv', 1, 1)
      );
      assert.ok(calls > 0, `${id} should search for anime`);
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('CB01 parsers read current movie and series markup', async () => {
  const { parseMovieLinks, parseEpisodes, parsePosts } = await import('../src/providers/cb01.js');
  const movieHtml = `<h2><u><strong>Streaming HD</strong></u></h2><table class="tableinside"><tr><td><a href="https://stayonline.pro/l/m5250/">Maxstream</a> – <a href="https://stayonline.pro/l/Qyly3/">Mixdrop</a></td></tr></table>`;
  const movieLinks = parseMovieLinks(movieHtml);
  assert.deepEqual(movieLinks.map((l) => l.url), ['https://stayonline.pro/l/m5250/', 'https://stayonline.pro/l/Qyly3/']);
  assert.deepEqual(movieLinks.map((l) => l.label), ['Maxstream', 'Mixdrop']);

  const seriesHtml = `<h1>The Twin</h1><div class="sp-wrap"><div class="sp-head">STAGIONE 1 - ITA - HD</div><div class="sp-body"><p><strong></strong></p><p>1×01 – <a href="https://stayonline.pro/l/m5250/">Maxstream</a> – <a href="https://stayonline.pro/l/Qyly3/">Mixdrop</a></p><p>1×02 – <a href="https://stayonline.pro/l/1MzMp/">Maxstream</a> – <a href="https://stayonline.pro/l/k828x/">Mixdrop</a></p></div></div><div class="sp-wrap"><div class="sp-head">TUTTE LE STAGIONI</div></div>`;
  const episodes = parseEpisodes(seriesHtml, 'https://cb01one.space');
  assert.equal(episodes.length, 2);
  assert.equal(episodes[1].season, 1);
  assert.equal(episodes[1].episode, 2);
  assert.deepEqual(episodes[1].servers.map((s) => s.url), ['https://stayonline.pro/l/1MzMp/', 'https://stayonline.pro/l/k828x/']);
  assert.deepEqual(episodes[1].servers.map((s) => s.label), ['Maxstream', 'Mixdrop']);

  const folderHtml = `<div class="sp-wrap"><div class="sp-head">STAGIONE 1 - ITA - HD</div><div class="sp-body"><p><a href="/msfld/abc">Folder</a></p></div></div>`;
  const folderEpisodes = parseEpisodes(folderHtml, 'https://cb01one.space');
  assert.equal(folderEpisodes.length, 1);
  assert.equal(folderEpisodes[0].folder, 'https://cb01one.space/msfld/abc');

  const postHtml = `<div class="sequex-one-columns"><article class="post"><script>var post = {"title":"The Twin (2027) [HD]","permalink":"https://cb01one.space/the-twin/"};</script></article></div>`;
  const posts = parsePosts(postHtml);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].title, 'The Twin (2027) [HD]');
});

test('AltaDefinizione parsers read current cards, movie players and episodes', async () => {
  const { parseSearchCards, parseMoviePage, parseEpisodeLinks } = await import('../src/providers/altadefinizione.js');
  const site = 'https://gratis.altadefinizionex.garden';
  const cardHtml = `<a class="movie" data-title="The Twin" data-year="2027" data-link="/serie-tv/45828-the-twin-streaming.html"><img src="poster.jpg"></a><a class="movie" data-title="Doppio misto" data-year="1986" data-link="/commedia/45827-doppio-misto-streaming.html"></a>`;
  const cards = parseSearchCards(cardHtml, site);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].title, 'The Twin');
  assert.equal(cards[0].year, 2027);
  assert.equal(cards[0].isTv, true);
  assert.equal(cards[0].url, `${site}/serie-tv/45828-the-twin-streaming.html`);
  assert.equal(cards[1].title, 'Doppio misto');
  assert.equal(cards[1].isTv, false);

  const movieHtml = `<iframe src="https://v.vidxgo.co/0196509?content=trailer&player=false"></iframe><div class="player-embed"><iframe src="https://v.vidxgo.co/0196509" allowFullScreen></iframe></div>`;
  assert.deepEqual(parseMoviePage(movieHtml, `${site}/commedia/45827-doppio-misto-streaming.html`), {
    vidxgoUrl: 'https://v.vidxgo.co/0196509',
  });
  assert.deepEqual(parseMoviePage('<iframe src="https://v.vidxgo.co/0196509?content=trailer&player=false"></iframe>'), { vidxgoUrl: '' });
  assert.deepEqual(parseMoviePage('<div class="player-embed"></div>'), { vidxgoUrl: '' });

  const seriesHtml = `<iframe src="https://v.vidxgo.co/30495117?content=trailer&player=false"></iframe><div class="player-embed"><iframe src="https://v.vidxgo.co/30495117/1/1?se=0"></iframe></div><div class="dropdown seasons"><div class="dropdown-menu"><span class="dropdown-item active">Stagione 1</span><span class="dropdown-item">Stagione 2</span></div></div><div class="dropdown episodes"><span data-episode="1-1" class="dropdown-item active">Episodio 1</span><span data-episode="1-2" class="dropdown-item">Episodio 2</span></div>`;
  assert.deepEqual(parseEpisodeLinks(seriesHtml, 1, 2, `${site}/serie-tv/45828-the-twin-streaming.html`), {
    vidxgoUrl: 'https://v.vidxgo.co/30495117/1/2?se=0',
  });
  assert.deepEqual(parseEpisodeLinks(seriesHtml, 1, 3, `${site}/serie-tv/45828-the-twin-streaming.html`), {
    vidxgoUrl: '',
  });
  assert.deepEqual(parseEpisodeLinks(seriesHtml, 2, 1, `${site}/serie-tv/45828-the-twin-streaming.html`), {
    vidxgoUrl: 'https://v.vidxgo.co/30495117/2/1?se=0',
  });
  assert.deepEqual(parseEpisodeLinks(seriesHtml, 3, 1, `${site}/serie-tv/45828-the-twin-streaming.html`), {
    vidxgoUrl: '',
  });
});

test('AltaDefinizione search sends the query parameter the site accepts', async () => {
  const { searchSite } = await import('../src/providers/altadefinizione.js');
  const previousFetch = globalThis.fetch;
  let sentUrl = '';
  try {
    globalThis.fetch = async (url) => {
      sentUrl = String(url);
      return new Response('<a class="movie" data-title="Matrix" data-year="1999" data-link="/azione/2084-matrix-streaming.html"></a>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    };
    const cards = await searchSite('https://gratis.altadefinizionex.garden', 'Matrix');
    const params = new URL(sentUrl).searchParams;
    assert.equal(params.get('q'), 'Matrix');
    assert.equal(params.get('story'), null);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].title, 'Matrix');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('parseVidxGo decodes JSON and XOR script payloads', async () => {
  const { parseVidxGo } = await import('../src/core/extractors/vidxgo.js');
  assert.equal(parseVidxGo('{"url":"https:\\/\\/cdn.test\\/tv.m3u8?token=1","expire":123}'), 'https://cdn.test/tv.m3u8?token=1');
  const key = 'secret';
  const plain = 'currentSrc = "https://cdn.test/film.m3u8?token=2";';
  const raw = Array.from(plain, (ch, i) => String.fromCharCode(ch.charCodeAt(0) ^ key.charCodeAt(i % key.length))).join('');
  const encoded = Buffer.from(raw, 'binary').toString('base64');
  const filler = '<script>(function() { var x = 1; })();</script>';
  const target = `<script>(function() { var k = "${key}"; var d = atob("${encoded}"); })();</script>`;
  assert.equal(parseVidxGo(filler.repeat(4) + target), 'https://cdn.test/film.m3u8?token=2');
});

function xorBase64Text(plain, key) {
  const raw = Array.from(plain, (ch, i) => String.fromCharCode(ch.charCodeAt(0) ^ key.charCodeAt(i % key.length))).join('');
  return Buffer.from(raw, 'binary').toString('base64');
}

test('extractVidxGo runs the /bt and /t flow with browser headers', async () => {
  const { extractVidxGo } = await import('../src/core/extractors/vidxgo.js');
  const previousFetch = globalThis.fetch;
  const calls = [];
  const key = 'k3y';
  const encoded = xorBase64Text(`var MODE = 'mv'; const PAGE_PS = "1798840915.1234"; const currentSrc = "";`, key);
  const html = '<script>(function(){var z=1;})();</script>'.repeat(3)
    + `<script>(function(){ var k = "${key}", d = atob("${encoded}"); })();</script>`;
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      calls.push({ url, method: init.method || 'GET', headers: init.headers || {} });
      if (url === 'https://v.vidxgo.co/0196509') {
        return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      if (url === 'https://v.vidxgo.co/bt/0196509') {
        return new Response('{"b":"bt-token-1"}', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === 'https://v.vidxgo.co/t/0196509') {
        return new Response('{"url":"https://cdn.v1.media-1.d2b.you/abc/master.m3u8","expire":1798841094}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const movie = await extractVidxGo('https://v.vidxgo.co/0196509', {
      referer: 'https://gratis.altadefinizionex.garden/',
    });
    assert.equal(calls.length, 3);
    const [pageCall, btCall, tCall] = calls;
    assert.equal(pageCall.url, 'https://v.vidxgo.co/0196509');
    assert.equal(pageCall.headers['sec-fetch-dest'], 'iframe');
    assert.equal(pageCall.headers['sec-fetch-mode'], 'navigate');
    assert.equal(pageCall.headers['sec-fetch-site'], 'cross-site');
    assert.equal(pageCall.headers.referer, 'https://gratis.altadefinizionex.garden/');
    assert.match(pageCall.headers['user-agent'], /Chrome\/131/);

    assert.equal(btCall.url, 'https://v.vidxgo.co/bt/0196509');
    assert.equal(btCall.method, 'POST');
    assert.equal(btCall.headers['x-pt'], '1798840915.1234');
    assert.match(btCall.headers['x-cs'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(btCall.headers.origin, 'https://v.vidxgo.co');
    assert.equal(btCall.headers.referer, 'https://v.vidxgo.co/0196509');
    assert.equal(btCall.headers['sec-fetch-dest'], 'empty');
    assert.equal(btCall.headers['sec-fetch-mode'], 'cors');
    assert.equal(btCall.headers['sec-fetch-site'], 'same-origin');

    assert.equal(tCall.url, 'https://v.vidxgo.co/t/0196509');
    assert.equal(tCall.method, 'GET');
    assert.equal(tCall.headers['x-cs'], btCall.headers['x-cs']);
    assert.equal(tCall.headers['x-bt'], 'bt-token-1');
    assert.equal(tCall.headers['x-opq'], '1');
    assert.equal(tCall.headers['x-pr'], '');
    assert.equal(tCall.headers.accept, 'application/json, text/plain, */*');

    assert.equal(movie.url, 'https://cdn.v1.media-1.d2b.you/abc/master.m3u8');
    assert.equal(movie.type, 'hls');
    assert.equal(movie.headers.Referer, 'https://v.vidxgo.co/');
    assert.equal(movie.headers.Origin, 'https://v.vidxgo.co');
    assert.equal(movie.headers['sec-fetch-dest'], 'empty');
    assert.equal(movie.headers['sec-fetch-mode'], 'cors');
    assert.equal(movie.headers['sec-fetch-site'], 'cross-site');
    assert.match(movie.headers['User-Agent'], /Chrome\/131/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('extractVidxGo uses the TV content path for page, /bt and /t', async () => {
  const { extractVidxGo } = await import('../src/core/extractors/vidxgo.js');
  const previousFetch = globalThis.fetch;
  const calls = [];
  const key = 'tvkey';
  const encoded = xorBase64Text('const PAGE_PS = "1798840999.5678";', key);
  const html = `<script>(function(){ var k = "${key}", d = atob("${encoded}"); })();</script>`;
  try {
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      calls.push({ url, method: init.method || 'GET', headers: init.headers || {} });
      if (url === 'https://v.vidxgo.co/30495117/1/2?se=0') {
        return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      if (url === 'https://v.vidxgo.co/bt/30495117/1/2') {
        return new Response('{"b":"tv-bt"}', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === 'https://v.vidxgo.co/t/30495117/1/2') {
        return new Response('{"url":"https://cdn.v1.media-2.d2b.you/tv/master.m3u8"}', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      throw new Error(`unexpected fetch ${url}`);
    };
    const tv = await extractVidxGo('https://v.vidxgo.co/30495117/1/2?se=0', {
      referer: 'https://gratis.altadefinizionex.garden/',
    });
    assert.deepEqual(calls.map((call) => call.url), [
      'https://v.vidxgo.co/30495117/1/2?se=0',
      'https://v.vidxgo.co/bt/30495117/1/2',
      'https://v.vidxgo.co/t/30495117/1/2',
    ]);
    assert.equal(calls[0].headers['sec-fetch-dest'], 'iframe');
    assert.equal(calls[1].headers.referer, 'https://v.vidxgo.co/30495117/1/2');
    assert.equal(calls[2].headers['x-bt'], 'tv-bt');
    assert.equal(tv.url, 'https://cdn.v1.media-2.d2b.you/tv/master.m3u8');
    assert.equal(tv.headers.Referer, 'https://v.vidxgo.co/');
    assert.equal(tv.headers.Origin, 'https://v.vidxgo.co');
    assert.equal(tv.headers.referer, undefined);
    assert.equal(tv.headers.origin, undefined);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('extractVidxGo falls back to an inline media URL without page proof', async () => {
  const { extractVidxGo } = await import('../src/core/extractors/vidxgo.js');
  const previousFetch = globalThis.fetch;
  const urls = [];
  try {
    globalThis.fetch = async (input) => {
      urls.push(String(input));
      return new Response('{"url":"https://cdn.test/series.m3u8"}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const tv = await extractVidxGo('https://v.vidxgo.co/30495117/1/2?se=0', {
      referer: 'https://gratis.altadefinizionex.garden/',
    });
    assert.deepEqual(urls, ['https://v.vidxgo.co/30495117/1/2?se=0']);
    assert.equal(tv.url, 'https://cdn.test/series.m3u8');
    assert.equal(tv.headers.Referer, 'https://v.vidxgo.co/');
    assert.equal(tv.headers.Origin, 'https://v.vidxgo.co');
  } finally {
    globalThis.fetch = previousFetch;
  }
});
