// Runs the app's own vowel check (the browser code and WASM runtime, in Node) over the spliced clips.
// Usage: node --experimental-strip-types eval-browser-check.mjs <repo root> <clips dir> <out.json> [every nth] [seconds of other speech on each side]
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const [root, clips, out, every = '1', around = '0'] = process.argv.slice(2);
const load = (p) => import(pathToFileURL(root + p));
const { createVowelChecker } = await load('/apps/web/public/offline-recitation/vowels/vowel-check.mjs');
const { referenceOrdinal } = await load('/packages/recitation-core/src/recitation-reference.ts');
const ort = createRequire(root + '/apps/web/package.json')('onnxruntime-web');
ort.env.wasm.numThreads = 2;
const dir = root + '/packages/voice-pack/offline-recitation/vowels/';
const checker = await createVowelChecker({ ort, letters: async () => readFileSync(dir + 'models/letters.onnx'), sounds: async () => readFileSync(dir + 'models/sounds.onnx'), phonetic: JSON.parse(readFileSync(dir + 'phonetic.json', 'utf8')) });
const wav = (p) => { const b = readFileSync(p); const d = b.indexOf('data', 12) + 8; return Float32Array.from({ length: (b.length - d) >> 1 }, (_, i) => b.readInt16LE(d + i * 2) / 32768); };
const cases = [...JSON.parse(readFileSync(clips + '/run.json', 'utf8')), ...JSON.parse(readFileSync(clips + '/same.json', 'utf8')).slice(0, 150)].filter((_, i) => i % Number(every) === 0);
const rows = []; let ms = 0, seconds = 0, previous = null;
for (const c of cases) { const first = referenceOrdinal(c.start); const row = { name: c.name, kind: c.kind, reciter: c.reciter };
  for (const [tag, n] of [['bad', c.name], ['ok', c.name + '-ok']]) {
    const x = wav(`${clips}/${n}.wav`); const pad = Math.round(Number(around) * 16000); let y = x;
    if (pad && previous && x.length + 2 * pad < 28 * 16000) { const p = Math.min(pad, previous.length); y = new Float32Array(x.length + 2 * p); y.set(previous.subarray(-p)); y.set(x, p); y.set(previous.subarray(0, p), p + x.length); }
    const t = performance.now(); const r = await checker.check(y, [c.words.map((text, i) => ({ ordinal: first + i, text }))]); ms += performance.now() - t; seconds += y.length / 16000;
    row[tag] = r.map((w) => [w.letters, w.sounds, w.heard]);
    if (tag === 'ok') previous = x;
  }
  rows.push(row); if (rows.length <= 4) console.log(c.name, c.expected, '<-', c.said, JSON.stringify(row.bad.map((v) => v.slice(0, 2).map((z) => +z.toFixed(1)))), row.bad[4]?.[2]);
}
writeFileSync(out, JSON.stringify(rows)); console.log(rows.length, 'cases,', (ms / 1000 / seconds).toFixed(3), 'x real time (WASM, 2 threads)');
