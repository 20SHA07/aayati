import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { buildScorecard, distribution, markdown, transcriptScore } from './recitation-quality-scorecard.mjs';
import { referenceOrdinal } from '../../../packages/recitation-core/src/recitation-reference.ts';

const text = JSON.parse(fs.readFileSync(new URL('../../../packages/quran-data/assets/quran-reference-v1.json', import.meta.url), 'utf8')).words;
const keys = verse => Array.from({ length: [4, 2, 4, 5][verse - 1] }, (_, i) => `112:${verse}:${i + 1}`);
const passage = [1, 2, 3, 4].flatMap(keys);
const say = list => list.map(key => text[referenceOrdinal(key)]).join(' ');
const event = (id, list, final = true, ms = 1000) => ({ utteranceId: id, text: say(list), isFinal: final, simulatedAvailableMs: ms, audioSeconds: ms / 1000 - .2 });
function card(results, options = {}) {
  const fixture = { id: 'case', expectedWordKeys: passage, spokenWordKeys: passage, durationSeconds: 10, ...options.fixture };
  const annotation = { truth: 'constructed-control', spokenWordSequence: fixture.spokenWordKeys, ...options.annotation };
  return buildScorecard({ scenarios: [{ name: 'case', results }] }, { fixtures: [fixture] }, { fixtures: { case: annotation } }, text, options.paced ?? []);
}

test('spoken sequence scoring does not penalize a deliberately omitted verse', () => {
  const spoken = [1, 3, 4].flatMap(keys);
  assert.equal(transcriptScore(spoken.map(key => text[referenceOrdinal(key)]), say(spoken)).wordErrorRate, 0);
  const result = card([event(0, keys(1)), event(1, [...keys(3), ...keys(4)], true, 3000)], { fixture: { spokenWordKeys: spoken }, annotation: { omittedWordKeys: keys(2), spokenWordSequence: spoken } });
  assert.deepEqual(result.scenarios[0].wordKeys.detectedOmissions, keys(2));
  assert.equal(result.scenarios[0].counts.falseCredit, 0);
  assert.equal(result.scenarios[0].transcript.wordErrorRate, 0);
  assert.equal(result.summary.status, 'pass');
});

test('allowed repetitions count as transcript occurrences but never duplicate canonical credit', () => {
  const sequence = [1, 2, 2, 3, 4].flatMap(keys);
  const result = card([1, 2, 2, 3, 4].map((verse, i) => event(i, keys(verse), true, (i + 1) * 1000)), { annotation: { spokenWordSequence: sequence, recovery: { afterAudioSeconds: 2.8, targetWordKeys: keys(3) } } });
  assert.equal(result.scenarios[0].transcript.expectedOccurrences, 17);
  assert.equal(result.scenarios[0].transcript.wordErrorRate, 0);
  assert.equal(result.scenarios[0].counts.confirmedUniqueWords, 15);
  assert.equal(result.scenarios[0].recoveryAfterRepeat.resultIndex, 3);
});

test('substitutions, deletions and insertions use conventional edit counts', () => {
  assert.deepEqual(transcriptScore(['قل', 'هو', 'الله', 'احد'], 'قل الله الصمد'), { expectedOccurrences: 4, predictedOccurrences: 3, matches: 2, substitutions: 1, deletions: 1, insertions: 0, wordErrorRate: .5 });
  assert.equal(transcriptScore(['الله'], 'الله الله').insertions, 1);
});

test('provisional recording failures do not enter trusted quality totals', () => {
  const result = card([], { annotation: { truth: 'provisional', note: 'Visible passage only; not acoustic truth.' } });
  assert.equal(result.scenarios[0].status, 'provisional');
  assert.equal(result.summary.trustedCounts.missedSpoken, 0);
  assert.equal(result.summary.provisionalScenarios, 1);
  assert.equal(result.summary.status, 'incomplete');
});

test('partials never become durable credit or durable review flags', () => {
  const result = card([event(0, keys(1), false)]).scenarios[0];
  assert.equal(result.counts.confirmedUniqueWords, 0);
  assert.equal(result.counts.falseFlaggedUniqueWordsEver, 0);
  assert.equal(result.timing.firstCreditAvailableMs, null);
  assert.equal(result.timing.wordEndToAlignmentAvailableMs, null);
});

test('journal counts a repaired false flag separately from unresolved flags', () => {
  const target = [...keys(1), ...keys(2)];
  // The recognizer drops 112:1:2 between two anchored neighbours: an omission
  // the aligner reports, then the reciter re-reads it with its neighbours.
  const result = card([event(0, [keys(1)[0], ...keys(1).slice(2), ...keys(2)]), event(1, keys(1).slice(0, 3), true, 3000)], { fixture: { expectedWordKeys: target, spokenWordKeys: target } }).scenarios[0];
  assert.ok(result.wordKeys.falseFlagsEver.includes('112:1:2'));
  assert.ok(!result.wordKeys.falseFlagsUnresolved.includes('112:1:2'));
});

test('unrelated speech uses its own ASR truth while selected passage earns no credit', () => {
  const speech = ['1:1:1', '1:1:2', '1:1:3', '1:1:4'];
  const result = card([event(0, speech)], { fixture: { spokenWordKeys: [] }, annotation: { spokenWordSequence: speech } }).scenarios[0];
  assert.equal(result.counts.confirmedUniqueWords, 0);
  assert.equal(result.counts.labeledOmissions, 0);
  assert.equal(result.transcript.wordErrorRate, 0);
});

test('unspoken credit fails the control check instead of disappearing into a zero denominator', () => {
  const result = card([event(0, passage)], { fixture: { spokenWordKeys: [] }, annotation: { spokenWordSequence: [] } });
  assert.equal(result.scenarios[0].counts.falseCredit, 15);
  assert.equal(result.scenarios[0].transcript.wordErrorRate, null);
  assert.equal(result.summary.status, 'fail');
  assert.ok(result.scenarios[0].failures.includes('credit-for-unspoken-words'));
});

test('independent word boundaries measure first alignment visibility and retain early cases', () => {
  const target = keys(1);
  const result = card([event(0, target.slice(0, 2), false, 1000), event(0, target, true, 2000)], { fixture: { expectedWordKeys: target, spokenWordKeys: target }, annotation: { wordEndSeconds: { '112:1:1': .8, '112:1:2': 1.2, '112:1:3': 1.4, '112:1:4': 1.8 } } }).scenarios[0];
  assert.equal(result.timing.wordEndToAlignmentAvailableMs.p50, 200);
  assert.equal(result.timing.wordEndToAlignmentAvailableMs.p95, 600);
  assert.deepEqual(result.timing.wordEndToAlignmentAvailableMs.missingOrEarlyWordKeys, ['112:1:2']);
});

test('missing cases are incomplete and duplicate cases cannot inflate totals', () => {
  const fixture = { id: 'case', expectedWordKeys: passage, spokenWordKeys: passage };
  const run = { name: 'case', results: [] };
  const annotations = { fixtures: { case: { truth: 'constructed-control' } } };
  assert.equal(buildScorecard({ scenarios: [run] }, { fixtures: [fixture, { ...fixture, id: 'missing' }] }, annotations, text).summary.status, 'incomplete');
  assert.throws(() => buildScorecard({ scenarios: [run, run] }, { fixtures: [fixture] }, annotations, text), /Duplicate/);
});

test('empty timing and absent transcript truth stay unavailable instead of perfect', () => {
  assert.deepEqual(distribution([]), { samples: 0, p50: null, p95: null, max: null });
  const result = card([{ utteranceId: 0, text: say(passage), isFinal: true }], { annotation: { spokenWordSequence: undefined } });
  assert.equal(result.scenarios[0].transcript, null);
  assert.equal(result.scenarios[0].timing.firstCreditAvailableMs, null);
  assert.match(markdown(result), /unavailable unless independently labeled/);
});

test('paced clocks stay separate from virtual replay clocks', () => {
  const result = card([event(0, passage)], { paced: [{ name: 'case', results: [{ utteranceId: 0, text: say(passage), isFinal: true, receivedMs: 2500 }], maxQueuedSeconds: .4, maxAcknowledgementMs: 200 }] });
  assert.equal(result.pacedScenarios[0].timing.firstCreditAvailableMs, 2500);
  assert.equal(result.pacedScenarios[0].timing.resultDelayFromLatestFedAudioMs.samples, 0);
  assert.equal(result.scenarios[0].timing.firstCreditAvailableMs, 1000);
  assert.equal(result.pacedSummary.status, 'pass');
});

test('a failing paced control cannot be hidden by a passing offline control', () => {
  const result = card([event(0, passage)], { paced: [{ name: 'case', results: [] }] });
  assert.equal(result.summary.status, 'pass');
  assert.equal(result.pacedSummary.status, 'fail');
});

test('missing truth labels and contradictory omissions are rejected', () => {
  assert.throws(() => card([], { annotation: { truth: undefined } }), /truth annotation/);
  assert.throws(() => card([], { annotation: { omittedWordKeys: [passage[0]] } }), /Invalid omission/);
});

test('non-monotonic clocks and replayed completed utterances are rejected', () => {
  assert.throws(() => card([event(0, keys(1), false, 2000), event(0, keys(1), true, 1000)]), /Non-monotonic/);
  assert.throws(() => card([event(0, keys(1)), event(0, keys(1), true, 2000)]), /completed utterance/);
});
