// Stage the large LFS translation/tafsir/word-translation corpora into a
// single upload-ready tree for production hosting. The web app fetches them
// via NEXT_PUBLIC_QURAN_RESOURCES_BASE and the mobile app via
// --dart-define=QURAN_RESOURCES_URL; both expect this layout:
//   <base>/translations/catalog.json + <id>.json
//   <base>/tafsir/catalog.json + <id>/<chapter>.json
//   <base>/word-translations/catalog.json + <id>/<chapter>.json
//
// Usage: npm run stage:resources -w @hifz/quran-data
// Output: build/resources-site/ (gitignored). Hard links when possible so the
// ~465 MB stage costs no extra disk. Then upload that directory to any static
// host/bucket that serves *.json over HTTPS, e.g.:
//   wrangler r2 object put quran-resources/<rel> --file build/resources-site/<rel>
//   aws s3 sync build/resources-site s3://<bucket> --content-type application/json
import { cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const out = join(assets, '..', 'build', 'resources-site');
const DIRS = ['translations', 'tafsir', 'word-translations'];

function* walk(dir, rel = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) yield* walk(join(dir, entry.name), r);
    else if (entry.isFile()) yield r;
  }
}

let files = 0;
let bytes = 0;
let pointers = 0;
rmSync(out, { recursive: true, force: true });
for (const dir of DIRS) {
  const src = join(assets, dir);
  if (!existsSync(src)) { console.warn(`skip missing ${dir}/`); continue; }
  if (!existsSync(join(src, 'catalog.json'))) console.warn(`warning: ${dir}/catalog.json is missing — clients will see an empty catalog`);
  for (const rel of walk(src)) {
    const from = join(src, rel);
    const to = join(out, dir, rel);
    const head = readFileSync(from).subarray(0, 64).toString('utf8');
    if (head.startsWith('version https://git-lfs.github.com/spec')) {
      pointers++;
      console.error(`LFS pointer not pulled: ${dir}/${rel} — run git lfs pull`);
    }
    mkdirSync(dirname(to), { recursive: true });
    try { linkSync(from, to); } catch { cpSync(from, to); }
    files++;
    bytes += statSync(from).size;
  }
}
if (pointers) { console.error(`${pointers} file(s) are unpulled LFS pointers; staging aborted.`); process.exit(1); }
console.log(`staged ${files} files (${(bytes / 1024 / 1024).toFixed(0)} MB) -> ${out}`);
console.log('Next: upload that directory to your static host/bucket and set');
console.log('  NEXT_PUBLIC_QURAN_RESOURCES_BASE=<public url>   (web build)');
console.log('  --dart-define=QURAN_RESOURCES_URL=<public url>/ (mobile build)');
