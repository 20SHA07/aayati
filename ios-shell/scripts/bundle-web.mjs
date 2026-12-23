// Packs the built web app into ios-shell/www-app so the iPhone app needs no server.
// Run after `npm run build` at the repository root:
//   node ios-shell/scripts/bundle-web.mjs
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const shell = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(shell, '..');
const web = join(root, 'apps/web');
const data = join(root, 'packages/quran-data/assets');
const out = join(shell, 'www-app');
const PORT = 3111;

// All translations and tafsir come to about 460 MB; these are the ones packed.
export const TRANSLATIONS = ['tanzil-en-sahih', 'quranenc-en-saheeh', 'quranenc-en-mokhtasar', 'tanzil-en-transliteration', 'tanzil-ar-muyassar'];
export const TAFSIRS = ['en-tafsir-mokhtasar', 'en-tafsir-ibn-kathir', 'ar-tafsir-saddi'];

/** A file that is still a Git LFS pointer would ship as garbage. */
function assertPulled(path) {
  if (statSync(path).size < 1024 && readFileSync(path, 'utf8').startsWith('version https://git-lfs')) throw new Error(`${path} is a Git LFS pointer; run git lfs pull`);
}

rmSync(out, { recursive: true, force: true });
cpSync(join(web, 'dist/client'), out, { recursive: true });

// The home page is rendered once by the production server and saved as a file.
const server = spawn(process.execPath, [[web, root].map((dir) => join(dir, 'node_modules/vinext/dist/cli.js')).find(existsSync), 'start', '--port', String(PORT)], { cwd: web, stdio: 'ignore' });
try {
  let html = null;
  for (let attempt = 0; attempt < 60 && !html; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    try { const response = await fetch(`http://127.0.0.1:${PORT}/`); if (response.ok) html = await response.text(); } catch { /* not listening yet */ }
  }
  if (!html) throw new Error('The production server did not return the home page');
  writeFileSync(join(out, 'index.html'), html);
} finally {
  server.kill();
}

const catalogs = [
  { dir: 'translations', key: 'translations', ids: TRANSLATIONS, path: (id) => `${id}.json` },
  { dir: 'tafsir', key: 'tafsirs', ids: TAFSIRS, path: (id) => id },
];
for (const { dir, key, ids, path } of catalogs) {
  mkdirSync(join(out, dir), { recursive: true });
  const catalog = JSON.parse(readFileSync(join(data, dir, 'catalog.json'), 'utf8'));
  catalog[key] = catalog[key].filter((entry) => ids.includes(entry.id));
  if (catalog[key].length !== ids.length) throw new Error(`${dir}: not every chosen id is in the catalog`);
  writeFileSync(join(out, dir, 'catalog.json'), JSON.stringify(catalog));
  for (const id of ids) cpSync(join(data, dir, path(id)), join(out, dir, path(id)), { recursive: true });
}
assertPulled(join(out, 'translations', `${TRANSLATIONS[0]}.json`));
assertPulled(join(out, 'tafsir', TAFSIRS[0], '1.json'));
if (existsSync(join(data, 'word-translations'))) cpSync(join(data, 'word-translations'), join(out, 'word-translations'), { recursive: true });

for (const file of ['index.html', 'offline-recitation/models/encoder.onnx', 'offline-recitation/models/decoder.onnx', 'offline-recitation/models/joiner.onnx', 'offline-recitation/follow/ctc-head.bin']) assertPulled(join(out, file));
console.log('Packed the web app into', out);
