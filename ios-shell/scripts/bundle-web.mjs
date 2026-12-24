// Packs the built web app into ios-shell/www-app so the iPhone app needs no server.
// Run after `npm run build` at the repository root:
//   node ios-shell/scripts/bundle-web.mjs
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHeadModel } from '../../apps/web/public/offline-recitation/follow/head-model.mjs';
import { shortenEncoder } from '../../apps/web/public/offline-recitation/follow/short-encoder.mjs';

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

// Offer only the mushafs whose pages are packed: some (IndoPak) are not in git,
// so a build from a fresh checkout has none, and choosing one would show nothing.
const mushafs = JSON.parse(readFileSync(join(out, 'mushaf-manifest.json'), 'utf8'));
const packed = mushafs.scripts.filter((script) => existsSync(join(out, script.pagesPath, '1.json')) && existsSync(join(out, script.pagesPath, `${script.pages}.json`)));
if (!packed.some((script) => script.id === mushafs.default)) throw new Error(`The pages of the default mushaf (${mushafs.default}) are missing`);
for (const script of mushafs.scripts) if (!packed.includes(script)) console.warn(`Left out ${script.name}: its pages are not in this checkout`);
writeFileSync(join(out, 'mushaf-manifest.json'), JSON.stringify({ ...mushafs, scripts: packed }));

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
// What the app's own model runner (VoiceModel.mm) needs beside the voice pack:
// the byte edits the web app makes to the encoder in memory, and the head.
const pack = join(out, 'offline-recitation');
const original = readFileSync(join(pack, 'models/encoder.onnx'));
const edited = new Uint8Array(original);
if (!shortenEncoder(edited)) throw new Error('The encoder is not the shape short-encoder.mjs expects');
const encoderEdits = [];
for (let at = 0; at < edited.length; at += 1) if (edited[at] !== original[at]) encoderEdits.push([at, edited[at]]);
const vocab = readFileSync(join(pack, 'models/tokens.txt'), 'utf8').split(/\r?\n/).filter(Boolean).length;
const head = new Float32Array(new Uint8Array(readFileSync(join(pack, 'follow/ctc-head.bin'))).buffer);
mkdirSync(join(out, 'native-voice'), { recursive: true });
writeFileSync(join(out, 'native-voice/head.onnx'), buildHeadModel(head, vocab, (head.length - vocab) / vocab));
writeFileSync(join(out, 'native-voice/native-voice.json'), JSON.stringify({ packVersion: JSON.parse(readFileSync(join(pack, 'model-manifest.json'), 'utf8')).packVersion, encoderEdits }));
console.log('Packed the web app into', out);
