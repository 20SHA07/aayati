// Mirror shared package assets into public/ so vite/vinext serves them at
// their original URL paths. Runs via predev/prebuild/pretest.
// The top-level translations/, tafsir/ and word-translations/ dirs are
// excluded (large LFS data served by the hifz-quran-resources dev plugin
// instead) unless HIFZ_SYNC_LARGE_ASSETS=1 is set, e.g. for a
// self-contained build.
// Incremental: files are synced only when size or mtime changed; nothing is
// ever deleted here.
// Hard links are used ONLY for large immutable binaries (models, fonts, WASM)
// — anything a tool might overwrite (JSON/JS/MD/WAV/SVG) is copied, so a write
// through the mirror can never modify the tracked package source.
import { existsSync, linkSync, copyFileSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(app, '..', '..');

const MIRRORS = [
  // quran text/pages/fonts/search assets -> public root (URLs unchanged)
  {
    src: join(root, 'packages/quran-data/assets'),
    dst: join(app, 'public'),
    skip: (name) =>
      (name === 'translations' || name === 'tafsir' || name === 'word-translations') &&
      process.env.HIFZ_SYNC_LARGE_ASSETS !== '1',
  },
  // voice pack -> public/offline-recitation (merges with recognizer-worker.js)
  { src: join(root, 'packages/voice-pack/offline-recitation'), dst: join(app, 'public/offline-recitation') },
];

const LINKABLE = new Set(['.onnx', '.wasm', '.ttf', '.woff', '.woff2', '.bin']);

let synced = 0;
let skipped = 0;

function mirrorFile(src, dst) {
  try {
    const s = statSync(src);
    const d = statSync(dst);
    if (d.size === s.size && d.mtimeMs === s.mtimeMs) {
      skipped++;
      return;
    }
  } catch { /* missing destination */ }
  mkdirSync(dirname(dst), { recursive: true });
  const s = statSync(src);
  if (LINKABLE.has(extname(src).toLowerCase())) {
    try {
      linkSync(src, dst);
      synced++;
      return;
    } catch { /* cross-volume or existing link mismatch — fall back to copy */ }
  }
  copyFileSync(src, dst);
  // Copies get a fresh mtime; restore the source mtime so the size+mtime
  // incremental check above keeps working on the next run.
  utimesSync(dst, s.atime, s.mtime);
  synced++;
}

// `skip` applies only to the mirror's top-level entries.
function mirrorDir(src, dst, skip) {
  if (!existsSync(src)) return;
  for (const name of readdirSync(src)) {
    if (skip?.(name)) continue;
    const s = join(src, name);
    const d = join(dst, name);
    if (statSync(s).isDirectory()) mirrorDir(s, d);
    else mirrorFile(s, d);
  }
}

for (const { src, dst, skip } of MIRRORS) mirrorDir(src, dst, skip);

// The follow engine runs the pack's encoder through onnxruntime-web. Mirror
// just the single-file WASM build it loads (the package ships many variants).
const ortDist = [join(app, 'node_modules/onnxruntime-web/dist'), join(root, 'node_modules/onnxruntime-web/dist')].find(existsSync);
if (ortDist) {
  for (const name of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    mirrorFile(join(ortDist, name), join(app, 'public/offline-recitation/follow/ort', name));
  }
}
console.log(`sync-shared-assets: ${synced} synced, ${skipped} unchanged`);
