// Unit checks for the shared tajweed quiz logic (packages/recitation-core).
// Uses hand-built markup plus a pass over the real generated asset.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  QUIZZABLE_RULES, TAJWEED_FAMILIES, buildTajweedQuestion, checkTajweedAnswer,
  createTajweedQuestionBag, quizRule, recordTajweedResult, tajweedAccuracy,
  tajweedQuestionCandidates, tajweedDrillCandidates, tajweedRulesIn, tajweedScopeKey, validTajweedBag,
  validTajweedScores, validTajweedScope,
} from '../src/tajweed.ts';
import { VERSE_WORD_COUNTS } from '../src/quran-word-index.js';

const pkgDir = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const asset = JSON.parse(readFileSync(join(pkgDir, '../quran-data/assets/tajweed-v1.json'), 'utf8'));

const seeded = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 0x100000000; };

test('quizRule folds the two obligatory-madd spellings and rejects unknowns', () => {
  assert.equal(quizRule('madda_obligatory_monfasel'), 'madda_obligatory');
  assert.equal(quizRule('madda_obligatory_mottasel'), 'madda_obligatory');
  assert.equal(quizRule('custom_alef_maksora'), null);
  assert.equal(quizRule('custom-alef-maksora'), null);
  assert.equal(quizRule('izhar'), null);
  assert.equal(quizRule('not_a_rule'), null);
  assert.equal(quizRule(null), null);
  assert.equal(quizRule('qalaqah'), 'qalaqah');
});

test('tajweedRulesIn lists distinct quizzable rules in first-appearance order', () => {
  assert.deepEqual(tajweedRulesIn('[ham_wasl:ٱ][laam_shamsiyah:ل]رَّحْمَ[madda_normal:ـٰ]نِ'), ['ham_wasl', 'laam_shamsiyah', 'madda_normal']);
  assert.deepEqual(tajweedRulesIn('[madda_obligatory_monfasel:ـٰ][madda_obligatory_mottasel:ا]'), ['madda_obligatory']);
  assert.deepEqual(tajweedRulesIn('بِسْمِ'), []);
  assert.deepEqual(tajweedRulesIn('[izhar:نْ]x[qalaqah:ق]'), ['qalaqah']);
});

test('candidates cover identify and find ids, honor the 25-word cap and family/chapter filters', () => {
  const words = {
    '1:1:1': '[ham_wasl:ٱ]للَّهِ',
    '1:1:2': 'plain',
    '1:1:3': '[qalaqah:ب][custom_alef_maksora:ى]',
    '1:2:1': '[ikhafa:ن]x',
    '999:1:1': '[qalaqah:ب]', // non-canonical keys are never iterated
  };
  const all = tajweedQuestionCandidates(words, { family: 'all', chapterId: 1 });
  // Chapter 1 verses: [4,4,2,...] — markup above sits in verses 1–2.
  assert.deepEqual(all, [
    'identify:1:1:1:0',
    'identify:1:1:3:0',
    'find:1:1:ham_wasl',
    'find:1:1:qalaqah',
    'identify:1:2:1:0',
    'find:1:2:ikhafa',
  ]);
  const madd = tajweedQuestionCandidates(words, { family: 'madd', chapterId: 1 });
  assert.deepEqual(madd, []);
  const articulation = tajweedQuestionCandidates(words, { family: 'articulation', chapterId: 1 });
  assert.deepEqual(articulation, ['identify:1:1:3:0', 'find:1:1:qalaqah']);
  assert.equal(tajweedQuestionCandidates(words, { family: 'all', chapterId: 2 }).length, 0);
  assert.throws(() => tajweedQuestionCandidates(words, { family: 'nope', chapterId: 1 }), RangeError);
});

test('find candidates are skipped for ayahs longer than 25 words', () => {
  // 2:181 has more than 25 words; put markup on its first word.
  const longVerse = 2 * 1000; // locate a long verse deterministically
  assert.ok(longVerse > 0);
  const chapter = 2;
  const verse = VERSE_WORD_COUNTS[chapter - 1].findIndex((count) => count > 25) + 1;
  assert.ok(verse >= 1);
  const words = { [`${chapter}:${verse}:1`]: '[qalaqah:ب]' };
  const candidates = tajweedQuestionCandidates(words, { family: 'all', chapterId: chapter });
  assert.deepEqual(candidates, [`identify:${chapter}:${verse}:1:0`]);
});

test('createTajweedQuestionBag samples without replacement and validates the limit', () => {
  const candidates = ['identify:1:1:1:0', 'identify:1:1:2:0', 'find:1:1:ikhafa', 'identify:1:2:1:0', 'find:1:2:qalaqah'];
  const bag = createTajweedQuestionBag(candidates, 3, seeded(7));
  assert.equal(bag.length, 3);
  assert.equal(new Set(bag).size, 3);
  for (const id of bag) assert.ok(candidates.includes(id));
  assert.deepEqual(createTajweedQuestionBag(candidates, 40, seeded(1)).sort(), [...candidates].sort());
  assert.deepEqual(createTajweedQuestionBag(candidates, 3, seeded(7)), bag, 'same seed, same draw');
  for (const bad of [0, -1, 201, 2.5, 'x']) assert.throws(() => createTajweedQuestionBag(candidates, bad), RangeError);
});

test('buildTajweedQuestion builds an identify question with answer-in-choices and family-first distractors', () => {
  const ayah = [
    { key: '1:1:1', marked: 'بِسۡمِ' },
    { key: '1:1:2', marked: '[ham_wasl:ٱ]للَّهِ' },
    { key: '1:1:3', marked: '[madda_normal:ـٰ][ham_wasl:ٱ]x' },
  ];
  const question = buildTajweedQuestion('identify:1:1:3:0', ayah, seeded(11));
  assert.equal(question.kind, 'identify');
  assert.equal(question.wordKey, '1:1:3');
  assert.equal(question.answer, 'madda_normal');
  assert.equal(question.choices.length, 4);
  assert.equal(new Set(question.choices).size, 4);
  assert.ok(question.choices.includes('madda_normal'));
  const family = TAJWEED_FAMILIES.find((item) => item.id === 'madd').rules;
  const otherFamilyChoices = question.choices.filter((rule) => !family.includes(rule));
  assert.ok(otherFamilyChoices.length <= 1, 'same-family rules fill the first three distractor slots');
});

test('buildTajweedQuestion falls back to other families for thin families', () => {
  const ayah = [{ key: '1:1:1', marked: '[qalaqah:ب]' }];
  const question = buildTajweedQuestion('identify:1:1:1:0', ayah, seeded(3));
  assert.equal(question.choices.length, 4);
  assert.equal(new Set(question.choices).size, 4);
  assert.ok(question.choices.includes('qalaqah'));
});

test('buildTajweedQuestion builds a find question with all carrier keys', () => {
  const ayah = [
    { key: '112:4:1', marked: 'وَلَمۡ' },
    { key: '112:4:2', marked: 'يَك[idgham_wo_ghunnah:ُن]' },
    { key: '112:4:3', marked: '[idgham_wo_ghunnah:ل]َّهُ[madda_normal:ۥ]' },
    { key: '112:4:4', marked: null },
  ];
  const question = buildTajweedQuestion('find:112:4:idgham_wo_ghunnah', ayah);
  assert.equal(question.kind, 'find');
  assert.equal(question.chapterId, 112);
  assert.equal(question.verseId, 4);
  assert.deepEqual(question.answer, ['112:4:2', '112:4:3']);
  assert.equal(question.words.length, 4);
});

test('buildTajweedQuestion rejects malformed ids and missing words or spans', () => {
  const ayah = [{ key: '1:1:1', marked: '[qalaqah:ب]' }];
  for (const bad of ['', 'x', 'identify:1:1:1', 'find:1:1:not_a_rule', 'identify:1:1:1:9', 'identify:1:1:2:0', 'find:1:1:ikhafa']) {
    assert.throws(() => buildTajweedQuestion(bad, ayah), RangeError, bad);
  }
});

test('checkTajweedAnswer reports correct, missed and extra for both kinds', () => {
  const identify = { kind: 'identify', id: 'identify:1:1:1:0', wordKey: '1:1:1', marked: '[qalaqah:ب]', spanIndex: 0, answer: 'qalaqah', choices: ['qalaqah', 'ghunnah', 'ikhafa', 'iqlab'] };
  assert.deepEqual(checkTajweedAnswer(identify, 'qalaqah'), { correct: true, missed: [], extra: [] });
  assert.deepEqual(checkTajweedAnswer(identify, 'ghunnah'), { correct: false, missed: ['qalaqah'], extra: ['ghunnah'] });
  const find = { kind: 'find', id: 'find:1:1:qalaqah', chapterId: 1, verseId: 1, rule: 'qalaqah', words: [], answer: ['1:1:1', '1:1:3'] };
  assert.deepEqual(checkTajweedAnswer(find, ['1:1:3', '1:1:1']), { correct: true, missed: [], extra: [] });
  assert.deepEqual(checkTajweedAnswer(find, ['1:1:1']), { correct: false, missed: ['1:1:3'], extra: [] });
  assert.deepEqual(checkTajweedAnswer(find, ['1:1:1', '1:1:3', '1:1:2']), { correct: false, missed: [], extra: ['1:1:2'] });
});

test('scores record immutably, validate, and aggregate per family', () => {
  let scores = {};
  scores = recordTajweedResult(scores, 'qalaqah', true, '2026-01-01T00:00:00Z');
  scores = recordTajweedResult(scores, 'qalaqah', false, '2026-01-02T00:00:00Z');
  scores = recordTajweedResult(scores, 'ikhafa', true, '2026-01-03T00:00:00Z');
  assert.deepEqual(scores.qalaqah, { asked: 2, correct: 1, updatedAt: '2026-01-02T00:00:00Z' });
  assert.deepEqual(tajweedAccuracy(scores, 'articulation'), { asked: 2, correct: 1 });
  assert.deepEqual(tajweedAccuracy(scores, 'all'), { asked: 3, correct: 2 });
  assert.deepEqual(tajweedAccuracy(scores, 'madd'), { asked: 0, correct: 0 });
  assert.ok(validTajweedScores(scores));
  for (const bad of [null, [], { qalaqah: { asked: 1, correct: 2, updatedAt: 'x' } }, { qalaqah: { asked: '1', correct: 1, updatedAt: 'x' } }, { qalaqah: { asked: 1, correct: 1 } }]) {
    assert.ok(!validTajweedScores(bad));
  }
});

test('scope helpers validate and key consistently', () => {
  assert.equal(tajweedScopeKey({ family: 'all', chapterId: null }), 'all:all');
  assert.equal(tajweedScopeKey({ family: 'madd', chapterId: 112 }), 'madd:112');
  assert.ok(validTajweedScope({ family: 'all', chapterId: null }));
  assert.ok(validTajweedScope({ family: 'nun-sakinah', chapterId: 1 }));
  for (const bad of [null, {}, { family: 'nope', chapterId: null }, { family: 'madd', chapterId: 0 }, { family: 'madd', chapterId: 115 }, { family: 'madd', chapterId: 1.5 }]) {
    assert.ok(!validTajweedScope(bad));
  }
});

test('validTajweedBag accepts well-formed unique ids and enforces membership when given', () => {
  const bag = ['identify:1:1:1:0', 'find:1:1:ikhafa'];
  assert.ok(validTajweedBag(bag, null));
  assert.ok(validTajweedBag(bag, new Set(bag)));
  assert.ok(!validTajweedBag(bag, new Set([bag[0]])));
  assert.ok(!validTajweedBag([...bag, bag[0]], null));
  assert.ok(!validTajweedBag(['nonsense'], null));
  assert.ok(!validTajweedBag('identify:1:1:1:0', null));
});

test('drill candidates are unique word keys in canonical order carrying an in-scope rule', () => {
  const words = {
    '1:1:1': '[ham_wasl:ٱ]x',
    '1:1:2': 'plain',
    '1:1:3': '[qalaqah:ب][madda_normal:ـٰ]',
    '1:2:1': '[ikhafa:ن]x',
    '999:1:1': '[qalaqah:ب]',
  };
  assert.deepEqual(tajweedDrillCandidates(words, { family: 'all', chapterId: 1 }), ['1:1:1', '1:1:3', '1:2:1']);
  assert.deepEqual(tajweedDrillCandidates(words, { family: 'madd', chapterId: 1 }), ['1:1:3']);
  assert.deepEqual(tajweedDrillCandidates(words, { family: 'articulation', chapterId: 1 }), ['1:1:3']);
  assert.deepEqual(tajweedDrillCandidates(words, { family: 'all', chapterId: 2 }), []);
  assert.throws(() => tajweedDrillCandidates(words, { family: 'nope', chapterId: null }), RangeError);
  const real = tajweedDrillCandidates(asset.words, { family: 'madd', chapterId: 112 });
  assert.ok(real.length > 0 && real.every((key) => key.startsWith('112:')));
});

test('every raw rule in the generated asset is quizzable or intentionally ignored', () => {
  const allowed = new Set(QUIZZABLE_RULES);
  for (const rule of asset.rules) {
    const mapped = quizRule(rule) ?? quizRule(rule.replaceAll('-', '_'));
    assert.ok(mapped === null || allowed.has(mapped), `${rule} must map to a quizzable rule or null`);
  }
  const candidates = tajweedQuestionCandidates(asset.words, { family: 'madd', chapterId: 112 });
  assert.ok(candidates.length > 0, 'chapter 112 has madd questions');
  assert.ok(candidates.some((id) => id.startsWith('identify:112:')));
});
