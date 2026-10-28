import fs from 'node:fs';
import path from 'node:path';
import { QuranTranscriptAligner, orthographicForms } from '../../packages/recitation-core/src/recitation-alignment.ts';
import { RecitationReferenceWindow } from '../../packages/recitation-core/src/recitation-reference.ts';
import { VERSE_WORD_COUNTS } from '../../packages/recitation-core/src/quran-word-index.js';

const args = process.argv.slice(2);
const option = (name) => args[args.indexOf(name) + 1];
if (!args.includes('--report') || !args.includes('--fixtures')) throw new Error('Use --report <benchmark.json> --fixtures <manifest.json> [--output <evaluation.json>]');
const report = JSON.parse(fs.readFileSync(option('--report'), 'utf8'));
const fixtures = JSON.parse(fs.readFileSync(option('--fixtures'), 'utf8')).fixtures;
const words = JSON.parse(fs.readFileSync(new URL('../../packages/quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8')).words;
const knownWords = new Set(words.flatMap(word => [...orthographicForms(word)]));
const scenarios = report.scenarios.map(run => {
  const fixture = fixtures.find(item => item.id === run.name);
  if (!fixture) throw new Error('No reference labels for ' + run.name);
  const expected = fixture.expectedWordKeys ?? fixture.verseIds.flatMap(verse => Array.from({ length: VERSE_WORD_COUNTS[fixture.chapterId - 1][verse - 1] }, (_, i) => `${fixture.chapterId}:${verse}:${i + 1}`));
  if (!expected?.length) throw new Error('Missing reference range for ' + run.name);
  const spoken = new Set(fixture.spokenWordKeys ?? expected);
  const reference = new RecitationReferenceWindow(words, expected[0]);
  const aligner = new QuranTranscriptAligner(reference.take(null), { continuePastIssues: true, knownWords });
  const issues = new Map();
  for (const result of run.results) {
    const snapshot = aligner.update({ utteranceId: `${run.name}:${result.utteranceId}`, text: result.text, isFinal: result.isFinal });
    for (const issue of snapshot.issues) issues.set(issue.wordKey, issue);
  }
  const end = aligner.getSnapshot();
  const confirmed = new Set(end.confirmedWordKeys);
  const falseConfirmedWordKeys = [...confirmed].filter(key => !spoken.has(key));
  const missedSpokenWordKeys = [...spoken].filter(key => !confirmed.has(key));
  return { name: run.name, referenceWords: expected.length, spokenUniqueWords: spoken.size,
    confirmedWords: confirmed.size, correctConfirmedWords: confirmed.size - falseConfirmedWordKeys.length,
    falseConfirmedWordKeys, missedSpokenWordKeys,
    unresolvedIssues: [...issues.values()].filter(issue => !confirmed.has(issue.wordKey)),
    firstTextAudioSeconds: run.firstTextAudioSeconds, firstFinalAudioSeconds: run.firstFinalAudioSeconds,
    processingCpuMs: run.processingCpuMs, processingWallMs: run.processingWallMs, decodeCount: run.decodeCount,
    rawTranscriptCoverage: run.coverage };
});
const result = { workerSha256: report.workerSha256 ?? null, packVersion: report.packVersion ?? null, note: 'Canonical tracking replay, not human-rated pronunciation accuracy. Timing is offline benchmark work, not browser latency. Recording labels derived from the visible passage require acoustic review.', scenarios };
if (args.includes('--output')) {
  const file = path.resolve(option('--output')); fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
}
console.log(JSON.stringify(result, null, 2));
