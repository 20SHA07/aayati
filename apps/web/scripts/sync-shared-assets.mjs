// Mirror shared package assets into public/ so vite/vinext serves them at
// their original URL paths. Runs via predev/prebuild/pretest.
// Incremental: files are hard-linked (copy fallback) only when size or mtime
// changed; nothing is ever deleted here.
import { existsSync, linkSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(app, '..', '..');

const MIRRORS = [
  // quran text/pages/fonts/search assets -> public root (URLs unchanged)
  [join(root, 'packages/quran-data/assets'), join(app, 'public')],
  // voice pack -> public/offline-recitation (merges with recognizer-worker.js)
  [join(root, 'packages/voice-pack/offline-recitation'), join(app, 'public/offline-recitation')],
];

let linked = 0;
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
  try {
    linkSync(src, dst);
  } catch {
    copyFileSync(src, dst);
  }
  linked++;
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
console.log(`sync-shared-assets: ${linked} linked, ${skipped} unchanged`);
