import { readFileSync } from 'node:fs';
import { gradeTashkeel } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/tashkeel.ts';
import { referenceOrdinal } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-reference.ts';
const dir = process.argv[2];
const reference = JSON.parse(readFileSync('C:/Users/shaha/Quran-app-build/packages/quran-data/assets/quran-reference-v1.json', 'utf8')).words;
const cases = JSON.parse(readFileSync(dir + '/cases_run.json', 'utf8'));
import { existsSync } from 'node:fs';
const finals = new Map(); for (const c of cases) for (const n of [c.name, c.name + '-ok']) { const f = dir + '/out-' + n + '.json'; if (existsSync(f)) finals.set(n, JSON.parse(readFileSync(f, 'utf8')).scenarios[0].finalText); }
let caught = 0, graded = 0, total = 0, falseWords = 0, okWords = 0, missing = 0; const rows = [];
for (const c of cases) {
  const o = referenceOrdinal(c.start); const words = Array.from({ length: 8 }, (_, i) => ({ key: 'w' + i, text: reference[o + i].replace(/ـ/g, '') }));
  const bad = finals.get(c.name), ok = finals.get(c.name + '-ok'); if (bad == null || ok == null) { missing++; continue; }
  const rb = gradeTashkeel(words, bad), ro = gradeTashkeel(words, ok);
  const slot = rb.find((r) => r.wordKey === 'w' + c.slot);
  total++; if (slot && slot.gradedLetters > 0) graded++; if (slot && slot.diffs.length) caught++;
  okWords += ro.filter((r) => r.gradedLetters > 0).length; falseWords += ro.filter((r) => r.diffs.length).length;
  rows.push(`${c.name} ${c.expected} <- ${c.said}: ${slot ? (slot.diffs.length ? 'CAUGHT' : slot.gradedLetters ? 'graded-no-diff' : 'ungraded') : 'not-found'} | ok-clip flags ${ro.filter((r) => r.diffs.length).length}`);
}
console.log(rows.join('\n')); console.log(`vowel mistakes: caught ${caught}/${total}, slot word had vowel evidence ${graded}/${total}; control clips: ${falseWords} wrong flags over ${okWords} graded words; missing ${missing}`);
