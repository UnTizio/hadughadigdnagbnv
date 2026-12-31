import { loadProvider, withMockTmdb } from './harness.mjs';

// Test a provider live by supplying a local title/year instead of a TMDB key.
// usage: node scripts/test-title.mjs <provider> movie|tv "<title>" [year] [season episode] [originalTitle]
const [provider, mediaType = 'movie', title, year = '2024', season = '1', episode = '1', originalTitle] = process.argv.slice(2);
if (!provider || !title) {
  console.error('usage: node scripts/test-title.mjs <provider> movie|tv "<title>" [year] [season episode] [originalTitle]');
  process.exit(1);
}

const media = {
  title,
  originalTitle: originalTitle || title,
  year: Number(year),
  type: mediaType,
  seasons: 3,
  seasonEpisodes: 12,
};

const started = Date.now();
await withMockTmdb(media, async () => {
  try {
    const mod = loadProvider(provider, { tmdbKey: 'test-key' });
    const args = mediaType === 'tv' ? [1, 'tv', Number(season), Number(episode)] : [1, 'movie'];
    const streams = await mod.getStreams(...args);
    console.log(`${provider}: ${streams.length} stream(s) in ${Date.now() - started}ms`);
    for (const stream of streams) {
      console.log(`- [${stream.name}] ${stream.quality || '?'} ${stream.title || ''}`.trim());
      console.log(`  ${stream.url}`);
      if (stream.subtitles?.length) console.log(`  subtitles: ${stream.subtitles.length}`);
      if (/\.m3u8/.test(stream.url) || stream.type === 'hls') {
        try {
          const res = await fetch(stream.url, { headers: stream.headers || {}, redirect: 'follow' });
          const reader = res.body.getReader();
          const first = await reader.read();
          const text = first.value ? new TextDecoder().decode(first.value.slice(0, 8192)) : '';
          await reader.cancel();
          console.log(`  probe: HTTP ${res.status}, ${text.includes('#EXTM3U') ? 'valid m3u8' : 'not an m3u8'}, ${first.value?.length || 0} bytes sampled`);
        } catch (err) {
          console.log(`  probe failed: ${err.message}`);
        }
      }
    }
    if (!streams.length) process.exitCode = 2;
  } catch (err) {
    console.error(`${provider} failed: ${err.stack || err.message}`);
    process.exitCode = 1;
  }
});
