import { build } from 'esbuild';
import { readdir, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'src', 'providers');
const outDir = path.join(root, 'providers');
const external = ['cheerio', 'cheerio-without-node-native', 'react-native-cheerio', 'crypto-js', 'axios'];

const only = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const entries = (await readdir(srcDir))
  .filter((name) => name.endsWith('.js') && !name.startsWith('_'))
  .map((name) => name.replace(/\.js$/, ''))
  .filter((name) => !only.length || only.includes(name));

if (!entries.length) {
  console.error('No providers found in src/providers');
  process.exit(1);
}

await mkdir(outDir, { recursive: true });
if (!only.length) {
  for (const name of await readdir(outDir).catch(() => [])) {
    if (name.endsWith('.js')) await rm(path.join(outDir, name));
  }
}

for (const name of entries.sort()) {
  const outfile = path.join(outDir, `${name}.js`);
  await build({
    entryPoints: [path.join(srcDir, `${name}.js`)],
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'neutral',
    target: ['es2018'],
    minifySyntax: true,
    minifyWhitespace: true,
    external,
    legalComments: 'none',
    logLevel: 'warning',
  });
  console.log(`built providers/${name}.js`);
}
