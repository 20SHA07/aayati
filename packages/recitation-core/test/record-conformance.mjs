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
  'test-tajweed.mjs', 'test-tashkeel.mjs',
];
const run = spawnSync(process.execPath, [
  '--experimental-strip-types',
  '--import', './test/conformance-hook.mjs',
  '--test', ...suites.map((s) => s.startsWith('test-') ? `test/${s}` : s),
], { cwd: pkgDir, stdio: 'inherit' });
if (run.status !== 0) process.exit(run.status);

const alignment = await import('../src/recitation-alignment.ts');
const reference = await import('../src/recitation-reference.ts');
const tajweed = await import('../src/tajweed.ts');
const tashkeel = await import('../src/tashkeel.ts');

const words = JSON.parse(readFileSync(join(pkgDir, '../quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
const tajweedWords = JSON.parse(readFileSync(join(pkgDir, '../quran-data/assets/tajweed-v1.json'), 'utf8')).words;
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
  'ٱلضُّعَفَٰٓؤُاْ', 'بُرَءَٰٓؤُاْ', 'بَلَٰٓؤٞاْ', 'ٱلۡمَلَؤُاْ', 'يَبۡدَؤُاْ', 'ٱمۡرُؤٌاْ', 'لُؤۡلُؤٗا',
  // Final alifs that are silent when reading on (and أَنَا۠, which keeps its alif).
  'يَعۡفُوَاْ', 'أَنَا۠', 'وَأَنَا۠', 'ثَمُودَاْ', 'لِّتَتۡلُوَاْ', 'نَّدۡعُوَاْ', 'لَّٰكِنَّا۠', 'وَثَمُودَاْ', 'أَتۡلُوَاْ', 'لِّيَرۡبُوَاْ', 'ٱلظُّنُونَا۠', 'ٱلرَّسُولَا۠', 'ٱلسَّبِيلَا۠', 'فَأَنَا۠', 'لِّيَبۡلُوَاْ', 'وَنَبۡلُوَاْ', 'سَلَٰسِلَاْ', 'قَوَارِيرَا۠', 'قَوَارِيرَاْ',
];
for (const text of edgeCases) {
  emit('normalizeArabic', [text], alignment.normalizeArabic(text));
  emit('orthographicForms', [text], [...alignment.orthographicForms(text)]);
}
const wordKeys = ['1:1:1', '1:1:4', '2:2:3', '9:1:1', '36:1:1', '112:4:1', '114:6:3', '78:1:1'];
for (const key of wordKeys) emit('referenceOrdinal', [key], reference.referenceOrdinal(key));

// Tajweed quiz functions. Randomness-taking calls record their draw stream as
// a trailing arg, like the createSpotTestBag shim, so the Dart replay can feed
// identical values. The full tajweed words map is recorded as a placeholder —
// the Dart test loads the same asset from disk.
let tajweedRandomState = 0x2545f491;
const tajweedRandom = () => {
  tajweedRandomState = (Math.imul(tajweedRandomState, 1664525) + 1013904223) >>> 0;
  return tajweedRandomState / 0x100000000;
};
const markedValues = Object.values(tajweedWords);
const markedStep = Math.floor(markedValues.length / 300);
for (let i = 0; i < markedValues.length; i += markedStep) {
  emit('quizRule', [markedValues[i].match(/\[([a-z_0-9-]+):/)?.[1] ?? null], tajweed.quizRule(markedValues[i].match(/\[([a-z_0-9-]+):/)?.[1] ?? null));
  emit('tajweedRulesIn', [markedValues[i]], tajweed.tajweedRulesIn(markedValues[i]));
}
for (const marked of ['', 'abc', '[', '[unclosed', '[a:b]c[d', '[[a:b]]', '[a:b][a:c]', '[madda_obligatory_monfasel:ـٰ]x']) {
  emit('tajweedRulesIn', [marked], tajweed.tajweedRulesIn(marked));
}
for (const rule of [null, 'madda_obligatory_monfasel', 'madda_obligatory_mottasel', 'custom_alef_maksora', 'izhar', 'qalaqah', 'nonsense']) {
  emit('quizRule', [rule], tajweed.quizRule(rule));
}
for (const scope of [
  { family: 'all', chapterId: 112 }, { family: 'madd', chapterId: 1 }, { family: 'nun-sakinah', chapterId: 114 },
]) {
  emit('tajweedQuestionCandidates', [{ '@tajweedAsset': 'tajweed-v1.json' }, scope],
    tajweed.tajweedQuestionCandidates(tajweedWords, scope));
}
for (const scope of [{ family: 'all', chapterId: 112 }, { family: 'madd', chapterId: 1 }]) {
  emit('tajweedDrillCandidates', [{ '@tajweedAsset': 'tajweed-v1.json' }, scope],
    tajweed.tajweedDrillCandidates(tajweedWords, scope));
}
const sampleCandidates = tajweed.tajweedQuestionCandidates(tajweedWords, { family: 'all', chapterId: 112 });
{
  const draws = [];
  const result = tajweed.createTajweedQuestionBag(sampleCandidates, 40, () => { const v = tajweedRandom(); draws.push(v); return v; });
  emit('createTajweedQuestionBag', [sampleCandidates, 40, draws], result);
}
const quizAyah = [
  { key: '112:4:1', marked: 'وَلَمۡ' },
  { key: '112:4:2', marked: 'يَك[idgham_wo_ghunnah:ُن]' },
  { key: '112:4:3', marked: '[idgham_wo_ghunnah:ل]َّهُ[madda_normal:ۥ]' },
  { key: '112:4:4', marked: 'كُفُوًا' },
  { key: '112:4:5', marked: 'أَحَ[qalaqah:د]ُۢ' },
];
for (const id of ['identify:112:4:2:1', 'identify:112:4:5:1', 'find:112:4:idgham_wo_ghunnah', 'find:112:4:qalaqah']) {
  const draws = [];
  try {
    const question = tajweed.buildTajweedQuestion(id, quizAyah, () => { const v = tajweedRandom(); draws.push(v); return v; });
    emit('buildTajweedQuestion', [id, quizAyah, draws], question);
    emit('checkTajweedAnswer', [question, question.kind === 'identify' ? question.answer : question.answer.slice(0, 1)],
      tajweed.checkTajweedAnswer(question, question.kind === 'identify' ? question.answer : question.answer.slice(0, 1)));
    emit('checkTajweedAnswer', [question, question.kind === 'identify' ? 'ikhafa' : []],
      tajweed.checkTajweedAnswer(question, question.kind === 'identify' ? 'ikhafa' : []));
  } catch (error) { emit('buildTajweedQuestion', [id, quizAyah, draws], { '@throws': String(error) }); }
}
{
  let scores = {};
  scores = tajweed.recordTajweedResult(scores, 'qalaqah', true, '2026-01-01T00:00:00Z');
  emit('recordTajweedResult', [{}, 'qalaqah', true, '2026-01-01T00:00:00Z'], scores);
  const next = tajweed.recordTajweedResult(scores, 'qalaqah', false, '2026-01-02T00:00:00Z');
  emit('recordTajweedResult', [scores, 'qalaqah', false, '2026-01-02T00:00:00Z'], next);
  emit('tajweedAccuracy', [next, 'articulation'], tajweed.tajweedAccuracy(next, 'articulation'));
  emit('tajweedAccuracy', [next, 'all'], tajweed.tajweedAccuracy(next, 'all'));
  emit('validTajweedScores', [next], tajweed.validTajweedScores(next));
  const badScores = { qalaqah: { asked: 1, correct: 2, updatedAt: 'x' } };
  emit('validTajweedScores', [badScores], tajweed.validTajweedScores(badScores));
  const scope = { family: 'madd', chapterId: 112 };
  emit('tajweedScopeKey', [scope], tajweed.tajweedScopeKey(scope));
  emit('validTajweedScope', [scope], tajweed.validTajweedScope(scope));
  emit('validTajweedScope', [{ family: 'nope', chapterId: null }], tajweed.validTajweedScope({ family: 'nope', chapterId: null }));
  emit('validTajweedBag', [['identify:1:1:1:0', 'find:1:1:ikhafa'], ['identify:1:1:1:0']],
    tajweed.validTajweedBag(['identify:1:1:1:0', 'find:1:1:ikhafa'], new Set(['identify:1:1:1:0'])));
}

// Tashkeel grading: deterministic pairs over real reference words, graded
// against their own text (clean), an unmarked transcript (no evidence), and a
// vowel-flipped transcript (flagged). Plus crafted edge cases.
const tashkeelStep = Math.floor(words.length / 400);
for (let i = 0; i < words.length; i += tashkeelStep) {
  const word = words[i];
  emit('decomposeWord', [word], tashkeel.decomposeWord(word));
  const key = `1:1:${i + 1}`;
  emit('gradeTashkeel', [[{ key, text: word }], word], tashkeel.gradeTashkeel([{ key, text: word }], word));
  emit('gradeTashkeel', [[{ key, text: word }], alignment.normalizeArabic(word)],
    tashkeel.gradeTashkeel([{ key, text: word }], alignment.normalizeArabic(word)));
}
const basmalaWords = [
  { key: '1:1:1', text: 'بِسْمِ' }, { key: '1:1:2', text: 'اللَّهِ' },
  { key: '1:1:3', text: 'الرَّحْمَٰنِ' }, { key: '1:1:4', text: 'الرَّحِيمِ' },
];
const tashkeelCases = [
  { words: basmalaWords, heard: 'بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ' },
  { words: basmalaWords, heard: 'بسم الله الرحمن الرحيم' },
  { words: basmalaWords, heard: 'بِسْمَ اللَّهَ الرَّحْمَنِ الرَّحِيمِ' },
  { words: basmalaWords, heard: 'الرَّحِيمِ بِسْمِ' },
  { words: basmalaWords, heard: '' },
  { words: [{ key: '1:2:4', text: 'ٱلْعَٰلَمِينَ' }], heard: 'الْعَالَمِينَ' },
  { words: [{ key: '112:4:4', text: 'كُفُوًا' }], heard: 'كُفُواً' },
];
for (const { words: caseWords, heard } of tashkeelCases) {
  const reports = tashkeel.gradeTashkeel(caseWords, heard);
  emit('gradeTashkeel', [caseWords, heard], reports);
  for (const report of reports) emit('describeTashkeelDiffs', [report], tashkeel.describeTashkeelDiffs(report));
}
for (const text of edgeCases) emit('decomposeWord', [text], tashkeel.decomposeWord(text));

// Fixtures are gzipped (.jsonl.gz) — the Dart test reads them via gzip.
for (const name of readdirSync(outDir)) {
  if (!name.endsWith('.jsonl')) continue;
  const path = join(outDir, name);
  writeFileSync(`${path}.gz`, gzipSync(readFileSync(path), { level: 9 }));
  unlinkSync(path);
}

console.log('fixtures written to', outDir);
