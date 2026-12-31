import { callProvider } from './harness.mjs';

const [provider, tmdbId, mediaType = 'movie', season = '0', episode = '0'] = process.argv.slice(2);
if (!provider || !tmdbId) {
  console.error('usage: node scripts/test-live.mjs <provider> <tmdbId> movie|tv [season episode]');
  process.exit(1);
}
if (!process.env.TMDB_API_KEY) {
  console.error('TMDB_API_KEY must be set in the environment');
  process.exit(1);
}

const started = Date.now();
try {
  const streams = await callProvider(provider, [Number(tmdbId), mediaType, season === '0' ? undefined : Number(season), episode === '0' ? undefined : Number(episode)]);
  console.log(`${provider}: ${streams.length} stream(s) in ${Date.now() - started}ms`);
  for (const stream of streams) {
    console.log(`- [${stream.name}] ${stream.quality || '?'} ${stream.title || ''}`.trim());
    console.log(`  ${stream.url}`);
    if (stream.headers && Object.keys(stream.headers).length) console.log(`  headers: ${Object.keys(stream.headers).join(', ')}`);
    if (stream.subtitles?.length) console.log(`  subtitles: ${stream.subtitles.length}`);
    if (/\.m3u8/.test(stream.url) || stream.type === 'hls') {
      try {
        const res = await fetch(stream.url, { headers: stream.headers || {}, redirect: 'follow' });
        const text = await res.text();
        console.log(`  probe: HTTP ${res.status}, ${text.includes('#EXTM3U') ? 'valid m3u8' : 'not an m3u8'}, ${text.length} chars`);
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
