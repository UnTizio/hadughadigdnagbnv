import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVideoEasyUrl, parseVideoEasySources, getStreams as getVideoEasyStreams } from '../src/providers/videasy.js';
import { parseCards, parseMovieMirrors, parseSeriesEpisodes } from '../src/providers/ilgeniodellostreaming.js';

async function withFetch(handler, fn) {
  const previous = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await fn();
  } finally {
    globalThis.fetch = previous;
  }
}

test('VideoEasy builds Italian API URL and parses sources', () => {
  const url = buildVideoEasyUrl({ type: 'tv', title: 'Show', originalTitle: 'Show', year: 2020, imdbId: 'tt1', season: 2, episode: 3 }, '123');
  assert.match(url, /language=italian/);
  assert.match(url, /seasonId=2/);
  assert.match(url, /episodeId=3/);

  const streams = parseVideoEasySources({
    sources: [
      { url: 'https://cdn.test/master.m3u8', quality: '1080p' },
      { url: 'not-a-url', quality: '720p' },
    ],
  }, { type: 'movie', title: 'Film', year: 2020 });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].name, 'VideoEasy');
  assert.equal(streams[0].quality, '1080p');
  assert.equal(streams[0]._meta.audio, 'DUB');
});

test('VideoEasy getStreams decrypts and labels the stream', async () => {
  globalThis.TMDB_API_KEY = 'test-key';
  await withFetch(async (url) => {
    const target = String(url);
    if (target.startsWith('https://api.themoviedb.org/3/')) {
      return new Response(JSON.stringify({
        id: 27205,
        title: 'Inception',
        original_title: 'Inception',
        release_date: '2010-07-15',
        external_ids: { imdb_id: 'tt1375666' },
        alternative_titles: { titles: [] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (target.startsWith('https://api.videasy.net/')) return new Response('encrypted-payload', { status: 200 });
    if (target.startsWith('https://enc-dec.app/api/dec-videasy')) {
      return new Response(JSON.stringify({
        result: { sources: [{ url: 'https://cdn.test/videasy.mp4', quality: '1080p' }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error('unexpected URL ' + target);
  }, async () => {
    const streams = await getVideoEasyStreams('27205', 'movie');
    assert.equal(streams.length, 1);
    assert.equal(streams[0].name, 'VideoEasy - DUB 🇮🇹 - 1080p');
    assert.equal(streams[0].url, 'https://cdn.test/videasy.mp4');
  });
});

test('IlGenioDelloStreaming parsers read cards, movie mirrors and episodes', () => {
  const cards = parseCards(`<div id="dle-content">
    <div class="item"><h3><a href="/film/test-film/">Test Film</a></h3></div>
    <div class="item"><h3><a href="/serie-tv/test-show/">Test Show</a></h3><span class="se_num"></span></div>
  </div>`);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].isSeries, false);
  assert.equal(cards[1].isSeries, true);
  assert.match(cards[0].url, /^https:\/\/il-geniodellostreaming\.pics\/film\/test-film\/$/);

  const mirrors = parseMovieMirrors(`
    <iframe src="https://dropload.tv/embed/abc"></iframe>
    <script>const x = { data-link: "https://mixdrop.top/e/xyz" };</script>
    <div data-link="https://streamhgx.com/e/123"></div>
  `);
  assert.ok(mirrors.includes('https://dropload.tv/embed/abc'));
  assert.ok(mirrors.includes('https://mixdrop.top/e/xyz'));
  assert.ok(mirrors.includes('https://streamhgx.com/e/123'));

  const episodes = parseSeriesEpisodes(`
    <div id="tv_tabs"><div class="tt_season"><ul><li><a href="#season-1">1</a></li></ul></div></div>
    <div id="season-1"><ul>
      <li>
        <a data-num="1x2" data-title="Episodio due"></a>
        <span class="mirrors"><a data-link="https://mixdrop.top/e/ep2"></a></span>
      </li>
    </ul></div>
  `);
  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].season, 1);
  assert.equal(episodes[0].episode, 2);
  assert.equal(episodes[0].name, 'Episodio due');
  assert.deepEqual(episodes[0].mirrors, ['https://mixdrop.top/e/ep2']);
});
