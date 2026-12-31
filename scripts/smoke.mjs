import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const manifestPath = path.join(root, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const filesOnDisk = new Set([]);
let failed = false;

function fail(message) {
  failed = true;
  console.error(`FAIL ${message}`);
}

if (!Array.isArray(manifest.scrapers) || manifest.scrapers.length === 0) fail('manifest.scrapers is empty');

const ids = new Set();
for (const entry of manifest.scrapers || []) {
  const label = entry.id || entry.filename || '(missing id)';
  if (!entry.id || !entry.filename || !entry.name) fail(`${label}: id, name and filename are required`);
  if (ids.has(entry.id)) fail(`${label}: duplicate id`);
  ids.add(entry.id);
  if (!String(entry.filename).startsWith('providers/')) fail(`${label}: filename must be under providers/`);
  if (/github|raw\.githubusercontent/i.test(JSON.stringify(entry))) fail(`${label}: manifest entry contains a GitHub URL`);

  const full = path.join(root, String(entry.filename));
  let code;
  try {
    code = await readFile(full, 'utf8');
  } catch (_) {
    fail(`${label}: missing ${entry.filename}`);
    continue;
  }
  filesOnDisk.add(entry.filename);

  const nodeBuiltin = code.match(/require\(["'](?:node:)?(?:fs|path|os|child_process|net|tls|http|https|stream|zlib|worker_threads)["']\)/);
  if (nodeBuiltin) fail(`${label}: bundle uses a Node builtin (${nodeBuiltin[0]})`);

  try {
    delete require.cache[full];
    const mod = require(full);
    const fn = mod.getStreams || mod.default?.getStreams;
    if (typeof fn !== 'function') fail(`${label}: getStreams is not exported`);
    if (entry.hasSettings) {
      const onSettings = mod.onSettings || mod.default?.onSettings;
      if (typeof onSettings !== 'function') fail(`${label}: hasSettings is true but onSettings is not exported`);
      else {
        const schema = onSettings();
        if (!Array.isArray(schema)) fail(`${label}: onSettings() did not return an array`);
      }
    }
  } catch (err) {
    fail(`${label}: cannot load bundle: ${err.message}`);
  }
}

let providerFiles = [];
try {
  providerFiles = await readdir(path.join(root, 'providers'));
} catch (_) {
  providerFiles = [];
}
for (const name of providerFiles) {
  if (name.endsWith('.js') && !filesOnDisk.has(`providers/${name}`)) fail(`providers/${name} is not listed in manifest.json`);
}

if (failed) process.exit(1);
console.log(`smoke ok: ${manifest.scrapers.length} providers`);
