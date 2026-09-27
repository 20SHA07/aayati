// Run: node --experimental-strip-types --test scripts/test-recitation-alignment.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { findPage } from 'quran-meta/hafs';
import { QuranTranscriptAligner, normalizeArabic, referenceWordKey } from '../src/recitation-alignment.ts';
import { VERSE_WORD_COUNTS } from '../src/quran-word-index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
function pageWords(page) {
  return JSON.parse(readFileSync(join(root, '..', 'quran-data', 'assets', 'quran-pages-v1', `${page}.json`), 'utf8')).words.filter((word) => word.charType === 'word');
}
function verse(chapter, number) {
  let page = findPage(chapter, number);
  const result = [];
  while (page <= 604) {
    const words = pageWords(page);
    result.push(...words.filter((word) => word.chapterId === chapter && word.verseId === number));
    if (words.some((word) => word.chapterId > chapter || (word.chapterId === chapter && word.verseId > number))) break;
    page += 1;
  }
  assert.ok(result.length, `Missing verified verse fixture ${chapter}:${number}`);
  return result;
}
const opening = () => verse(1, 1);
const allFatihah = () => pageWords(1);
const keys = (words) => words.map(referenceWordKey);
const update = (aligner, text, isFinal = false, utteranceId = 'u1') => aligner.update({ text, isFinal, utteranceId });

test('silence, foreign text, and Arabic nonmatching speech never advance', () => {
  const aligner = new QuranTranscriptAligner(opening());
  for (const text of ['', '   ', '[BLANK_AUDIO]', 'Thank you', '١٢٣', 'شكرا على المشاهدة']) {
    const result = update(aligner, text);
    assert.deepEqual(result.confirmedWordKeys, []);
    assert.deepEqual(result.tentativeWordKeys, []);
    assert.equal(result.activeWordKey, text === 'شكرا على المشاهدة' ? keys(opening())[0] : null);
    assert.equal(result.nextWordKey, keys(opening())[0]);
  }
});

test('identical partials and duplicate finals do not consume the next word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const expected = update(aligner, 'بسم الله');
  for (let repeat = 0; repeat < 50; repeat += 1) assert.deepEqual(update(aligner, 'بسم الله'), expected);
  assert.deepEqual(expected.confirmedWordKeys, []);
  assert.deepEqual(expected.tentativeWordKeys, keys(opening().slice(0, 2)));
  const final = update(aligner, 'بسم الله', true);
  for (let repeat = 0; repeat < 50; repeat += 1) assert.deepEqual(update(aligner, 'بسم الله', true), final);
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', true), final, 'A late revised final must not reopen an already final utterance');
});

test('a corrected final replaces speculative partial words rather than accumulating them', () => {
  const aligner = new QuranTranscriptAligner(opening());
  assert.equal(update(aligner, 'بسم الله الرحمن الرحيم').tentativeWordKeys.length, 4);
  const correction = update(aligner, 'بسم الله', true);
  assert.deepEqual(correction.confirmedWordKeys, keys(opening().slice(0, 2)));
  assert.deepEqual(correction.tentativeWordKeys, []);
  assert.equal(correction.nextWordKey, keys(opening())[2]);
});

test('an empty final does not confirm an earlier speculative partial', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم الله الرحمن');
  assert.deepEqual(update(aligner, '', true).confirmedWordKeys, []);
});

test('cumulative partial growth gives immediate tentative positions; only finals confirm', () => {
  const aligner = new QuranTranscriptAligner(opening());
  assert.deepEqual(update(aligner, 'بسم').tentativeWordKeys, keys(opening().slice(0, 1)));
  const partial = update(aligner, 'بسم الله الرحمن');
  assert.deepEqual(partial.tentativeWordKeys, keys(opening().slice(0, 3)));
  assert.equal(partial.activeWordKey, '1:1:3');
  const final = update(aligner, 'بسم الله الرحمن الرحيم', true);
  assert.deepEqual(final.confirmedWordKeys, keys(opening()));
  assert.equal(final.activeWordKey, '1:1:4');
});

test('an incomplete last word is active but never counted as a whole word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const partial = update(aligner, 'بسم الله الرح');
  assert.equal(partial.partialWordKey, '1:1:3');
  assert.equal(partial.activeWordKey, '1:1:3');
  assert.deepEqual(partial.tentativeWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(partial.uncertain, true);
  const final = update(aligner, 'بسم الله الرح', true);
  assert.deepEqual(final.confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(final.partialWordKey, null);
});

test('stuttering a word does not falsely consume a different following word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const result = update(aligner, 'بسم بسم الله الله الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, keys(opening()));
  assert.deepEqual(result.skippedWordKeys, []);
});

test('genuinely adjacent repeated Quran words require separate transcript evidence', () => {
  const words = verse(23, 36); // هَيْهَاتَ هَيْهَاتَ لِمَا تُوعَدُونَ
  const aligner = new QuranTranscriptAligner(words);
  const first = update(aligner, 'هيهات');
  assert.deepEqual(first.tentativeWordKeys, keys(words.slice(0, 1)));
  assert.deepEqual(update(aligner, 'هيهات'), first);
  update(aligner, 'هيهات', true);
  const second = update(aligner, 'هيهات', true, 'u2');
  assert.deepEqual(second.confirmedWordKeys, keys(words.slice(0, 2)));
  assert.equal(second.activeWordKey, keys(words)[1]);
});

test('a repeated phrase after a pause reuses nearby confirmed words', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  const first = update(aligner, 'بسم الله الرحمن الرحيم', true);
  const repeated = update(aligner, 'بسم الله الرحمن الرحيم', true, 'u2');
  assert.deepEqual(repeated.confirmedWordKeys, first.confirmedWordKeys);
  assert.equal(repeated.nextWordKey, '1:2:1');
});

test('later repeated phrases identify only the first missing word and never earn credit', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  const result = update(aligner, 'الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, []);
  assert.deepEqual(result.skippedWordKeys, ['1:1:1']);
  assert.equal(result.blockedWordKey, '1:1:1');
  assert.equal(result.activeWordKey, '1:1:1');
  assert.equal(result.nextWordKey, '1:1:1');
  assert.equal(result.confirmedWordKeys.includes('1:3:1'), false);
  const distant = new QuranTranscriptAligner(allFatihah());
  assert.deepEqual(update(distant, 'اياك نعبد واياك نستعين', true).confirmedWordKeys, []);
});

test('a later exact anchor holds all progress at the missing word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const result = update(aligner, 'بسم الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(result.skippedWordKeys, ['1:1:2']);
  assert.equal(result.blockedWordKey, '1:1:2');
  assert.equal(result.activeWordKey, '1:1:2');
  assert.equal(result.nextWordKey, '1:1:2');
  assert.equal(result.uncertain, true);
});

test('a common isolated word cannot jump over a missing word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const result = update(aligner, 'بسم الرحمن', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(result.skippedWordKeys, []);
});

test('maxSkipWords zero disables omission classification but still holds sequential progress', () => {
  const aligner = new QuranTranscriptAligner(opening(), { maxSkipWords: 0 });
  const held = update(aligner, 'بسم الرحمن الرحيم', true);
  assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
  assert.equal(held.blockedWordKey, null);
  assert.equal(held.nextWordKey, '1:1:2');
  const corrected = update(aligner, 'الله الرحمن الرحيم', true, 'u2');
  assert.deepEqual(corrected.confirmedWordKeys, keys(opening()));
});

test('a cumulative correction can repair a partial omission without retaining discarded words', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const omitted = update(aligner, 'بسم الرحمن الرحيم');
  assert.equal(omitted.blockedWordKey, '1:1:2');
  assert.deepEqual(omitted.tentativeWordKeys, ['1:1:1']);
  const result = update(aligner, 'بسم الله الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, keys(opening()));
  assert.deepEqual(result.skippedWordKeys, []);
});

test('a later explicit correction repairs only the skipped canonical word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم الرحمن الرحيم', true);
  const corrected = update(aligner, 'الله', true, 'u2');
  assert.deepEqual(corrected.confirmedWordKeys, keys(opening().slice(0, 2)));
  assert.deepEqual(corrected.skippedWordKeys, []);
  assert.equal(corrected.blockedWordKey, null);
  assert.equal(corrected.activeWordKey, '1:1:2');
  assert.equal(corrected.nextWordKey, '1:1:3');
  assert.deepEqual(update(aligner, 'الرحمن الرحيم', true, 'u3').confirmedWordKeys, keys(opening()));
});

test('a missing word repeated later in the same hypothesis cannot unlock the gap', () => {
  const words = verse(1, 7);
  const aligner = new QuranTranscriptAligner(words);
  const held = update(aligner, 'صراط الذين أنعمت غير المغضوب عليهم ولا الضالين', true);
  assert.deepEqual(held.confirmedWordKeys, keys(words.slice(0, 3)));
  assert.equal(held.blockedWordKey, '1:7:4');
  assert.equal(held.nextWordKey, '1:7:4');
  assert.equal(held.confirmedWordKeys.includes('1:7:7'), false);
  const repaired = update(aligner, 'عليهم غير المغضوب عليهم ولا الضالين', true, 'repair');
  assert.deepEqual(repaired.confirmedWordKeys, keys(words));
  assert.equal(repaired.blockedWordKey, null);
});

test('an appended restart cannot reuse later words after the first omission in one hypothesis', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم الرحمن الرحيم بسم الله الرحمن الرحيم', true);
  assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
  assert.equal(held.blockedWordKey, '1:1:2');
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', true, 'retry').confirmedWordKeys, keys(opening()));
});

test('several omissions hold only the earliest unresolved word and discard everything after it', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  const first = update(aligner, 'بسم الرحمن الرحيم الحمد رب العالمين', true);
  assert.deepEqual(first.confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(first.skippedWordKeys, ['1:1:2']);
  const next = update(aligner, 'الله الرحمن الرحيم الحمد رب العالمين', true, 'second');
  assert.deepEqual(next.confirmedWordKeys, keys(allFatihah().slice(0, 5)));
  assert.deepEqual(next.skippedWordKeys, ['1:2:2']);
  assert.equal(next.activeWordKey, '1:2:2');
  assert.equal(next.nextWordKey, '1:2:2');
});

test('a speculative omission disappears when its cumulative final contains no omission evidence', () => {
  const aligner = new QuranTranscriptAligner(opening());
  assert.equal(update(aligner, 'بسم الرحمن الرحيم').blockedWordKey, '1:1:2');
  const final = update(aligner, 'بسم', true);
  assert.equal(final.blockedWordKey, null);
  assert.deepEqual(final.skippedWordKeys, []);
  assert.deepEqual(final.confirmedWordKeys, ['1:1:1']);
  assert.equal(final.nextWordKey, '1:1:2');
});

test('a final omission persists through silence and retracted partial corrections until exact final repair', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم الرحمن الرحيم', true);
  assert.equal(update(aligner, '', true, 'silence').blockedWordKey, '1:1:2');
  const partial = update(aligner, 'الله الرحمن', false, 'repair');
  assert.equal(partial.blockedWordKey, null);
  assert.deepEqual(partial.tentativeWordKeys, ['1:1:2', '1:1:3']);
  assert.deepEqual(partial.confirmedWordKeys, ['1:1:1']);
  const retracted = update(aligner, 'الرحمن الرحيم', false, 'repair');
  assert.equal(retracted.blockedWordKey, '1:1:2');
  assert.deepEqual(retracted.tentativeWordKeys, []);
  assert.equal(update(aligner, '', true, 'repair').blockedWordKey, '1:1:2');
  const final = update(aligner, 'الله', true, 'resolved');
  assert.equal(final.blockedWordKey, null);
  assert.deepEqual(final.confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(final.nextWordKey, '1:1:3');
});

test('a retired final cannot resolve a current omission or replay its discarded words', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم الرحمن الرحيم', true, 'old');
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', true, 'old'), held);
  const correction = update(aligner, 'الله', false, 'new');
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', false, 'old'), correction);
  const resolved = update(aligner, 'الله', true, 'new');
  assert.deepEqual(resolved.confirmedWordKeys, ['1:1:1', '1:1:2']);
});

test('an unknown word holds the expected position without classifying an omission or accepting later text', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم خطأ الله الرحمن الرحيم', true);
  assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
  assert.deepEqual(held.skippedWordKeys, []);
  assert.equal(held.blockedWordKey, null);
  assert.equal(held.activeWordKey, '1:1:2');
  assert.equal(held.nextWordKey, '1:1:2');
  assert.equal(held.uncertain, true);
});

test('one substituted token followed immediately by exact later context identifies the held word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم خطأ الرحمن الرحيم', true);
  assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
  assert.equal(held.blockedWordKey, '1:1:2');
  assert.equal(held.activeWordKey, '1:1:2');
  assert.equal(held.nextWordKey, '1:1:2');
  assert.deepEqual(held.skippedWordKeys, ['1:1:2']);
});

test('substitution evidence never scans across several unknown tokens or an actually heard expected word', () => {
  for (const text of [
    'بسم خطأ خطأ الرحمن الرحيم',
    'بسم خطأ الله الرحمن الرحيم',
    'بسم خطأ اللهالرحمن الرحيم',
  ]) {
    const held = update(new QuranTranscriptAligner(opening()), text, true);
    assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
    assert.equal(held.blockedWordKey, null);
    assert.deepEqual(held.skippedWordKeys, []);
    assert.equal(held.nextWordKey, '1:1:2');
    assert.equal(held.uncertain, true);
  }
});

test('a repeated later word cannot repair the gap behind one substituted token', () => {
  const words = verse(1, 7);
  const held = update(new QuranTranscriptAligner(words), 'صراط الذين أنعمت خطأ غير المغضوب عليهم ولا الضالين', true);
  assert.deepEqual(held.confirmedWordKeys, keys(words.slice(0, 3)));
  assert.equal(held.blockedWordKey, '1:7:4');
  assert.equal(held.nextWordKey, '1:7:4');
  assert.equal(held.confirmedWordKeys.includes('1:7:7'), false);
});

test('a complete istiatha allows the selected basmala to receive ordinary exact-word credit', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const result = update(aligner, 'أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, keys(opening()));
  assert.equal(result.blockedWordKey, null);
  assert.equal(result.uncertain, false);
});

test('literal istiatha and basmala openers can precede a selected non-basmala verse', () => {
  const words = verse(112, 1);
  for (const preamble of [
    'أعوذ بالله من الشيطان الرجيم',
    'بسم الله الرحمن الرحيم',
    'أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم',
  ]) {
    const result = update(new QuranTranscriptAligner(words), `${preamble} قل هو الله أحد`, true);
    assert.deepEqual(result.confirmedWordKeys, keys(words));
    assert.equal(result.blockedWordKey, null);
    assert.equal(result.uncertain, false);
  }
});

test('preambles alone, incomplete preambles, and a single following word cannot bypass uncertainty', () => {
  const words = verse(112, 1);
  for (const text of [
    'أعوذ بالله من الشيطان الرجيم',
    'بسم الله الرحمن الرحيم',
    'أعوذ بالله من الشيطان الرجيم قل',
    'أعوذ بالله الشيطان الرجيم قل هو الله أحد',
    'بسم الله الرحيم قل هو الله أحد',
  ]) {
    const result = update(new QuranTranscriptAligner(words), text, true);
    assert.deepEqual(result.confirmedWordKeys, []);
    assert.equal(result.nextWordKey, '112:1:1');
    assert.equal(result.blockedWordKey, null);
  }
});

test('a preamble cannot hide an omitted first word or arbitrary leading speech', () => {
  const words = verse(112, 1);
  for (const text of [
    'أعوذ بالله من الشيطان الرجيم هو الله أحد',
    'بسم الله الرحمن الرحيم هو الله أحد',
    'شكرا لكم قل هو الله أحد',
    'خطأ أعوذ بالله من الشيطان الرجيم قل هو الله أحد',
  ]) {
    const result = update(new QuranTranscriptAligner(words), text, true);
    assert.deepEqual(result.confirmedWordKeys, []);
    assert.equal(result.nextWordKey, '112:1:1');
  }
});

test('a preamble after a committed word or existing omission cannot bypass the hold', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم', true);
  const later = update(aligner, 'أعوذ بالله من الشيطان الرجيم الله الرحمن الرحيم', true, 'later');
  assert.deepEqual(later.confirmedWordKeys, ['1:1:1']);
  assert.equal(later.nextWordKey, '1:1:2');
  const blocked = new QuranTranscriptAligner(opening());
  update(blocked, 'الرحمن الرحيم', true);
  const repeated = update(blocked, 'أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم', true, 'later');
  assert.deepEqual(repeated.confirmedWordKeys, []);
  assert.equal(repeated.blockedWordKey, '1:1:1');
  assert.equal(repeated.nextWordKey, '1:1:1');
});

test('extending the adjacent page cannot bypass a persistent omission', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم الرحمن الرحيم', true);
  aligner.addReferenceWords(allFatihah());
  const extended = aligner.getSnapshot();
  assert.equal(extended.blockedWordKey, '1:1:2');
  assert.equal(extended.nextWordKey, '1:1:2');
  assert.deepEqual(extended.confirmedWordKeys, ['1:1:1']);
  const after = update(aligner, 'الله الرحمن الرحيم الحمد لله رب العالمين', true, 'repair');
  assert.deepEqual(after.confirmedWordKeys, keys(allFatihah().slice(0, 8)));
  assert.equal(after.blockedWordKey, null);
});

test('late packets from previous or replaced utterances cannot override current progress', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم', true, 'u1');
  const current = update(aligner, 'الله', false, 'u2');
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', false, 'u1'), current);
  const newer = update(aligner, 'الله الرحمن', false, 'u3');
  assert.deepEqual(update(aligner, 'الله الرحمن الرحيم', true, 'u2'), newer);
});

test('Uthmani dagger alif and modern alif spellings both align', () => {
  const worlds = verse(1, 2).slice(-1);
  for (const text of ['العالمين', worlds[0].text]) assert.deepEqual(update(new QuranTranscriptAligner(worlds), text, true).confirmedWordKeys, keys(worlds));
  const mercy = opening().slice(2, 3);
  assert.deepEqual(update(new QuranTranscriptAligner(mercy), 'الرحمن', true).confirmedWordKeys, keys(mercy));
  const prayer = verse(2, 3).filter((word) => normalizeArabic(word.text).includes('صلو'));
  assert.equal(prayer.length, 1);
  assert.deepEqual(update(new QuranTranscriptAligner(prayer), 'الصلاة', true).confirmedWordKeys, keys(prayer));
});

test('normalization tolerates wasla, hamza/alif spelling and compatible Persian letters without erasing consonants', () => {
  assert.equal(normalizeArabic('ٱللَّهِ'), 'الله');
  assert.equal(normalizeArabic('ءَامَنُوا'), normalizeArabic('آمنوا'));
  assert.equal(normalizeArabic('موسى'), normalizeArabic('موسی'));
  assert.equal(normalizeArabic('ملك'), normalizeArabic('ملک'));
  assert.notEqual(normalizeArabic('رحمة'), normalizeArabic('رحمه'));
  assert.notEqual(normalizeArabic('عالم'), normalizeArabic('علم'));
  assert.notEqual(normalizeArabic('شيء'), normalizeArabic('شي'));
});

test('split clitics and merged ASR tokens preserve canonical word keys', () => {
  const words = opening();
  assert.deepEqual(update(new QuranTranscriptAligner(words), 'بسمالله الرحمن الرحيم', true).confirmedWordKeys, keys(words));
  const address = verse(2, 21).slice(0, 1);
  assert.deepEqual(update(new QuranTranscriptAligner(address), 'يا أيها', true).confirmedWordKeys, keys(address));
  const conjunction = verse(1, 5).slice(2, 3);
  assert.deepEqual(update(new QuranTranscriptAligner(conjunction), 'و إياك', true).confirmedWordKeys, keys(conjunction));
});

test('punctuation and vocalization do not affect the acoustic transcript correspondence', () => {
  assert.deepEqual(update(new QuranTranscriptAligner(opening()), 'بِسْمِ، اللّٰهِ. الرَّحْمَنِ؛ الرَّحِيمِ', true).confirmedWordKeys, keys(opening()));
});

test('adjacent-page extension deduplicates overlap without advancing itself', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const final = update(aligner, 'بسم الله الرحمن الرحيم', true);
  assert.equal(final.nextWordKey, null);
  aligner.addReferenceWords(allFatihah());
  assert.deepEqual(aligner.getSnapshot().confirmedWordKeys, final.confirmedWordKeys);
  assert.equal(aligner.getSnapshot().nextWordKey, '1:2:1');
  const result = update(aligner, 'الحمد لله رب العالمين', true, 'u2');
  assert.deepEqual(result.confirmedWordKeys, keys(allFatihah().slice(0, 8)));
});

test('resuming from a selected word retains its original verse position', () => {
  const remaining = opening().slice(2);
  const result = update(new QuranTranscriptAligner(remaining), 'الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:3', '1:1:4']);
  assert.equal(result.activeWordKey, '1:1:4');
});

test('a full verified verse aligns without reducing it to approximate matching', () => {
  const words = verse(2, 255);
  const result = update(new QuranTranscriptAligner(words), words.map((word) => word.text).join(' '), true);
  assert.deepEqual(result.confirmedWordKeys, keys(words));
  assert.equal(result.uncertain, false);
});

test('oversized transcripts are refused rather than partially confirmed', () => {
  const aligner = new QuranTranscriptAligner(opening(), { maxTranscriptTokens: 8 });
  const result = update(aligner, 'بسم الله الرحمن الرحيم بسم الله الرحمن الرحيم بسم', true);
  assert.deepEqual(result.confirmedWordKeys, []);
  assert.equal(result.uncertain, true);
});

test('returned arrays cannot mutate internal alignment state', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const result = update(aligner, 'بسم', true);
  result.confirmedWordKeys.push('1:1:4');
  assert.deepEqual(aligner.getSnapshot().confirmedWordKeys, ['1:1:1']);
});

test('invalid options, IDs, conflicting text and unordered extensions fail explicitly', () => {
  assert.throws(() => new QuranTranscriptAligner(opening(), { maxSkipWords: -1 }), RangeError);
  const aligner = new QuranTranscriptAligner(opening());
  assert.throws(() => aligner.update({ utteranceId: '', text: 'بسم', isFinal: true }), TypeError);
  assert.throws(() => aligner.addReferenceWords([{ ...opening()[0], text: 'الله' }]), /Conflicting/);
  assert.throws(() => new QuranTranscriptAligner([...opening()].reverse()), /reading order/);
});

test('a rejected reference extension leaves the previous reference intact', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم الله الرحمن الرحيم', true);
  assert.equal(aligner.getSnapshot().nextWordKey, null);
  assert.throws(() => aligner.addReferenceWords([verse(1, 2)[0], { ...opening()[0], text: 'الله' }]), /Conflicting/);
  assert.equal(aligner.getSnapshot().nextWordKey, null);
  aligner.addReferenceWords(verse(1, 2));
  assert.equal(aligner.getSnapshot().nextWordKey, '1:2:1');
});

test('a real offline-ASR partial correction never confirms the misrecognized word', () => {
  // Captured from Husary 112:1: a 4-second prefix mishears the last word;
  // the cumulative 6-second result corrects it. No reference was fed to ASR.
  const words = verse(112, 1);
  const aligner = new QuranTranscriptAligner(words);
  const mistaken = update(aligner, 'قُلْ هُوَ اللَّهُ أَعْلَمُ');
  assert.deepEqual(mistaken.confirmedWordKeys, []);
  assert.deepEqual(mistaken.tentativeWordKeys, keys(words.slice(0, 3)));
  assert.equal(mistaken.nextWordKey, '112:1:4');
  assert.equal(mistaken.uncertain, true);
  const corrected = update(aligner, 'قُلْ هُوَ اللَّهُ أَحَدٌ', true);
  assert.deepEqual(corrected.confirmedWordKeys, keys(words));
  assert.equal(corrected.uncertain, false);
});

test('a stronger exact repeated phrase does not credit its next identical word', () => {
  // Both occurrences of عليهم in Al-Fatihah are legitimate canonical words.
  // Repeating the earlier three-word phrase must not credit the second one.
  const words = verse(1, 7);
  const aligner = new QuranTranscriptAligner(words);
  const first = update(aligner, words.slice(0, 6).map((word) => word.text).join(' '), true);
  const repeated = update(aligner, 'عليهم غير المغضوب', true, 'repeat');
  assert.deepEqual(repeated.confirmedWordKeys, first.confirmedWordKeys);
  assert.equal(repeated.nextWordKey, '1:7:7');
  assert.equal(repeated.activeWordKey, '1:7:6');
  const continued = update(aligner, 'عليهم ولا الضالين', true, 'continue');
  assert.deepEqual(continued.confirmedWordKeys, keys(words));
});

test('a repeated prefix followed by fresh speech reveals only the new exact matches tentatively', () => {
  const words = verse(1, 7);
  const aligner = new QuranTranscriptAligner(words);
  const first = update(aligner, words.slice(0, 6).map((word) => word.text).join(' '), true);
  const continued = update(aligner, 'عليهم غير المغضوب عليهم', false, 'continue');
  assert.deepEqual(continued.confirmedWordKeys, first.confirmedWordKeys);
  assert.deepEqual(continued.tentativeWordKeys, ['1:7:7']);
  // ASR can retract that last word, so temporary revelation must disappear.
  const revised = update(aligner, 'عليهم غير المغضوب', false, 'continue');
  assert.deepEqual(revised.tentativeWordKeys, []);
  assert.deepEqual(revised.confirmedWordKeys, first.confirmedWordKeys);
});

test('nearby repeated-word contexts use the longer exact phrase without accepting skipped words', () => {
  const cases = [
    [2, 4, 6], [2, 26, 32], [2, 30, 14], [2, 33, 6],
    [2, 42, 5], [2, 57, 4], [2, 61, 12], [2, 62, 21],
  ];
  for (const [chapter, number, count] of cases) {
    const words = verse(chapter, number);
    const aligner = new QuranTranscriptAligner(words);
    const initial = update(aligner, words.slice(0, count).map((word) => word.text).join(' '), true);
    const repeat = update(aligner, words.slice(count - 3, count).map((word) => word.text).join(' '), true, 'repeat');
    assert.deepEqual(repeat.confirmedWordKeys, initial.confirmedWordKeys, `A repeated phrase must not consume ${chapter}:${number}:${count + 1}`);
    assert.deepEqual(repeat.skippedWordKeys, []);
  }
});

test('a fully matching forward phrase wins a tie, including genuinely repeated consecutive Quran words', () => {
  const words = verse(24, 40);
  const aligner = new QuranTranscriptAligner(words);
  update(aligner, words.slice(0, 9).map((word) => word.text).join(' '), true);
  // Fresh audio saying the second موج من فوقه must still be able to advance.
  // Unlabeled replayed audio is inherently indistinguishable here, so the
  // capture/worker must never replay old samples as new acoustic evidence.
  const continued = update(aligner, words.slice(9, 12).map((word) => word.text).join(' '), true, 'next');
  assert.deepEqual(continued.confirmedWordKeys, keys(words.slice(0, 12)));
});

test('exact canonical text still confirms all 77,429 words across the 604-page Quran', () => {
  let total = 0;
  for (let page = 1; page <= 604; page++) {
    const words = pageWords(page);
    const result = update(new QuranTranscriptAligner(words), words.map((word) => word.text).join(' '), true);
    assert.deepEqual(result.confirmedWordKeys, keys(words), `Page ${page} must retain every exact canonical match`);
    assert.deepEqual(result.skippedWordKeys, []);
    total += words.length;
  }
  assert.equal(total, 77429);
});

test('only final contextual evidence classifies skipped, different and extra words', () => {
  const cases = [
    ['بسم الرحمن الرحيم', 'skipped', 'الرحمن'],
    ['بسم خطأ الرحمن الرحيم', 'different', 'خطا'],
    ['بسم خطأ الله الرحمن الرحيم', 'extra', 'خطا'],
  ];
  for (const [text, kind, heardText] of cases) {
    const aligner = new QuranTranscriptAligner(opening());
    const partial = update(aligner, text);
    assert.equal(partial.issue, null, `${kind}: a revisable partial cannot create an actionable issue`);
    assert.deepEqual(partial.confirmedWordKeys, []);
    const final = update(aligner, text, true);
    assert.deepEqual(final.issue, { kind, wordKey: '1:1:2', heardText });
    assert.deepEqual(final.confirmedWordKeys, ['1:1:1']);
    assert.equal(final.nextWordKey, '1:1:2');
    assert.equal(final.activeWordKey, '1:1:2');
  }
});

test('an extra word cannot grant credit for its following exact phrase or appended correction', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم خطأ الله الرحمن الرحيم بسم الله الرحمن الرحيم', true);
  assert.equal(held.issue.kind, 'extra');
  assert.equal(held.blockedWordKey, null, 'the compatibility omission list must not claim that an added word was skipped');
  assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
  const retried = update(aligner, 'بسم الله الرحمن الرحيم', true, 'retry');
  assert.deepEqual(retried.confirmedWordKeys, keys(opening()));
  assert.equal(retried.issue, null);
  assert.equal(retried.uncertain, false);
});

test('final issues survive silence and retracted partial corrections and clear on a correct final', () => {
  for (const text of ['بسم خطأ الرحمن الرحيم', 'بسم خطأ الله الرحمن الرحيم']) {
    const aligner = new QuranTranscriptAligner(opening());
    const held = update(aligner, text, true);
    assert.deepEqual(update(aligner, '', true, 'silence').issue, held.issue);
    assert.equal(update(aligner, 'الله', false, 'retry').issue, null);
    assert.deepEqual(update(aligner, '', false, 'retry').issue, held.issue);
    const corrected = update(aligner, 'الله', true, 'retry');
    assert.equal(corrected.issue, null);
    assert.deepEqual(corrected.confirmedWordKeys, ['1:1:1', '1:1:2']);
    assert.equal(corrected.nextWordKey, '1:1:3');
  }
});

test('late corrected packets cannot erase a different-word issue or resurrect a repaired issue', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم خطأ الرحمن الرحيم', true, 'mistake');
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', true, 'mistake'), held);
  const repaired = update(aligner, 'الله', true, 'retry');
  assert.deepEqual(update(aligner, 'بسم خطأ الرحمن الرحيم', false, 'mistake'), repaired);
  assert.equal(repaired.issue, null);
  assert.equal(repaired.nextWordKey, '1:1:3');
});

test('merged exact context still distinguishes an extra word from a different word', () => {
  for (const [text, kind] of [
    ['بسم خطأ اللهالرحمن الرحيم', 'extra'],
    ['بسم خطأ الرحمنالرحيم', 'different'],
  ]) {
    const held = update(new QuranTranscriptAligner(opening()), text, true);
    assert.equal(held.issue.kind, kind);
    assert.deepEqual(held.confirmedWordKeys, ['1:1:1']);
    assert.equal(held.nextWordKey, '1:1:2');
  }
});

test('split Uthmani word suffixes remain partial and a corrected final earns one canonical word', () => {
  const words = verse(1, 5);
  const aligner = new QuranTranscriptAligner(words);
  const partial = update(aligner, 'إياك نعبد و إيا');
  assert.equal(partial.partialWordKey, '1:5:3');
  assert.equal(partial.activeWordKey, '1:5:3');
  assert.equal(partial.issue, null);
  assert.deepEqual(partial.tentativeWordKeys, keys(words.slice(0, 2)));
  const final = update(aligner, 'إياك نعبد و إياك نستعين', true);
  assert.deepEqual(final.confirmedWordKeys, keys(words));
  assert.equal(final.issue, null);
});

test('a truncated split final and an isolated later word remain uncertain without an invented issue', () => {
  const split = update(new QuranTranscriptAligner(verse(1, 5)), 'إياك نعبد و إيا', true);
  assert.equal(split.issue, null);
  assert.equal(split.nextWordKey, '1:5:3');
  const later = update(new QuranTranscriptAligner(opening()), 'بسم الله الرحيم', true);
  assert.equal(later.issue, null, 'a lone later word does not establish whether the preceding word was skipped');
  assert.equal(later.nextWordKey, '1:1:3');
  assert.deepEqual(later.confirmedWordKeys, ['1:1:1', '1:1:2']);
});

test('a final different word at the end of an anchored phrase can be retried without losing its prefix', () => {
  const words = verse(112, 1);
  const aligner = new QuranTranscriptAligner(words);
  assert.equal(update(aligner, 'قل هو الله أعلم').issue, null);
  const held = update(aligner, 'قل هو الله أعلم', true);
  assert.deepEqual(held.issue, { kind: 'different', wordKey: '112:1:4', heardText: 'اعلم' });
  assert.deepEqual(held.confirmedWordKeys, keys(words.slice(0, 3)));
  const repaired = update(aligner, 'الله أحد', true, 'retry');
  assert.deepEqual(repaired.confirmedWordKeys, keys(words));
  assert.equal(repaired.issue, null);
});

test('unanchored speech and multiple unknown tokens cannot invent an actionable issue', () => {
  for (const text of ['خطأ', 'شكرا على المشاهدة', 'بسم خطأ خطأ الرحمن الرحيم']) {
    const result = update(new QuranTranscriptAligner(opening()), text, true);
    assert.equal(result.issue, null);
    assert.ok(result.confirmedWordKeys.length <= 1);
  }
});

test('stutters and genuine repeated canonical words do not become added-word issues', () => {
  const repeated = update(new QuranTranscriptAligner(opening()), 'بسم بسم الله الله الرحمن الرحيم', true);
  assert.equal(repeated.issue, null);
  assert.deepEqual(repeated.confirmedWordKeys, keys(opening()));
  const words = verse(23, 36);
  const adjacent = update(new QuranTranscriptAligner(words), 'هيهات هيهات لما توعدون', true);
  assert.deepEqual(adjacent.confirmedWordKeys, keys(words));
  assert.equal(adjacent.issue, null);
});

test('mutating returned issue details cannot change the persisted held word', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم خطأ الله الرحمن الرحيم', true);
  held.issue.wordKey = '1:1:4';
  held.issue.kind = 'skipped';
  assert.deepEqual(aligner.getSnapshot().issue, { kind: 'extra', wordKey: '1:1:2', heardText: 'خطا' });
});

test('mistakes inside a repeated phrase stay at the repeated position and retain earlier credit', () => {
  const cases = [
    ['بسم الله الرحمن العظيم', 'different', '1:1:4', 'العظيم'],
    ['بسم الرحمن الرحيم', 'skipped', '1:1:2', 'الرحمن'],
    ['بسم خطأ الرحمن الرحيم', 'different', '1:1:2', 'خطا'],
    ['بسم خطأ الله الرحمن الرحيم', 'extra', '1:1:2', 'خطا'],
  ];
  for (const [text, kind, wordKey, heardText] of cases) {
    const aligner = new QuranTranscriptAligner(allFatihah());
    const first = update(aligner, 'بسم الله الرحمن الرحيم', true, 'first');
    const held = update(aligner, text, true, 'repeat');
    assert.deepEqual(held.confirmedWordKeys, first.confirmedWordKeys);
    assert.deepEqual(held.issue, { kind, wordKey, heardText });
    assert.equal(held.activeWordKey, wordKey);
    assert.equal(held.nextWordKey, wordKey);
    assert.deepEqual(update(aligner, 'الحمد لله رب العالمين', true, 'bypass').confirmedWordKeys, first.confirmedWordKeys);
    assert.equal(aligner.getSnapshot().issue.wordKey, wordKey);
    const remaining = opening().filter(word => word.position >= Number(wordKey.split(':')[2]));
    const repaired = update(aligner, remaining.map(word => word.text).join(' '), true, 'repair');
    assert.equal(repaired.issue, null);
    assert.equal(repaired.blockedWordKey, null);
    assert.equal(repaired.nextWordKey, '1:2:1');
    assert.deepEqual(repaired.confirmedWordKeys, first.confirmedWordKeys);
    assert.equal(update(aligner, 'الحمد لله رب العالمين', true, 'continue').confirmedWordKeys.length, 8);
  }
});

test('a partial repair of an earlier repeated word is replaceable and retired finals cannot bypass it', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  update(aligner, 'بسم الله الرحمن الرحيم', true, 'first');
  const held = update(aligner, 'بسم الله الرحمن العظيم', true, 'repeat');
  assert.equal(update(aligner, 'الرحيم', false, 'repair').issue, null);
  assert.equal(aligner.getSnapshot().nextWordKey, '1:2:1');
  const retracted = update(aligner, '', false, 'repair');
  assert.equal(retracted.issue.wordKey, '1:1:4');
  assert.equal(retracted.nextWordKey, '1:1:4');
  assert.deepEqual(update(aligner, 'بسم الله الرحمن الرحيم', true, 'repeat'), retracted);
  assert.deepEqual(update(aligner, '', true, 'repair').issue, held.issue);
  const fixed = update(aligner, 'الرحيم', true, 'final-repair');
  assert.equal(fixed.issue, null);
  assert.equal(fixed.nextWordKey, '1:2:1');
});

test('a repeated omission is not mistaken for an identical fresh phrase at the forward boundary', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  const first = update(aligner, 'بسم الله الرحمن الرحيم الحمد لله رب العالمين', true, 'first');
  const held = update(aligner, 'بسم الرحمن الرحيم', true, 'repeat');
  assert.deepEqual(held.confirmedWordKeys, first.confirmedWordKeys);
  assert.deepEqual(held.issue, { kind: 'skipped', wordKey: '1:1:2', heardText: 'الرحمن' });
  assert.equal(held.nextWordKey, '1:1:2');
});

test('a correct repetition can stop early and resume exact fresh forward words', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  update(aligner, 'بسم الله الرحمن الرحيم', true, 'first');
  const continued = update(aligner, 'بسم الله الحمد لله رب العالمين', true, 'repeat-and-continue');
  assert.equal(continued.issue, null);
  assert.equal(continued.confirmedWordKeys.length, 8);
});

test('a complete basmala at a chapter boundary allows exact following words without giving the opener credit', () => {
  const words = pageWords(604);
  const ikhlas = words.filter(word => word.chapterId === 112);
  const falaq = words.filter(word => word.chapterId === 113 && word.verseId === 1);
  for (const combined of [false, true]) {
    const aligner = new QuranTranscriptAligner(words);
    if (!combined) update(aligner, ikhlas.map(word => word.text).join(' '), true, 'first');
    const transcript = `${combined ? `${ikhlas.map(word => word.text).join(' ')} ` : ''}بسم الله الرحمن الرحيم قل أعوذ برب الفلق`;
    const partial = update(aligner, transcript, false, 'boundary');
    assert.equal(partial.issue, null);
    const result = update(aligner, transcript, true, 'boundary');
    assert.deepEqual(result.confirmedWordKeys, keys([...ikhlas, ...falaq]));
    assert.equal(result.uncertain, false);
    assert.equal(result.nextWordKey, '113:2:1');
  }
});

test('chapter boundary openers cannot hide omitted words, incomplete text, or an outstanding issue', () => {
  const words = pageWords(604);
  const ikhlas = words.filter(word => word.chapterId === 112);
  for (const text of [
    'بسم الله الرحيم قل أعوذ برب الفلق',
    'بسم الله الرحمن الرحيم أعوذ برب الفلق',
    'خطأ بسم الله الرحمن الرحيم قل أعوذ برب الفلق',
  ]) {
    const aligner = new QuranTranscriptAligner(words);
    const first = update(aligner, ikhlas.map(word => word.text).join(' '), true, 'first');
    const result = update(aligner, text, true, 'boundary');
    assert.deepEqual(result.confirmedWordKeys, first.confirmedWordKeys);
    assert.equal(result.nextWordKey, '113:1:1');
  }
  const held = new QuranTranscriptAligner(words);
  update(held, 'قل هو الله أعلم', true, 'wrong');
  const result = update(held, 'بسم الله الرحمن الرحيم قل أعوذ برب الفلق', true, 'bypass');
  assert.equal(result.nextWordKey, '112:1:4');
  assert.equal(result.confirmedWordKeys.length, 3);
});

test('chapter 9 does not treat a basmala as its chapter opener, while istiatha remains allowed', () => {
  const words = verse(9, 1);
  const phrase = words.map(word => word.text).join(' ');
  const withBasmala = update(new QuranTranscriptAligner(words), `بسم الله الرحمن الرحيم ${phrase}`, true);
  assert.deepEqual(withBasmala.confirmedWordKeys, []);
  const withIstiatha = update(new QuranTranscriptAligner(words), `أعوذ بالله من الشيطان الرجيم ${phrase}`, true);
  assert.deepEqual(withIstiatha.confirmedWordKeys, keys(words));
  const previous = verse(8, 75).slice(-4);
  const aligner = new QuranTranscriptAligner([...previous, ...words]);
  update(aligner, previous.map(word => word.text).join(' '), true, 'previous');
  const transitioned = update(aligner, `بسم الله الرحمن الرحيم ${phrase}`, true, 'boundary');
  assert.deepEqual(transitioned.confirmedWordKeys, keys(previous));
  assert.equal(transitioned.nextWordKey, '9:1:1');
});

test('all Quran chapter boundaries preserve their canonical words when their basmala is recited', () => {
  for (let chapter = 2; chapter <= 114; chapter++) {
    const previous = verse(chapter - 1, VERSE_WORD_COUNTS[chapter - 2].length).slice(-4);
    const following = [...verse(chapter, 1), ...verse(chapter, 2)];
    const aligner = new QuranTranscriptAligner([...previous, ...following]);
    const text = `${previous.map(word => word.text).join(' ')} ${chapter === 9 ? '' : 'بسم الله الرحمن الرحيم '}${following.map(word => word.text).join(' ')}`;
    const result = update(aligner, text, true, `boundary-${chapter}`);
    assert.deepEqual(result.confirmedWordKeys, keys([...previous, ...following]), `Chapter ${chapter}`);
    assert.equal(result.uncertain, false, `Chapter ${chapter}`);
  }
});

test('an unsuccessful restart cannot move a pending repeated-word repair to a contradictory blocker', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  update(aligner, 'بسم الله الرحمن الرحيم', true, 'first');
  const held = update(aligner, 'بسم الله الرحمن العظيم', true, 'wrong');
  const retry = update(aligner, 'بسم الرحمن الرحيم', true, 'failed-restart');
  assert.deepEqual(retry.issue, held.issue);
  assert.equal(retry.blockedWordKey, null);
  assert.equal(retry.activeWordKey, '1:1:4');
  assert.equal(retry.nextWordKey, '1:1:4');
  assert.deepEqual(retry.confirmedWordKeys, held.confirmedWordKeys);
  assert.equal(update(aligner, 'الرحيم', true, 'repair').nextWordKey, '1:2:1');
});

test('an anchored near-miss spelling of a long word is accepted', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const result = update(aligner, 'بسم الله الرحمان الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, keys(opening()));
  assert.equal(result.issue, null);
  assert.equal(result.uncertain, false);
  // One edit on a 6-letter word, anchored by its exact neighbours.
  const fifth = new QuranTranscriptAligner(verse(1, 5));
  const accepted = update(fifth, 'اياك نعبد واياك نستعيم', true);
  assert.deepEqual(accepted.confirmedWordKeys, keys(verse(1, 5)));
  assert.equal(accepted.uncertain, false);
});

test('a leading near-miss is accepted only when the following word anchors it', () => {
  // A one-edit slip of اياك (4 letters) with the next word exact.
  const result = update(new QuranTranscriptAligner(verse(1, 5)), 'ايباك نعبد واياك نستعين', true);
  assert.deepEqual(result.confirmedWordKeys, keys(verse(1, 5)));
  // The same slip alone has no anchor and earns nothing.
  const alone = update(new QuranTranscriptAligner(verse(1, 5)), 'ايباك', true);
  assert.deepEqual(alone.confirmedWordKeys, []);
  assert.equal(alone.issue, null);
});

test('near-matching never applies to short words', () => {
  const aligner = new QuranTranscriptAligner(verse(112, 1));
  const result = update(aligner, 'قل هو الله أعلم', true);
  assert.deepEqual(result.issue, { kind: 'different', wordKey: '112:1:4', heardText: 'اعلم' });
  assert.equal(result.confirmedWordKeys.includes('112:1:4'), false);
  // One edit on the 3-letter احد likewise earns nothing.
  const near = update(new QuranTranscriptAligner(verse(112, 1)), 'قل هو الله احب', true);
  assert.equal(near.confirmedWordKeys.includes('112:1:4'), false);
});

test('a two-edit slip is accepted only on words of seven or more letters', () => {
  // المستقيم (8 letters) tolerates 2 edits.
  const six = verse(1, 6);
  const accepted = update(new QuranTranscriptAligner(six), 'اهدنا الصراط المسطكيم', true);
  assert.deepEqual(accepted.confirmedWordKeys, keys(six));
  // الزخيم vs الرحيم is 2 edits on a 6-letter word: no credit for 1:1:4.
  const rejected = update(new QuranTranscriptAligner(opening()), 'بسم الله الرحمن الزخيم', true);
  assert.deepEqual(rejected.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3']);
  assert.deepEqual(rejected.issue, { kind: 'different', wordKey: '1:1:4', heardText: 'الزخيم' });
});

test('a near-miss that is itself another canonical word in the reference stays a different word', () => {
  // Pair found programmatically: 1:4:3 الدين and 1:7:2 الذين are edit distance
  // 1 on the same reference page (both 4 letters); الذين is not a form of الدين.
  const words = allFatihah();
  const text = 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم مالك يوم الذين اياك نعبد';
  const result = update(new QuranTranscriptAligner(words), text, true);
  assert.equal(result.confirmedWordKeys.includes('1:4:3'), false);
  assert.deepEqual(result.issue, { kind: 'different', wordKey: '1:4:3', heardText: 'الذين' });
  assert.equal(result.blockedWordKey, '1:4:3');
});

test('maxNearMatchEdits: 0 restores exact-only matching', () => {
  // الرحمين is one edit from الرحمن but not one of its canonical forms.
  const result = update(new QuranTranscriptAligner(opening(), { maxNearMatchEdits: 0 }), 'بسم الله الرحمين الرحيم', true);
  assert.equal(result.confirmedWordKeys.includes('1:1:3'), false);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.throws(() => new QuranTranscriptAligner(opening(), { maxNearMatchEdits: 3 }), RangeError);
});

test('the retry of a held word accepts an anchored near-miss', () => {
  const aligner = new QuranTranscriptAligner(opening());
  const held = update(aligner, 'بسم خطأ الرحمن الرحيم', true);
  assert.deepEqual(held.issue, { kind: 'different', wordKey: '1:1:2', heardText: 'خطا' });
  // اللاه vs الله: 1 edit on a 4-letter word, anchored by confirmed بسم.
  const retried = update(aligner, 'اللاه', true, 'retry');
  assert.deepEqual(retried.confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(retried.issue, null);
});
