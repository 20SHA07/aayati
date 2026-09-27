// Regenerates the JSONL conformance fixtures replayed by the Dart port:
//   node --experimental-strip-types test/record-conformance.mjs
// 1. Re-runs the three core suites with the method-call hook active.
// 2. Appends functions.jsonl — input/output pairs for the exported pure
//    functions, sampled deterministically from the real Quran reference.
import { appendFileSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const testDir = fileURLToPath(new URL('.', import.meta.url));
const pkgDir = join(testDir, '..');
const outDir = join(pkgDir, 'fixtures', 'conformance');

// The web session suites exercise the moved session/journal code through the
// apps/web re-export shims, which log every pure-function call.
const suites = [
  'test-recitation-alignment.mjs', 'test-recitation-locator.mjs',
  'test-recitation-recorded-transcripts.mjs', 'test-recitation-reference.mjs',
  '../../apps/web/scripts/test-reader-session.mjs',
  '../../apps/web/scripts/test-recitation-sessions.mjs',
  '../../apps/web/scripts/test-review-management.mjs',
  '../../apps/web/scripts/test-practice-tools.mjs',
  '../../apps/web/scripts/test-reader-practice.mjs',
];
const run = spawnSync(process.execPath, [
  '--experimental-strip-types',
  '--import', './test/conformance-hook.mjs',
  '--test', ...suites.map((s) => s.startsWith('test-') ? `test/${s}` : s),
], { cwd: pkgDir, stdio: 'inherit' });
if (run.status !== 0) process.exit(run.status);

const alignment = await import('../src/recitation-alignment.ts');
const reference = await import('../src/recitation-reference.ts');

const words = JSON.parse(readFileSync(join(pkgDir, '../quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
const outFile = join(outDir, 'functions.jsonl');
writeFileSync(outFile, '');

const emit = (name, args, result) =>
  appendFileSync(outFile, JSON.stringify({ function: name, args, result }) + '\n');

// Deterministic sample of real reference words plus hand-picked edge cases.
const step = Math.floor(words.length / 2000);
for (let i = 0; i < words.length; i += step) emit('normalizeArabic', [words[i]], alignment.normalizeArabic(words[i]));
for (let i = 0; i < words.length; i += step) {
  emit('orthographicForms', [words[i]], [...alignment.orthographicForms(words[i])]);
  emit('referenceWordKey', [{ chapterId: (i % 114) + 1, verseId: (i % 20) + 1, position: (i % 30) + 1 }],
    alignment.referenceWordKey({ chapterId: (i % 114) + 1, verseId: (i % 20) + 1, position: (i % 30) + 1 }));
}
const edgeCases = [
  'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ', 'الرَّحْمَٰنِ', 'الْعَالَمِينَ',
  'ٱلَّذِينَ', 'أَنْعَمْتَ', 'صِرَٰطَ', 'إِيَّاكَ', 'وَإِيَّاكَ',
  'مدينة', 'شَجَرَةً', 'ٱلشَّجَرَةِ', 'نُوحِيهَا', 'كِتَٰبٌ', 'أَكَٰدِيرَ',
  'يَٰٓأَيُّهَا', 'ٱلۡقَىٰطِعِينَ', 'رَءُوفٞ', 'السَّمَٰوَٰتِ',
  'ﷲ', 'ﷺ', 'ABC abc 123', 'الله الله', 'ٱ', '', 'ة ه', 'ى ي',
];
for (const text of edgeCases) {
  emit('normalizeArabic', [text], alignment.normalizeArabic(text));
  emit('orthographicForms', [text], [...alignment.orthographicForms(text)]);
}
const wordKeys = ['1:1:1', '1:1:4', '2:2:3', '9:1:1', '36:1:1', '112:4:1', '114:6:3', '78:1:1'];
for (const key of wordKeys) emit('referenceOrdinal', [key], reference.referenceOrdinal(key));

// Fixtures are gzipped (.jsonl.gz) — the Dart test reads them via gzip.
for (const name of readdirSync(outDir)) {
  if (!name.endsWith('.jsonl')) continue;
  const path = join(outDir, name);
  writeFileSync(`${path}.gz`, gzipSync(readFileSync(path), { level: 9 }));
  unlinkSync(path);
}

console.log('fixtures written to', outDir);
