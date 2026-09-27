// Mirror shared package assets into public/ so vite/vinext serves them at
// their original URL paths. Runs via predev/prebuild/pretest.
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
  [join(root, 'packages/quran-data/assets'), join(app, 'public')],
  // voice pack -> public/offline-recitation (merges with recognizer-worker.js)
  [join(root, 'packages/voice-pack/offline-recitation'), join(app, 'public/offline-recitation')],
];

const LINKABLE = new Set(['.onnx', '.wasm', '.ttf', '.woff', '.woff2']);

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

function mirrorDir(src, dst) {
  if (!existsSync(src)) return;
  for (const name of readdirSync(src)) {
    const s = join(src, name);
    const d = join(dst, name);
    if (statSync(s).isDirectory()) mirrorDir(s, d);
    else mirrorFile(s, d);
  }
}

for (const [src, dst] of MIRRORS) mirrorDir(src, dst);
console.log(`sync-shared-assets: ${synced} synced, ${skipped} unchanged`);
