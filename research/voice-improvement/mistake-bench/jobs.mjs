import { readFileSync, writeFileSync } from 'node:fs';
import { normalizeArabic } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-alignment.ts';
import { referenceOrdinal } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-reference.ts';
const root = 'C:/Users/shaha/Quran-app-build/';
const reference = JSON.parse(readFileSync(root + 'packages/quran-data/assets/quran-reference-v1.json', 'utf8')).words;
const manifest = JSON.parse(readFileSync(root + 'packages/voice-pack/build/follow-eval/manifest.json', 'utf8'));
const bareVocabulary = [...new Map(reference.map((w) => [normalizeArabic(w), w])).entries()];
function distance(x, y, limit) { if (Math.abs(x.length - y.length) > limit) return limit + 1; let p = Array.from({ length: y.length + 1 }, (_, j) => j); for (let i = 1; i <= x.length; i++) { const r = [i]; for (let j = 1; j <= y.length; j++) r.push(Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))); p = r; } return p[y.length]; }
function nearWord(word) { const bare = normalizeArabic(word); if (bare.length < 4) return null; let best = null, bd = 3; for (const [c, t] of bareVocabulary) { if (c === bare || c.length < 3) continue; const d = distance(bare, c, 2); if (d < bd || (d === bd && best && c < best[0])) { bd = d; best = [c, t]; } } return best ? best[1] : null; }
const out = [];
for (const clip of manifest.filter((c) => c.speed === 1)) {
  const o = referenceOrdinal(clip.start);
  const words = clip.words.map((w, i) => ({ key: w.key, end: w.end, text: normalizeArabic(reference[o + i]), swap: normalizeArabic(reference[(o + i + 211) % reference.length]), near: (() => { const n = nearWord(reference[o + i]); return n ? normalizeArabic(n) : null; })() }));
  out.push({ name: clip.name, wav: root + 'packages/voice-pack/build/follow-eval/' + clip.name + '.wav', words });
}
writeFileSync(process.argv[2], JSON.stringify(out));
console.log(out.length, 'clips', out.reduce((a, c) => a + c.words.length, 0), 'words');
