// A wrong word with nothing correct after it must still be reported.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FollowSession, soundsLike } from '../public/offline-recitation/follow/follow-tracker.mjs';

const forms = [['لعلهم'], ['يتفكرون'], ['هو'], ['الله']];
// A follower that stays after the first word while the model reads `heard`.
function session(heard, sure = -0.1) {
  const follower = { base: 0, position: 0, heardUntil: 1, forms,
    update: () => ({ reached: [], voiced: true, wentBack: false, evidence: () => null, heardSince: () => ({ words: heard, sure }) }) };
  return new FollowSession(follower);
}
const run = (live, updates) => Array.from({ length: updates }, () => live.update(new Float32Array(0), 0, 2).results).flat();

test('a different word that stays is reported once, in the next word\'s place', () => {
  const results = run(session(['يعلمون']), 8);
  assert.equal(results.length, 1);
  assert.deepEqual([results[0].text, results[0].wrongAt, results[0].isFinal], ['يعلمون', 1, true]);
});

test('a pause reports it sooner', () => {
  const live = session(['يعلمون']);
  assert.equal(run(live, 2).length, 0);
  assert.equal(live.silence().length, 1);
});

test('the next word half said, a repeat, or an unsure reading is not a mistake', () => {
  for (const live of [session(['يتفك']), session(['لعلهم']), session(['لعلهم', 'يتفكرون']), session(['يعلمون'], -2)]) {
    assert.deepEqual(run(live, 8), []);
    assert.deepEqual(live.silence(), []);
  }
});

test('one letter of difference in the model reading is allowed', () => {
  assert.equal(soundsLike('يتفكرن', ['يتفكرون']), true);
  assert.equal(soundsLike('يعلمون', ['يتفكرون']), false);
});
