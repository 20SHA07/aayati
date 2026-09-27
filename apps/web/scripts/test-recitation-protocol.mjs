// Actual session packet handling, without an ASR substitute or browser audio mock.
// Run: node --experimental-strip-types --test scripts/test-recitation-protocol.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { RecitationResultGate } from '../app/use-offline-recitation.ts';
import { QuranTranscriptAligner, referenceWordKey } from '../../../packages/recitation-core/src/recitation-alignment.ts';

const packet = (text, utteranceId = 0, isFinal = false, sessionId = 'current') => ({ type: 'result', text, utteranceId, isFinal, sessionId });

test('only explicitly scoped, well-formed result packets enter the session', () => {
  const gate = new RecitationResultGate();
  assert.equal(gate.accept(packet('بسم')), null);
  gate.begin('current');
  for (const message of [packet('بسم', 0, false, 'old'), { ...packet('بسم'), sessionId: undefined }, { ...packet('بسم'), utteranceId: undefined }, { ...packet('بسم'), utteranceId: -1 }, { ...packet('بسم'), isFinal: 'true' }, { ...packet('بسم'), text: null }, { ...packet('بسم'), type: 'ready' }]) assert.equal(gate.accept(message), null);
  assert.deepEqual(gate.accept(packet('بسم')), { text: 'بسم', utteranceId: 'current:0', isFinal: false });
});

test('duplicate partials, finals, and late changed finals cannot reopen an utterance', () => {
  const gate = new RecitationResultGate();
  gate.begin('current');
  assert.ok(gate.accept(packet('بسم الله')));
  assert.equal(gate.accept(packet('بسم الله')), null);
  assert.ok(gate.accept(packet('بسم الله', 0, true)));
  assert.equal(gate.accept(packet('بسم الله', 0, true)), null);
  assert.equal(gate.accept(packet('بسم الله الرحمن الرحيم', 0, true)), null);
  assert.equal(gate.accept(packet('بسم', 0, false)), null);
});

test('late older utterances are rejected even when their first packet was never seen', () => {
  const gate = new RecitationResultGate();
  gate.begin('current');
  assert.ok(gate.accept(packet('بسم', 0, true)));
  assert.ok(gate.accept(packet('الله الرحمن', 2)));
  assert.equal(gate.accept(packet('الله', 1, true)), null);
  assert.equal(gate.accept(packet('بسم الله الرحمن الرحيم', 0)), null);
});

test('string utterance IDs retain the same replacement and retirement rules', () => {
  const gate = new RecitationResultGate();
  gate.begin('current');
  assert.ok(gate.accept(packet('بسم', 'first')));
  assert.ok(gate.accept(packet('بسم الله', 'second')));
  assert.equal(gate.accept(packet('بسم الله الرحمن', 'first', true)), null);
});

test('empty partial and final corrections are delivered instead of retaining stale text', () => {
  const gate = new RecitationResultGate();
  gate.begin('current');
  gate.accept(packet('بسم الله'));
  assert.equal(gate.accept(packet('')).text, '');
  assert.equal(gate.accept(packet('', 0, true)).text, '');
});

test('cancellation retires the session and a fresh session can reuse numeric utterance zero', () => {
  const gate = new RecitationResultGate();
  gate.begin('current');
  gate.accept(packet('بسم الله', 0, true));
  gate.begin(null);
  assert.equal(gate.accept(packet('بسم الله الرحمن', 1, true)), null);
  gate.begin('replacement');
  assert.equal(gate.accept(packet('بسم الله الرحمن', 1, true)), null);
  assert.equal(gate.accept(packet('الحمد', 0, false, 'replacement')).utteranceId, 'replacement:0');
});

test('real ASR correction packets confirm only the completed canonical verse once', () => {
  const page = JSON.parse(readFileSync(new URL('../public/quran-pages-v1/604.json', import.meta.url), 'utf8'));
  const words = page.words.filter((word) => word.charType === 'word' && word.chapterId === 112 && word.verseId === 1);
  const aligner = new QuranTranscriptAligner(words);
  const gate = new RecitationResultGate();
  gate.begin('current');
  // Real Husary 112:1 model outputs at 2s, 4s, and the completed phrase.
  for (const text of ['قُلْ هُوَ', 'قُلْ هُوَ اللَّهُ أَعْلَمُ']) {
    const accepted = gate.accept(packet(text));
    assert.deepEqual(aligner.update(accepted).confirmedWordKeys, []);
  }
  const final = packet('قُلْ هُوَ اللَّهُ أَحَدٌ', 0, true);
  assert.deepEqual(aligner.update(gate.accept(final)).confirmedWordKeys, words.map(referenceWordKey));
  assert.equal(gate.accept(final), null);
  assert.deepEqual(aligner.getSnapshot().confirmedWordKeys, words.map(referenceWordKey));
});
