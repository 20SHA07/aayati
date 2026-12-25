import assert from 'node:assert/strict';
import test from 'node:test';
import { FollowSession } from '../public/offline-recitation/follow/follow-tracker.mjs';

const VOICED = { reached: [], wentBack: false, voiced: true, inside: null, insideFraction: 0, evidence: () => null };
const QUIET = { ...VOICED, voiced: false, evidence: undefined };
const inside = (heard, fraction, more = {}) => ({ ...VOICED, inside: 1, insideFraction: fraction, evidence: (ordinal) => (ordinal === 1 ? { ordinal: 1, time: 2, fit: 0, sure: 0, worst: 0, heard: [heard], ...more } : null) });
/** Plays the follower's findings (null = silence) and returns the words credited. */
function play(steps, { word = 'السعير', stop = false } = {}) {
  const follower = { base: 0, forms: [['عذاب'], [word], ['يايها']], position: 0, heardUntil: 1, update: () => steps[at] };
  const session = new FollowSession(follower);
  const words = [];
  let at = 0;
  const take = (results) => { for (const result of results) if (result.isFinal) words.push(...result.text.split(' ')); };
  for (; at < steps.length; at += 1) take(steps[at] ? session.update(null, 0, 3 + at).results : session.silence());
  if (stop) take(session.finish());
  return { words, position: follower.position };
}

test('the last word counts at a pause when only its final letter was too faint', () => {
  assert.deepEqual(play([inside('السعي', 5 / 6), QUIET, null]), { words: ['السعير'], position: 1 });
  assert.deepEqual(play([inside('السعي', 5 / 6)], { stop: true }), { words: ['السعير'], position: 1 });
});

test('it is not counted while the reciter is still speaking', () => {
  assert.deepEqual(play([inside('السعي', 5 / 6), inside('السعي', 5 / 6), QUIET]), { words: [], position: 0 });
  assert.deepEqual(play([inside('السعي', 5 / 6), VOICED, QUIET, null]), { words: [], position: 0 });
});

test('half a word, a poor match, an unsure reading or a short word is not counted', () => {
  assert.deepEqual(play([inside('السع', 4 / 6), QUIET, null]).words, []);
  assert.deepEqual(play([inside('السعي', 5 / 6, { fit: -1 }), QUIET, null]).words, []);
  assert.deepEqual(play([inside('السعي', 5 / 6, { sure: -1 }), QUIET, null]).words, []);
  assert.deepEqual(play([inside('الشعي', 5 / 6), QUIET, null]).words, []); // another letter in it
  assert.deepEqual(play([inside('ال', 2 / 3), QUIET, null], { word: 'الم' }).words, []);
});
