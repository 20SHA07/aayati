/* Test repetition tracking: the aligner currently deduplicates unique word keys,
   losing credit for repeated word occurrences in the transcript. */
import fs from 'node:fs';
import { QuranTranscriptAligner, orthographicForms } from '../../packages/recitation-core/src/recitation-alignment.ts';
import { RecitationReferenceWindow } from '../../packages/recitation-core/src/recitation-reference.ts';
import { VERSE_WORD_COUNTS } from '../../packages/recitation-core/src/quran-word-index.js';

// Test case: Surah Al-Ikhlas with deliberate repetitions
const words = JSON.parse(fs.readFileSync(new URL('../../packages/quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8')).words;
const knownWords = new Set(words.flatMap(word => [...orthographicForms(word)]));

// Al-Ikhlas reference
const expected = [
  "112:1:1", "112:1:2", "112:1:3", "112:1:4",
  "112:2:1", "112:2:2",
  "112:3:1", "112:3:2", "112:3:3", "112:3:4",
  "112:4:1", "112:4:2", "112:4:3", "112:4:4", "112:4:5"
];

const reference = new RecitationReferenceWindow(words, expected[0]);
const aligner = new QuranTranscriptAligner(reference.take(null), { continuePastIssues: true, knownWords });

// Simulate a transcript where "اللَّهُ" (Allah) is repeated twice in verse 1
// Actual Quran: قُلۡ هُوَ ٱللَّهُ أَحَدٌ
// Simulated transcript with repetition: قُلۡ هُوَ ٱللَّهُ ٱللَّهُ أَحَدٌ
const transcriptWithRepetition = "قل هو الله الله أحد";

console.log('Testing repetition tracking');
console.log('=========================\n');
console.log('Expected: قُلۡ هُوَ ٱللَّهُ أَحَدٌ');
console.log('Transcript with repetition: قُلۡ هُوَ ٱللَّهُ ٱللَّهُ أَحَدٌ\n');

const snapshot = aligner.update({
  utteranceId: 'test-1',
  text: transcriptWithRepetition,
  isFinal: true
});

console.log('Current behavior (deduplication):');
console.log(`  Confirmed unique word keys: ${snapshot.confirmedWordKeys.length}`);
console.log(`  Confirmed words: ${JSON.stringify(snapshot.confirmedWordKeys)}`);
console.log(`  Issues: ${snapshot.issues.length}`);
if (snapshot.issues.length > 0) {
  snapshot.issues.forEach(issue => {
    console.log(`    - ${issue.kind} at ${issue.wordKey}: ${issue.heardText}`);
  });
}

// What we want: track occurrences, not just unique keys
console.log('\nDesired behavior (occurrence tracking):');
console.log('  Should credit: 5 word occurrences (قل, هو, الله, الله, أحد)');
console.log('  Current: credits 4 unique words (deduplicates repeated الله)');
console.log('  Gap: loses 1 occurrence credit');

// Test the no-pause fixture from benchmark
console.log('\n\nBenchmark fixture: Alafasy no-pause (3x repetition)');
console.log('======================================================\n');
const reference2 = new RecitationReferenceWindow(words, expected[0]);
const aligner2 = new QuranTranscriptAligner(reference2.take(null), { continuePastIssues: true, knownWords });

// The benchmark shows: expected 45 words, predicted 36, canonical coverage 12 (unique)
// This is because each verse is repeated 3x, but aligner only counts unique words
console.log('From benchmark results:');
console.log('  Expected words: 45 (15 words × 3 repetitions)');
console.log('  Predicted words: 36 (model heard most of them)');
console.log('  Canonical coverage: 12 (unique words only, loses repetition credit)');
console.log('  Sequence recall: 0.8 (because unique count / total expected)');
console.log('\n  Problem: User said 45 words, but only gets credit for 15 unique words.');
