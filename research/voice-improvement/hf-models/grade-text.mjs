// Grades plain transcripts with the app's own vowel check (tashkeel.ts): the current engine's, plus each model's.
// Usage: node grade-text.mjs <repo root> <clips dir>  -> text-grades.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [root, dir] = process.argv.slice(2);
const { gradeTashkeel } = await import(pathToFileURL(root + '/packages/recitation-core/src/tashkeel.ts'));
const cases = JSON.parse(readFileSync(dir + '/run.json', 'utf8')).concat(JSON.parse(readFileSync(dir + '/same.json', 'utf8')).slice(0, 150));
const texts = { current: (n) => { const f = `${dir}/out-${n}.json`; return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).scenarios[0].finalText : null; } };
for (const e of ['align', 'v6', 'ours']) { const f = `${dir}/scores-${e}.json`; if (!existsSync(f)) continue; const m = new Map(JSON.parse(readFileSync(f, 'utf8')).rows.flatMap((r) => [[r.name, r.bad_text], [r.name + '-ok', r.ok_text]])); texts[e] = (n) => m.get(n)?.replace(/▁/g, ' ') ?? null; }
const out = {};
for (const [e, get] of Object.entries(texts)) { out[e] = {}; for (const c of cases) for (const n of [c.name, c.name + '-ok']) {
  const t = get(n); if (t == null) continue;
  const g = gradeTashkeel(c.words.map((w, i) => ({ key: 'w' + i, text: w })), t);
  out[e][n] = c.words.map((_, i) => { const r = g.find((x) => x.wordKey === 'w' + i); return !r ? null : r.gradedLetters ? (r.diffs.length ? 1 : 0) : -1; }); // null = word not heard, -1 = heard without vowels
} }
writeFileSync(dir + '/text-grades.json', JSON.stringify(out)); console.log(Object.entries(out).map(([k, v]) => k + ' ' + Object.keys(v).length).join(', '));
