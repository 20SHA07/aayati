import { readFileSync, writeFileSync } from 'node:fs';
import { normalizeArabic } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-alignment.ts';
import { referenceOrdinal } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-reference.ts';
const root = 'C:/Users/shaha/Quran-app-build/';
const reference = JSON.parse(readFileSync(root + 'packages/quran-data/assets/quran-reference-v1.json', 'utf8')).words;
const manifest = JSON.parse(readFileSync(root + 'packages/voice-pack/build/follow-eval/manifest.json', 'utf8')).filter((c) => c.speed === 1);
const groups = new Map();
for (const clip of manifest) {
  const o = referenceOrdinal(clip.start);
  clip.words.forEach((w, i) => {
    const raw = reference[o + i].replace(/ـ/g, '');
    const bare = normalizeArabic(raw);
    if (bare.length < 3) return;
    const start = i === 0 ? 0 : clip.words[i - 1].end;
    if (w.end - start < 0.25 || w.end - start > 2.5) return;
    const list = groups.get(bare) ?? []; list.push({ clip: clip.name, reciter: clip.reciter, i, raw, start, end: w.end }); groups.set(bare, list);
  });
}
const pairs = [];
for (const [bare, list] of groups) {
  const forms = new Map(); for (const e of list) { const l = forms.get(e.raw) ?? []; l.push(e); forms.set(e.raw, l); }
  if (forms.size < 2) continue;
  pairs.push({ bare, forms: [...forms].map(([raw, l]) => ({ raw, n: l.length, example: l[0] })) });
}
writeFileSync(process.argv[2], JSON.stringify(pairs));
console.log('skeletons with 2+ vowelings:', pairs.length, 'of', groups.size);
for (const p of pairs.slice(0, 12)) console.log(p.bare, p.forms.map((f) => f.raw + ' x' + f.n).join(' | '));
