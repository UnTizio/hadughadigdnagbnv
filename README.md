# ItaliaInStreaming Local — Nuvio plugins

Clean-room JavaScript ports of 11 CloudStream providers from the
`ItaliaInStreaming` repo, packaged as Nuvio stream providers.

Public repository: <https://github.com/UnTizio/NuvioPlugin>

Nuvio manifest URL:

```text
https://raw.githubusercontent.com/UnTizio/NuvioPlugin/main/manifest.json
```

## What is included

- `providers/*.js` — built CommonJS bundles loaded by Nuvio (11 files).
- `manifest.json` — local provider registry (all paths relative).
- `src/providers/*.js` — readable ES module sources.
- `src/core/` — shared HTTP/cookie helpers, TMDB resolver, title matching,
  stream normalisation and VixCloud/VixSrc extractors.
- `scripts/` — build, smoke check, LAN static server and live test tools.
- `tests/` — Node test suite for core helpers and the manifest.
- `.tools/node/` — portable Node 22 runtime (no system install).

## Requirements

- Node 22 (use the bundled one: `.tools\node\node.exe`).
- No global npm installs. Dev dependencies (`esbuild`, `cheerio`, `crypto-js`)
  are already installed in `node_modules`.
- In Nuvio: a real TMDB API key, unless testing with the mock helper below.

## Commands

Run from this folder (PowerShell):

```powershell
$env:Path = "$PWD\.tools\node;$env:Path"

node scripts/build.mjs            # rebuild all providers/*.js
node scripts/build.mjs arte       # rebuild one provider
node scripts/smoke.mjs            # manifest + bundle load check
node --test tests/*.test.mjs      # unit tests
node scripts/serve.mjs --port 8787  # serve manifest.json over LAN
```

`npm run build|smoke|test|serve` are equivalent if `npm` is on PATH.

### Install in Nuvio

- From GitHub: add `https://raw.githubusercontent.com/UnTizio/NuvioPlugin/main/manifest.json`
  as a repository URL in Nuvio.
- From LAN (sideloaded Nuvio), keep the built bundles served locally:

1. Start `node scripts/serve.mjs --port 8787` on this PC.
2. The script prints `Manifest: http://localhost:8787/manifest.json` and one
   `LAN:` URL per network interface.
3. In Nuvio, add a repository pointing to the LAN manifest URL (e.g.
   `http://192.168.1.20:8787/manifest.json`).

### Live testing without a TMDB key

`scripts/test-title.mjs` replaces only TMDB calls with a synthetic title; all
site requests are real:

```powershell
node scripts/test-title.mjs <provider> movie|tv "<site title>" [year] [season episode] [originalTitle]
```

Example: `node scripts/test-title.mjs animeunity tv "Naruto" 2002 1 1`.

`scripts/test-live.mjs` uses a real TMDB id and needs `TMDB_API_KEY`:

```powershell
$env:TMDB_API_KEY = "..."
node scripts/test-live.mjs animeunity 46260 tv 1 1
```

Both scripts exit with code 2 when no stream is returned and probe HLS URLs.

## Runtime contract

- Each bundle exports `getStreams(tmdbId, mediaType, season, episode)` as a
  CommonJS export (the Nuvio runtime reads `globalThis.getStreams` or
  `module.exports.getStreams`).
- Stream objects: `{ name, title, url, quality, type, headers, subtitles? }`.
- Provider code uses only Nuvio-provided globals (`fetch`, `cheerio`,
  `crypto-js`, timers, `atob`/`btoa`, URL helpers) — no Node builtins.
- Settings are read from `globalThis.SCRAPER_SETTINGS` and declared via
  `onSettings()`:
  - **Arte** — `language` select: `it` (default), `en`, `fr`, `de`, `es`, `pl`.
  - **AltaDefinizione** — `siteVersion` select: `v1` (default), `v2`.

## Provider status (live-tested 2026-12-31 from this network)

| Provider | Status | Notes |
| --- | --- | --- |
| AnimeUnity | Works | Search API + VixCloud HLS; ITA and SUB streams verified. |
| AnimeSaturn | Works | New site API (`/api/search`, `/api/watch`) + XOR-decoded embed playlist verified. |
| AnimeWorld | Works | Search + `/api/episode/info` grabber; direct MP4 verified. |
| AnimeUnion | Works | Search + episode `streamLinks`; Sub ITA and Dub ITA MP4 verified. |
| Arte | Works | Search + player config; Italian HLS verified. |
| GuardaPlay | Works, slow | Uqload HLS verified; search falls back to suggestions/list scan when `?s=` times out. |
| StreamingCommunity | Limited | Known domains redirect to AGCOM "Sito Illegale" or JS challenge from this network. Port kept from Kotlin logic. |
| CB01 | Limited | Domains blocked by AGCOM here; logic ported (uprot/stayonline, MaxStream, best-effort MixDrop). |
| AltaDefinizione | Limited | V1/V2 domains blocked by AGCOM here; search/load/Dropload/Supervideo logic ported. |
| GuardaSerie | Limited | Current domain (`guarda-serie.ovh`) refuses connections; VixSrc resolver works via other providers. |
| OnlineSerieTV | Disabled | Domain blocked here; depends on the external upcaptcha worker (`upcaptcha-vision.diegon7771.workers.dev`). Kept `enabled:false` until the full flow passes a live test. |

## Known limitations

- **GuardaPlay / LoadM (AbyssProxy)** is skipped: it needs AES-CTR chunk
  decryption behind a local HTTP range proxy, which a Nuvio plugin cannot host.
  Uqload, VixSrc and direct embeds are supported.
- **MixDrop (CB01)** uses a best-effort JS parser (`MDCore.wurl`/unpacked
  sources) instead of Android WebView sniffing.
- **AnimeSaturn / AnimeUnity / AnimeWorld / AnimeUnion / GuardaPlay** can break
  when sites change markup or domains; selectors follow the live layout as of
  2026-12-31.
- **TLS**: some sites served expired certificates during probing; provider
  requests use normal TLS in Nuvio, so those hosts may need the site fixed.
- **OnlineSerieTV** sends captcha images to a third-party worker; review that
  before enabling it.
- Live playback inside the Nuvio app was not verified here (no sideloaded
  plugin-enabled Nuvio build on this machine); verification covered bundles,
  smoke tests, unit tests and live HTTP/HLS probes.

## Adding or updating a provider

1. Edit `src/providers/<id>.js`.
2. `node scripts/build.mjs <id>`.
3. `node scripts/smoke.mjs` and `node --test tests/*.test.mjs`.
4. Optionally `node scripts/test-title.mjs <id> ...` for a live check.
