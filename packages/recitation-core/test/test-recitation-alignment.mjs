// Run: node --experimental-strip-types --test scripts/test-recitation-alignment.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { findPage } from 'quran-meta/hafs';
import { QuranTranscriptAligner, normalizeArabic, orthographicForms, referenceWordKey } from '../src/recitation-alignment.ts';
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
    'خطأ أعوذ بالله من الشيطان الرجيم قل هو الله أحد',
  ]) {
    const result = update(new QuranTranscriptAligner(words), text, true);
    assert.deepEqual(result.confirmedWordKeys, []);
    assert.equal(result.nextWordKey, '112:1:1');
  }
  // Two non-reference tokens followed by the complete verse are the bounded
  // leading-skip case: both are stepped over on the strength of the exact
  // four-word anchor at the expected position.
  const stepped = update(new QuranTranscriptAligner(words), 'شكرا لكم قل هو الله أحد', true);
  assert.deepEqual(stepped.confirmedWordKeys, keys(words));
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

test('lexical miniature Quran letters survive normalization, without pronoun elongation becoming consonants', () => {
  const ibrahim = verse(2, 124).filter(word => word.text.includes('\u06e7'));
  assert.equal(ibrahim.length, 1);
  for (const heard of ['إبراهيم', ibrahim[0].text]) {
    assert.deepEqual(update(new QuranTranscriptAligner(ibrahim), heard, true).confirmedWordKeys, keys(ibrahim));
  }
  assert.deepEqual(update(new QuranTranscriptAligner(ibrahim), 'إبراهم', true).confirmedWordKeys, [], 'Do not erase the lexical yeh');
  const corpus = JSON.parse(readFileSync(join(root, '..', 'quran-data', 'assets', 'quran-reference-v1.json'), 'utf8')).words;
  for (const [fragment, heard] of [['دَاوُۥد', 'داوود'], ['يَسۡتَحۡيِۦ', 'يستحيي'], ['ٱلنَّبِيِّـۧنَ', 'النبيين'], ['نُـۨجِي', 'ننجي']]) {
    const canonical = corpus.find(word => word.includes(fragment));
    assert.ok(canonical, fragment);
    const reference = [{ id: 1, chapterId: 1, verseId: 1, position: 1, text: canonical }];
    assert.equal(update(new QuranTranscriptAligner(reference), heard, true).confirmedWordKeys.length, 1, heard);
  }
  for (const [canonical, right, wrong] of [['بِهِۦ', 'به', 'بهي'], ['لَهُۥ', 'له', 'لهو']]) {
    const reference = [{ id: 1, chapterId: 1, verseId: 1, position: 1, text: canonical }];
    assert.equal(update(new QuranTranscriptAligner(reference), right, true).confirmedWordKeys.length, 1);
    assert.equal(update(new QuranTranscriptAligner(reference), wrong, true).confirmedWordKeys.length, 0);
  }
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

const flow = (words) => new QuranTranscriptAligner(words, { continuePastIssues: true });
const firstTwoVerses = () => [...verse(1, 1), ...verse(1, 2)];

test('continue mode credits the words after a likely omission and reports it', () => {
  const result = update(flow(firstTwoVerses()), 'بسم الله الرحيم الحمد لله', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:4', '1:2:1', '1:2:2']);
  assert.equal(result.blockedWordKey, null);
  assert.deepEqual(result.skippedWordKeys, ['1:1:3']);
  assert.equal(result.issues.length, 1);
  assert.deepEqual(result.issue, { kind: 'skipped', wordKey: '1:1:3', heardText: 'الرحيم' });
  assert.equal(result.nextWordKey, '1:2:3');
  assert.equal(result.continuesPastIssues, true);
});

test('continue mode reports a substituted word without stopping', () => {
  const result = update(flow(firstTwoVerses()), 'بسم الله كتاب الرحيم الحمد لله', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:4', '1:2:1', '1:2:2']);
  assert.deepEqual(result.issue, { kind: 'different', wordKey: '1:1:3', heardText: 'كتاب' });
  assert.equal(result.blockedWordKey, null);
});

test('continue mode reports an added word without stopping', () => {
  const result = update(flow(firstTwoVerses()), 'بسم الله كتاب الرحمن الرحيم', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
  assert.deepEqual(result.issue, { kind: 'extra', wordKey: '1:1:3', heardText: 'كتاب' });
  assert.equal(result.nextWordKey, '1:2:1');
});

test('continue mode resumes at the forward cursor on the next utterance', () => {
  const aligner = flow(firstTwoVerses());
  update(aligner, 'بسم الله الرحيم الحمد لله', true);
  const result = update(aligner, 'رب العالمين', true, 'u2');
  assert.ok(result.confirmedWordKeys.includes('1:2:3'));
  assert.ok(result.confirmedWordKeys.includes('1:2:4'));
  assert.equal(result.issue, null);
  assert.deepEqual(result.issues, []);
  assert.equal(result.blockedWordKey, null);
});

test('continue mode still clears the flagged word when it is heard later', () => {
  const aligner = flow(firstTwoVerses());
  update(aligner, 'بسم الله الرحيم الحمد لله', true);
  const result = update(aligner, 'الرحمن الرحيم الحمد لله رب', true, 'u2');
  assert.ok(result.confirmedWordKeys.includes('1:1:3'));
  assert.equal(result.issue, null);
  assert.deepEqual(result.issues, []);
});

test('partials in continue mode advance past a gap without reporting issues', () => {
  const result = update(flow(firstTwoVerses()), 'بسم الله الرحيم الحمد');
  assert.ok(result.tentativeWordKeys.includes('1:1:4'));
  assert.ok(result.tentativeWordKeys.includes('1:2:1'));
  assert.deepEqual(result.issues, []);
  assert.equal(result.issue, null);
  assert.equal(result.blockedWordKey, null);
});

test('hold mode still holds at a likely omission', () => {
  const result = update(new QuranTranscriptAligner(firstTwoVerses()), 'بسم الله الرحيم الحمد لله', true);
  assert.deepEqual(result.confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(result.blockedWordKey, '1:1:3');
  assert.equal(result.issues.length, 1);
  assert.deepEqual(result.issue, { kind: 'skipped', wordKey: '1:1:3', heardText: 'الرحيم' });
  assert.equal(result.continuesPastIssues, false);
});

test('a clipped leading token before an overlap re-read still tracks the new words', () => {
  const words = verse(14, 21);
  const aligner = new QuranTranscriptAligner(words);
  const first = update(aligner, 'وبرزوا لله جميعا فقال الضعفاء للذين استكبروا', true);
  assert.deepEqual(first.confirmedWordKeys, keys(words.slice(0, 7)));
  const partial = update(aligner, 'الذين استكبروا إنا كنا لكم تبعا', false, 'u2');
  assert.deepEqual(partial.tentativeWordKeys, keys(words.slice(7, 11)));
  assert.equal(partial.ignoredTokenCount, 0);
  assert.equal(partial.nextWordKey, '14:21:12');
  assert.equal(partial.issue, null);
  const final = update(aligner, 'الذين استكبروا إنا كنا لكم تبعا', true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 11)));
});

test('a non-Quranic leading fragment before the expected words is stepped over', () => {
  const aligner = new QuranTranscriptAligner(opening());
  update(aligner, 'بسم الله', true);
  const partial = update(aligner, 'خخ الرحمن الرحيم', false, 'u2');
  assert.deepEqual(partial.tentativeWordKeys, keys(opening().slice(2)));
  assert.equal(partial.ignoredTokenCount, 0);
  const final = update(aligner, 'خخ الرحمن الرحيم', true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(opening()));
});

test('a genuine extra Quranic word at an utterance start is still reported', () => {
  const aligner = new QuranTranscriptAligner(allFatihah());
  update(aligner, 'بسم الله', true);
  const held = update(aligner, 'الحمد الرحمن الرحيم', true, 'u2');
  assert.deepEqual(held.issue, { kind: 'extra', wordKey: '1:1:3', heardText: 'الحمد' });
  assert.deepEqual(held.confirmedWordKeys, keys(allFatihah().slice(0, 2)));
});

test('a leading token without a two-word anchor is still ignored', () => {
  const words = verse(14, 21);
  const aligner = new QuranTranscriptAligner(words);
  update(aligner, 'وبرزوا لله جميعا فقال الضعفاء للذين استكبروا', true);
  const single = update(aligner, 'تبعه', false, 'u2');
  assert.deepEqual(single.tentativeWordKeys, []);
  assert.equal(single.ignoredTokenCount, 1);
  const pair = update(aligner, 'تبعه فقال', false, 'u2');
  assert.deepEqual(pair.tentativeWordKeys, []);
  assert.equal(pair.ignoredTokenCount, 2);
});

test('two junk leading tokens step over before exact expected words', () => {
  const aligner = flow(opening());
  const result = update(aligner, 'عشان فاضي بسم الله الرحمن الرحيم', true, 'u2');
  assert.deepEqual(result.confirmedWordKeys, keys(opening()));
  assert.equal(result.ignoredTokenCount, 0);
  assert.deepEqual(result.issues, []);
});

test('two junk leading tokens step over before a far confirmed re-read', () => {
  const words = verse(2, 255);
  assert.ok(words.length >= 40, 'fixture needs at least 40 words');
  const aligner = flow(words);
  update(aligner, words.slice(0, 30).map((w) => w.text).join(' '), true);
  // Two non-reference tokens, then an exact re-read starting twelve words
  // behind the cursor that continues into new words.
  const phrase = [...words.slice(18, 30), ...words.slice(30, 35)].map((w) => w.text).join(' ');
  const result = update(aligner, `عشان فاضي ${phrase}`, true, 'u2');
  assert.equal(result.ignoredTokenCount, 0);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.confirmedWordKeys, keys(words.slice(0, 35)));
});

test('a leading reference word keeps following tokens from stepping over', () => {
  const aligner = flow(opening());
  update(aligner, 'بسم الله', true);
  // الله is itself a reference word, so the pair is not stepped over: الله
  // still matches as a repeat of the confirmed word and the middle token is
  // reported as an added word instead of being silently skipped.
  const result = update(aligner, 'الله خخ الرحمن الرحيم', true, 'u2');
  assert.deepEqual(result.confirmedWordKeys, keys(opening()));
  assert.deepEqual(result.issues, [{ kind: 'extra', wordKey: '1:1:3', heardText: 'خخ' }]);
});

test('two junk leading tokens without a three-word anchor are not stepped over', () => {
  const aligner = flow(opening());
  update(aligner, 'بسم الله', true);
  // Only two exact words follow the junk pair — below the k >= 2 threshold —
  // so nothing is stepped over and the whole utterance stays unmatched.
  const result = update(aligner, 'عشان فاضي الرحمن الرحيم', false, 'u2');
  assert.deepEqual(result.tentativeWordKeys, []);
  assert.equal(result.ignoredTokenCount, 4);
});

test('a repeated phrase re-anchors farther back when consecutive exact words prove it', () => {
  const words = verse(2, 255);
  assert.ok(words.length >= 40, 'fixture needs at least 40 words');
  const aligner = new QuranTranscriptAligner(words);
  const first = update(aligner, words.slice(0, 30).map((w) => w.text).join(' '), true);
  assert.deepEqual(first.confirmedWordKeys, keys(words.slice(0, 30)));
  // Words 19-21 sit 10-12 words behind the cursor: beyond maxBacktrack (8) but
  // within maxPhraseBacktrack, and three consecutive exact words anchor it.
  const phrase = update(aligner, words.slice(18, 21).map((w) => w.text).join(' '), false, 'u2');
  assert.deepEqual(phrase.tentativeWordKeys, []);
  assert.deepEqual(phrase.matchedWordKeys, keys(words.slice(18, 21)));
  assert.equal(phrase.ignoredTokenCount, 0);
  // A lone word that far back still cannot establish a repeat.
  const single = update(aligner, words[18].text, false, 'u3');
  assert.equal(single.ignoredTokenCount, 1);
  assert.deepEqual(single.matchedWordKeys, []);
  // Inside the near range a single repeated word still works as before.
  const near = update(aligner, words[24].text, false, 'u4');
  assert.deepEqual(near.matchedWordKeys, keys(words.slice(24, 25)));
});

test('a clipped leading token steps over when the following word only near-matches', () => {
  const words = verse(14, 21);
  const aligner = new QuranTranscriptAligner(words);
  update(aligner, words.slice(0, 6).map((w) => w.text).join(' '), true);
  // "قي" is not a reference form; "استكبرو" is word 7 minus one letter and the
  // next token is word 8 exactly, so the clipped opener is stepped over.
  const partial = update(aligner, 'قي استكبرو انا', false, 'u2');
  assert.deepEqual(partial.matchedWordKeys, keys(words.slice(6, 8)));
  const final = update(aligner, 'قي استكبرو انا', true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 8)));
});

test('a clipped leading token without a matching follower is not stepped over', () => {
  // Same setup, but the token after the clipped word is not word 8 exactly, so
  // the near-match has no anchor and nothing is stepped over or matched.
  const words = verse(14, 21);
  const aligner = new QuranTranscriptAligner(words);
  update(aligner, words.slice(0, 6).map((w) => w.text).join(' '), true);
  const result = update(aligner, 'قي استكبرو مغنون', false, 'u2');
  assert.deepEqual(result.matchedWordKeys, []);
  assert.equal(result.ignoredTokenCount, 3);
});

test('words heard in partials are confirmed rather than skipped by a truncated final', () => {
  const words = allFatihah();
  const aligner = flow(words);
  update(aligner, words.slice(0, 6).map((w) => w.text).join(' '), false, 'uA');
  const aFinal = update(aligner, words.slice(0, 4).map((w) => w.text).join(' '), true, 'uA');
  assert.deepEqual(aFinal.confirmedWordKeys, keys(words.slice(0, 4)));
  update(aligner, words.slice(4, 7).map((w) => w.text).join(' '), false, 'uB');
  const bFinal = update(aligner, words.slice(6, 8).map((w) => w.text).join(' '), true, 'uB');
  assert.ok(keys(words.slice(4, 8)).every((key) => bFinal.confirmedWordKeys.includes(key)));
  assert.deepEqual(bFinal.issues, []);
});

test('words absent from every partial are still reported skipped', () => {
  const words = allFatihah();
  const aligner = flow(words);
  update(aligner, words.slice(0, 4).map((w) => w.text).join(' '), false, 'uA');
  update(aligner, words.slice(0, 4).map((w) => w.text).join(' '), true, 'uA');
  update(aligner, words.slice(6, 8).map((w) => w.text).join(' '), false, 'uB');
  const result = update(aligner, words.slice(6, 8).map((w) => w.text).join(' '), true, 'uB');
  assert.deepEqual(result.issues.map((item) => `${item.kind}:${item.wordKey}`), ['skipped:1:2:1', 'skipped:1:2:2']);
});

test('hold mode still blocks when a final skips words its partials heard', () => {
  const words = allFatihah();
  const aligner = new QuranTranscriptAligner(words);
  update(aligner, words.slice(0, 6).map((w) => w.text).join(' '), false, 'uA');
  update(aligner, words.slice(0, 4).map((w) => w.text).join(' '), true, 'uA');
  update(aligner, words.slice(4, 7).map((w) => w.text).join(' '), false, 'uB');
  const result = update(aligner, words.slice(6, 8).map((w) => w.text).join(' '), true, 'uB');
  assert.equal(result.blockedWordKey, '1:2:1');
  assert.deepEqual(result.confirmedWordKeys, keys(words.slice(0, 4)));
  assert.deepEqual(result.issue, { kind: 'skipped', wordKey: '1:2:1', heardText: 'رب' });
});

test('a final that matched nothing re-aligns from its partial anchor', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, words.slice(0, 5).map((w) => w.text).join(' '), true);
  // Two junk tokens before six exact words: the partials step over them and
  // tentatively match words 6-11.
  const heard = words.slice(5, 11).map((w) => w.text).join(' ');
  const partial = update(aligner, `عشان فاضي ${heard}`, false, 'u2');
  assert.deepEqual(partial.tentativeWordKeys, keys(words.slice(5, 11)));
  // The final carries the same junk prefix plus an anchored near-miss
  // (استكبرو vs استكبروا) and continues two words beyond what the partials saw.
  // Re-aligning from the partial anchor confirms the near-miss and the new
  // words through the ordinary rules, with no step-over evidence needed.
  const nearMiss = `عشان فاضي ${words[5].text} استكبرو ${words.slice(7, 13).map((w) => w.text).join(' ')}`;
  const final = update(aligner, nearMiss, true, 'u2');
  assert.ok(keys(words.slice(5, 13)).every((key) => final.confirmedWordKeys.includes(key)));
  assert.deepEqual(final.issues, []);
  assert.equal(final.ignoredTokenCount, 2);
});

test('a final that matched nothing cannot adopt a single partial word', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, words.slice(0, 5).map((w) => w.text).join(' '), true);
  const partial = update(aligner, words[5].text, false, 'u2');
  assert.deepEqual(partial.tentativeWordKeys, keys(words.slice(5, 6)));
  const final = update(aligner, 'عشان فاضي مغنون', true, 'u2');
  assert.deepEqual(final.matchedWordKeys, []);
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 5)));
  assert.equal(final.nextWordKey, '14:21:6');
});

test('follow mode jumps the cursor forward over unrecited words proven by an exact anchor', () => {
  const words = verse(2, 255);
  assert.ok(words.length >= 40, 'fixture needs at least 40 words');
  const aligner = flow(words);
  update(aligner, words.slice(0, 3).map((w) => w.text).join(' '), true);
  const jumped = update(aligner, words.slice(10, 14).map((w) => w.text).join(' '), true, 'u2');
  assert.ok(keys(words.slice(10, 14)).every((key) => jumped.confirmedWordKeys.includes(key)));
  assert.equal(jumped.issues.length, 7);
  assert.deepEqual(jumped.issues.map((item) => item.wordKey), keys(words.slice(3, 10)));
  assert.ok(jumped.issues.every((item) => item.kind === 'skipped'));
  assert.equal(jumped.nextWordKey, keys(words.slice(14, 15))[0]);
  // The same input in hold mode changes nothing: no jump, no new words.
  const hold = new QuranTranscriptAligner(words);
  update(hold, words.slice(0, 3).map((w) => w.text).join(' '), true);
  const held = update(hold, words.slice(10, 14).map((w) => w.text).join(' '), true, 'u2');
  assert.deepEqual(held.confirmedWordKeys, keys(words.slice(0, 3)));
  assert.equal(held.nextWordKey, keys(words.slice(3, 4))[0]);
});

test('follow mode does not jump on fewer than three exact words or beyond the bound', () => {
  const words = verse(2, 255);
  const aligner = flow(words);
  update(aligner, words.slice(0, 3).map((w) => w.text).join(' '), true);
  const two = update(aligner, words.slice(10, 12).map((w) => w.text).join(' '), true, 'u2');
  assert.deepEqual(two.confirmedWordKeys, keys(words.slice(0, 3)));
  assert.equal(two.ignoredTokenCount, 2);
  const far = update(aligner, words.slice(34, 38).map((w) => w.text).join(' '), true, 'u3');
  assert.deepEqual(far.confirmedWordKeys, keys(words.slice(0, 3)));
  assert.equal(far.ignoredTokenCount, 4);
});

const texts = (words, ...tokens) => tokens.map((token) => typeof token === 'number' ? words[token].text : token).join(' ');
const range = (from, to) => Array.from({ length: to - from }, (_, index) => from + index);

test('a final with adjacent garbled words re-anchors later in the same utterance', () => {
  const words = verse(14, 21);
  const final = update(flow(words), texts(words, 0, 1, 2, 3, 'كتاب', 'قلم', ...range(6, 12)), true);
  assert.deepEqual(final.confirmedWordKeys, keys([...words.slice(0, 4), ...words.slice(6, 12)]));
  assert.deepEqual(final.issues.map((item) => `${item.kind}:${item.wordKey}`), ['different:14:21:5', 'skipped:14:21:6']);
  assert.equal(final.ignoredTokenCount, 2);
  assert.equal(final.nextWordKey, '14:21:13');
});

test('a final opening with an unexplained token re-anchors when the cursor is far behind', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, texts(words, 0, 1, 2), true);
  const final = update(aligner, texts(words, 'فاستكبروا', ...range(7, 11)), true, 'u2');
  assert.ok(keys(words.slice(7, 11)).every((key) => final.confirmedWordKeys.includes(key)));
  assert.deepEqual(final.issues.map((item) => item.wordKey), keys(words.slice(3, 7)));
  assert.equal(final.ignoredTokenCount, 1);
});

test('two inserted tokens that cross no word are reported as an added word', () => {
  const words = verse(14, 21);
  const final = update(flow(words), texts(words, 0, 1, 2, 3, 'كتاب', 'قلم', 'باب', 4, 5, 6), true);
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 7)));
  assert.deepEqual(final.issues, [{ kind: 'extra', wordKey: '14:21:5', heardText: 'كتاب' }]);
});

test('a later re-anchor needs three consecutive exact words', () => {
  const words = verse(14, 21);
  const final = update(flow(words), texts(words, 0, 1, 2, 3, 'كتاب', 'قلم', 6, 7), true);
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 4)));
  assert.equal(final.ignoredTokenCount, 4);
});

test('the later re-anchor applies to finals in follow mode only', () => {
  const words = verse(14, 21);
  const heard = texts(words, 0, 1, 2, 3, 'كتاب', 'قلم', ...range(6, 12));
  const partial = update(flow(words), heard);
  assert.deepEqual(partial.tentativeWordKeys, keys(words.slice(0, 4)));
  const hold = update(new QuranTranscriptAligner(words), heard, true);
  assert.deepEqual(hold.confirmedWordKeys, keys(words.slice(0, 4)));
});

test('a final that stops early keeps later words its own partials heard', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, texts(words, 0, 1), true);
  update(aligner, texts(words, ...range(2, 10)), false, 'u2');
  const final = update(aligner, texts(words, 2, 3, 'كتاب', 'قلم', 6, 7), true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 10)));
  assert.deepEqual(final.issues, []);
  assert.equal(final.nextWordKey, '14:21:11');
});

test('early-stop adoption ends at the first word the partials did not hear', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, texts(words, 0, 1), true);
  const partial = update(aligner, texts(words, 2, 3, 4, 5, 8, 9, 10), false, 'u2');
  assert.deepEqual(partial.tentativeWordKeys, keys([...words.slice(2, 6), ...words.slice(8, 11)]));
  const final = update(aligner, texts(words, 2, 3, 'كتاب', 'قلم'), true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 6)));
  assert.deepEqual(final.issues, []);
  // The unheard words stay ahead of the cursor for the overlapping next utterance.
  assert.equal(final.nextWordKey, '14:21:7');
  const next = update(aligner, texts(words, 5, 6, 7, 8), true, 'u3');
  assert.ok(keys(words.slice(6, 9)).every((key) => next.confirmedWordKeys.includes(key)));
  assert.deepEqual(next.issues, []);
});

test('carried-over junk before the expected words is stepped over without a report', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, texts(words, 0, 1), true);
  const final = update(aligner, texts(words, 'كتاب', 'قلم', 'باب', 'دار', 2, 3, 4), true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 5)));
  assert.deepEqual(final.issues, []);
  assert.equal(final.ignoredTokenCount, 4);
});

test('a final that stops early does not adopt a single partial word', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, texts(words, 0, 1), true);
  update(aligner, texts(words, 2, 3, 4), false, 'u2');
  const final = update(aligner, texts(words, 2, 3, 'كتاب', 'قلم'), true, 'u2');
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 4)));
  assert.equal(final.nextWordKey, '14:21:5');
});

test('a final hamza on waw before a silent alif also matches its modern spelling', () => {
  const forms = (text) => [...orthographicForms(text)];
  assert.ok(forms('ٱلضُّعَفَٰٓؤُاْ').includes(normalizeArabic('الضُّعَفَاءُ')));
  assert.ok(forms('شُرَكَٰٓؤُاْ').includes(normalizeArabic('شركاء')));
  assert.ok(forms('ٱلۡمَلَؤُاْ').includes(normalizeArabic('الملأ')));
  assert.ok(forms('يَبۡدَؤُاْ').includes(normalizeArabic('يبدأ')));
  // The written forms remain, and a damma keeps the waw seat.
  assert.ok(forms('ٱلضُّعَفَٰٓؤُاْ').includes('الضعفؤا'));
  assert.deepEqual(forms('ٱمۡرُؤٌاْ'), ['امرؤا']);
  assert.deepEqual(forms('لُؤۡلُؤٗا'), ['لؤلؤا']);
});

test('a modern-spelled hamza word anchors re-alignment like any exact word', () => {
  const words = verse(14, 21);
  const aligner = flow(words);
  update(aligner, texts(words, 0, 1, 2), true);
  const final = update(aligner, texts(words, 'فخارض', 'الضُّعَفَاءُ', 5, 6, 7), true, 'u2');
  assert.ok(keys(words.slice(4, 8)).every((key) => final.confirmedWordKeys.includes(key)));
  assert.deepEqual(final.issues.map((item) => `${item.kind}:${item.wordKey}`), ['different:14:21:4']);
});

const stableFlow = (words, options = {}) => new QuranTranscriptAligner(words, { continuePastIssues: true, stablePartialUpdates: 2, ...options });
const say = (words, from, to) => words.slice(from, to).map((word) => word.text).join(' ');

test('stable words are off by default and never confirm anything themselves', () => {
  const words = allFatihah();
  const aligner = flow(words);
  update(aligner, say(words, 0, 3), false);
  const second = update(aligner, say(words, 0, 5), false);
  assert.deepEqual(second.stableWordKeys, []);
  assert.deepEqual(second.confirmedWordKeys, []);
});

test('a word settles after two distinct partials and the newest word is held back', () => {
  const words = allFatihah();
  const aligner = stableFlow(words);
  const first = update(aligner, say(words, 0, 3), false);
  assert.deepEqual(first.stableWordKeys, []);
  const second = update(aligner, say(words, 0, 4), false);
  assert.deepEqual(second.stableWordKeys, keys(words.slice(0, 3)));
  assert.deepEqual(second.confirmedWordKeys, [], 'settling a word does not credit it');
  // Word 4 has now been matched twice and is no longer the newest; 5 and 6 are new.
  const third = update(aligner, say(words, 0, 6), false);
  assert.deepEqual(third.stableWordKeys, keys(words.slice(0, 4)));
});

test('an identical partial counts once and one partial is never enough', () => {
  const words = allFatihah();
  const aligner = stableFlow(words);
  update(aligner, say(words, 0, 4), false);
  assert.deepEqual(update(aligner, say(words, 0, 4), false).stableWordKeys, []);
  assert.deepEqual(update(aligner, say(words, 0, 4), false).stableWordKeys, []);
});

test('a word the recognizer drops from a partial starts its run again', () => {
  const words = allFatihah();
  const aligner = stableFlow(words);
  update(aligner, say(words, 0, 4), false);
  update(aligner, `${say(words, 0, 1)} كتاب`, false);
  const back = update(aligner, say(words, 0, 5), false);
  assert.deepEqual(back.stableWordKeys, keys(words.slice(0, 1)), 'only the word that never left has a long enough run');
});

test('a settled word stays settled until the final decides it', () => {
  const words = allFatihah();
  const aligner = stableFlow(words);
  update(aligner, say(words, 0, 4), false);
  update(aligner, say(words, 0, 5), false);
  const revised = update(aligner, `${say(words, 0, 1)} كتاب`, false);
  assert.deepEqual(revised.stableWordKeys, keys(words.slice(0, 4)));
  const final = update(aligner, say(words, 0, 4), true);
  assert.deepEqual(final.stableWordKeys, []);
  assert.deepEqual(final.confirmedWordKeys, keys(words.slice(0, 4)));
});

test('settled words from one utterance never leak into the next', () => {
  const words = allFatihah();
  const aligner = stableFlow(words);
  update(aligner, say(words, 0, 4), false, 'uA');
  update(aligner, say(words, 0, 5), false, 'uA');
  update(aligner, say(words, 0, 5), true, 'uA');
  const next = update(aligner, say(words, 5, 6), false, 'uB');
  assert.deepEqual(next.stableWordKeys, []);
  assert.deepEqual(next.confirmedWordKeys, keys(words.slice(0, 5)));
});

test('the hold-back is configurable and the options are validated', () => {
  const words = allFatihah();
  const aligner = stableFlow(words, { stableHoldBackWords: 0 });
  update(aligner, say(words, 0, 3), false);
  assert.deepEqual(update(aligner, say(words, 0, 3) + ' ' + say(words, 3, 4), false).stableWordKeys, keys(words.slice(0, 3)));
  assert.throws(() => stableFlow(words, { stablePartialUpdates: 9 }), RangeError);
});

test('hold mode: revealing the held word releases it without crediting it and later words follow again', () => {
  const words = allFatihah();
  const aligner = new QuranTranscriptAligner(words);
  const held = update(aligner, `${say(words, 0, 2)} ${say(words, 3, 5)}`, true, 'u1');
  assert.equal(held.blockedWordKey, '1:1:3');
  assert.deepEqual(held.confirmedWordKeys, keys(words.slice(0, 2)));
  const released = aligner.skipHeldWord();
  assert.equal(released.blockedWordKey, null);
  assert.equal(released.issue, null);
  assert.equal(released.nextWordKey, '1:1:4');
  assert.ok(!released.confirmedWordKeys.includes('1:1:3'), 'the revealed word earns no credit');
  const next = update(aligner, say(words, 3, 6), true, 'u2');
  assert.deepEqual(next.confirmedWordKeys, keys([...words.slice(0, 2), ...words.slice(3, 6)]));
  assert.equal(next.blockedWordKey, null);
});

test('hold mode: a partial block is released too, and the open phrase keeps following', () => {
  const words = allFatihah();
  const aligner = new QuranTranscriptAligner(words);
  const partial = update(aligner, `${say(words, 0, 2)} ${say(words, 3, 5)}`, false, 'u1');
  assert.equal(partial.blockedWordKey, '1:1:3');
  const released = aligner.skipHeldWord();
  assert.equal(released.blockedWordKey, null);
  assert.equal(released.nextWordKey, '1:1:4');
  const final = update(aligner, `${say(words, 0, 2)} ${say(words, 3, 6)}`, true, 'u1');
  assert.ok(keys(words.slice(3, 6)).every((key) => final.confirmedWordKeys.includes(key)));
  assert.ok(!final.confirmedWordKeys.includes('1:1:3'));
  assert.equal(final.blockedWordKey, null);
});

test('skipHeldWord does nothing when no word is held, including in keep-following mode', () => {
  const words = allFatihah();
  const aligner = flow(words);
  update(aligner, say(words, 0, 3), true, 'u1');
  const before = aligner.getSnapshot();
  assert.deepEqual(aligner.skipHeldWord(), before);
  const idle = new QuranTranscriptAligner(words);
  assert.equal(idle.skipHeldWord().nextWordKey, '1:1:1');
});

const confusionWords = () => verse(11, 44);
const confusionHeard = (heard) => [...confusionWords().slice(0, 5).map((word) => word.text), heard, ...confusionWords().slice(6, 9).map((word) => word.text)].join(' ');
const confusionKnown = () => new Set(confusionWords().flatMap((word) => [...orthographicForms(word.text)]));

// The recognizer heard Hud 11:44:6 أقلعي as أخرعي — two substitutions, both
// inside acoustic confusion classes. With the Quran vocabulary known, the
// non-word token confirms the word instead of flagging it.
test('confusion-class substitutions on a non-word confirm like a near match', () => {
  const aligner = new QuranTranscriptAligner(confusionWords(), { knownWords: confusionKnown() });
  const result = update(aligner, confusionHeard('اخرعي'), true);
  assert.ok(result.confirmedWordKeys.includes('11:44:6'));
  assert.deepEqual(result.issues, []);
});

test('a confusion-class token that is itself a canonical word stays an issue', () => {
  const aligner = new QuranTranscriptAligner(confusionWords(), { knownWords: new Set([...confusionKnown(), 'اخرعي']) });
  const result = update(aligner, confusionHeard('اخرعي'), true);
  assert.ok(!result.confirmedWordKeys.includes('11:44:6'));
});

test('without knownWords a confusion-class token keeps the old behaviour', () => {
  const aligner = new QuranTranscriptAligner(confusionWords());
  const result = update(aligner, confusionHeard('اخرعي'), true);
  assert.ok(!result.confirmedWordKeys.includes('11:44:6'));
});

test('a substitution outside every confusion class stays an issue', () => {
  const aligner = new QuranTranscriptAligner(confusionWords(), { knownWords: confusionKnown() });
  const result = update(aligner, confusionHeard('اخبعي'), true);
  assert.ok(!result.confirmedWordKeys.includes('11:44:6'));
});

test('confusion distance never applies to words shorter than four letters', () => {
  const words = confusionWords();
  const aligner = new QuranTranscriptAligner(words, { knownWords: confusionKnown() });
  const heard = [...words.slice(0, 11).map((word) => word.text), 'عري', ...words.slice(12, 14).map((word) => word.text)].join(' ');
  const result = update(aligner, heard, true);
  assert.ok(result.confirmedWordKeys.includes('11:44:11'));
  assert.ok(!result.confirmedWordKeys.includes('11:44:12'));
});

// Stop-and-wait rules found in a live recording of 14:19-22 (2026-11-11).
const ibrahimPage = () => pageWords(258);
const ibrahimFrom = (key) => { const words = ibrahimPage(); return words.slice(words.findIndex((word) => referenceWordKey(word) === key)); };

test('a word cut by a forced phrase end is counted when the next phrase opens on the words right after it', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:20:1'));
  update(aligner, 'وما ذلك على الله بعز', true, 'u1');
  assert.equal(aligner.getSnapshot().nextWordKey, '14:20:5');
  const next = update(aligner, 'وبرزوا لله جميعا', true, 'u2');
  assert.equal(next.issue, null);
  assert.equal(next.blockedWordKey, null);
  assert.ok(next.confirmedWordKeys.includes('14:20:5'));
  assert.equal(next.nextWordKey, '14:21:4');
});

test('a short or absent prefix is still an omission: the cut rule needs three heard letters', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:20:1'));
  update(aligner, 'وما ذلك على الله', true, 'u1');
  const next = update(aligner, 'وبرزوا لله جميعا', true, 'u2');
  assert.deepEqual(next.issue && { kind: next.issue.kind, wordKey: next.issue.wordKey }, { kind: 'skipped', wordKey: '14:20:5' });
  assert.ok(!next.confirmedWordKeys.includes('14:20:5'));
});

test('the cut rule lasts one utterance only', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:20:1'));
  update(aligner, 'وما ذلك على الله بعز', true, 'u1');
  update(aligner, 'كلام آخر', true, 'u2');
  const next = update(aligner, 'وبرزوا لله جميعا', true, 'u3');
  assert.equal(next.issue?.wordKey, '14:20:5');
  assert.ok(!next.confirmedWordKeys.includes('14:20:5'));
});

test('a carried real word before the held word is stepped over when three exact words follow', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:21:1'));
  const held = update(aligner, 'وبرزوا لله جميعا فقال الضعفاء للذين سوءا', true, 'u1');
  assert.equal(held.issue?.wordKey, '14:21:7');
  const repaired = update(aligner, 'الذين استكبروا إنا كنا لكم', true, 'u2');
  assert.equal(repaired.issue, null);
  assert.equal(repaired.nextWordKey, '14:21:11');
});

test('two words replaced one for one before the text resumes hold at the first of them', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:21:28'));
  const snapshot = update(aligner, 'أجزعنا أم صبرنا وما هذا من محيص', true, 'u1');
  assert.deepEqual(snapshot.issue && { kind: snapshot.issue.kind, wordKey: snapshot.issue.wordKey }, { kind: 'different', wordKey: '14:21:31' });
  assert.equal(snapshot.blockedWordKey, '14:21:31');
  assert.ok(!snapshot.confirmedWordKeys.includes('14:21:33'), 'words after the held word earn no credit');
});

test('reading on from a later verse holds at the missed word instead of staying silent', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:21:28'));
  update(aligner, 'أجزعنا أم صبرنا', true, 'u1');
  const snapshot = update(aligner, 'وقال الشيطان لما قضي الأمر إن الله وعدكم', true, 'u2');
  assert.deepEqual(snapshot.issue && { kind: snapshot.issue.kind, wordKey: snapshot.issue.wordKey }, { kind: 'skipped', wordKey: '14:21:31' });
  assert.equal(snapshot.blockedWordKey, '14:21:31');
  assert.equal(snapshot.matchedWordKeys.length, 0);
});

test('two later exact words are not enough to hold far ahead, and partials never raise the far hold', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:21:28'));
  update(aligner, 'أجزعنا أم صبرنا', true, 'u1');
  assert.equal(update(aligner, 'وقال الشيطان', true, 'u2').issue, null);
  assert.equal(update(aligner, 'وقال الشيطان لما قضي الأمر', false, 'u3').issue, null);
});

test('a hard-cut final never reports its garbled last word, and the next phrase can supply or pass it', () => {
  const garbled = 'وبرزوا لله جميعا فقال الضعفاء للذين سوءا';
  const plain = new QuranTranscriptAligner(ibrahimFrom('14:21:1'));
  assert.equal(plain.update({ utteranceId: 'u1', text: garbled, isFinal: true }).issue?.wordKey, '14:21:7');

  const supplied = new QuranTranscriptAligner(ibrahimFrom('14:21:1'));
  const cut = supplied.update({ utteranceId: 'u1', text: garbled, isFinal: true, hardCut: true });
  assert.equal(cut.issue, null);
  assert.equal(cut.blockedWordKey, null);
  assert.equal(cut.nextWordKey, '14:21:7');
  assert.ok(!cut.confirmedWordKeys.includes('14:21:7'), 'the garbled word is not credited by the cut final itself');
  assert.equal(supplied.update({ utteranceId: 'u2', text: 'استكبروا إنا كنا لكم', isFinal: true }).nextWordKey, '14:21:11');

  const passed = new QuranTranscriptAligner(ibrahimFrom('14:21:1'));
  passed.update({ utteranceId: 'u1', text: garbled, isFinal: true, hardCut: true });
  const after = passed.update({ utteranceId: 'u2', text: 'إنا كنا لكم', isFinal: true });
  assert.equal(after.issue, null);
  assert.ok(after.confirmedWordKeys.includes('14:21:7'), 'a word garbled by the cut counts when speech resumes right after it');
});

test('a hard cut with no leftover token does not excuse a skipped word, and the mark is ignored on partials', () => {
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:21:1'));
  aligner.update({ utteranceId: 'u1', text: 'وبرزوا لله جميعا فقال الضعفاء للذين', isFinal: true, hardCut: true });
  const after = aligner.update({ utteranceId: 'u2', text: 'إنا كنا لكم', isFinal: true });
  assert.deepEqual(after.issue && { kind: after.issue.kind, wordKey: after.issue.wordKey }, { kind: 'skipped', wordKey: '14:21:7' });

  const partial = new QuranTranscriptAligner(ibrahimFrom('14:21:1'));
  partial.update({ utteranceId: 'u1', text: 'وبرزوا لله جميعا فقال الضعفاء للذين سوءا', isFinal: false, hardCut: true });
  assert.equal(partial.update({ utteranceId: 'u1', text: 'وبرزوا لله جميعا فقال الضعفاء للذين سوءا', isFinal: true }).issue?.wordKey, '14:21:7');
});

test('a word split by a hard cut counts when its leftover pieces open the next phrase', () => {
  // Recorded 2026-11-12: the cut landed inside "والأرض" (14:19:7).
  const aligner = new QuranTranscriptAligner(ibrahimFrom('14:19:1'));
  const cut = aligner.update({ utteranceId: 'u1', text: 'ألم تر أن الله خلق السماوات وبالحق', isFinal: true, hardCut: true });
  assert.equal(cut.issue, null);
  assert.equal(cut.nextWordKey, '14:19:7');
  const after = aligner.update({ utteranceId: 'u2', text: 'ويرجى الأرض بالحق إن يشأ يذهبكم ويأت بخلق جديد', isFinal: true, hardCut: true });
  assert.equal(after.issue, null);
  assert.equal(after.blockedWordKey, null);
  assert.ok(after.confirmedWordKeys.includes('14:19:7'));
  assert.equal(after.nextWordKey, '14:20:1');
});

test('a word with a real dagger alif and a final alif maqsura matches its modern spelling exactly', () => {
  assert.ok(orthographicForms('سُكَٰرَىٰ').has(normalizeArabic('سكارى')));
  assert.ok(orthographicForms('تَعَٰلَىٰ').has(normalizeArabic('تعالى')));
  assert.ok(orthographicForms('عَلَىٰ').has(normalizeArabic('على')));
  // Recorded 2026-11-12 (22:2): the carried overlap opened on a clipped "ترى".
  const words = pageWords(332);
  const aligner = new QuranTranscriptAligner(words.slice(words.findIndex((word) => referenceWordKey(word) === '22:2:8')));
  aligner.update({ utteranceId: 'u1', text: 'وتضع كل ذات حمل حملها وترى الناس', isFinal: true, hardCut: true });
  const after = aligner.update({ utteranceId: 'u2', text: 'ترى الناس سكارى وما هم بسكارى ولكن عذاب الله', isFinal: true, hardCut: true });
  assert.equal(after.issue, null);
  assert.equal(after.nextWordKey, '22:2:22');
});

test('a final alif that is silent when reading on is not required', () => {
  // The words as the mushaf data spells them, mark order included.
  const reference = JSON.parse(readFileSync(new URL('../../quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8')).words;
  const written = (bare) => { const word = reference.find((text) => normalizeArabic(text) === bare && /\u064e\u0627[\u06e0\u0652]?$/u.test(text)); assert.ok(word, bare); return orthographicForms(word); };
  for (const [bare, joined] of [['لكنا', 'لكن'], ['وثمودا', 'وثمود'], ['الظنونا', 'الظنون'], ['قواريرا', 'قوارير']]) {
    assert.ok(written(bare).has(bare), bare); assert.ok(written(bare).has(joined), joined);
  }
  assert.deepEqual([...written('انا')], ['انا']);
  assert.deepEqual([...written('وانا')], ['وانا']);
  assert.equal(written('ركبا').has('ركب'), false); // a dual's alif is pronounced
});
