import assert from 'node:assert/strict';
import test from 'node:test';
import { FollowSession } from '../public/offline-recitation/follow/follow-tracker.mjs';

const VOICED = { reached: [], wentBack: false, voiced: true, inside: null, insideFraction: 0, evidence: () => null };
const QUIET = { ...VOICED, voiced: false, evidence: undefined };
const inside = (heard, fraction, more = {}, insideRest = -Infinity) => ({ ...VOICED, inside: 1, insideRest, insideFraction: fraction, evidence: (ordinal) => (ordinal === 1 ? { ordinal: 1, time: 2, fit: 0, sure: 0, worst: 0, heard: [heard], ...more } : null) });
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

test('a faint -een or -oon ending counts when the audio nearly had it', () => {
  const said = (rest, heard = 'الرازق') => inside(heard, 6 / 8, {}, rest);
  const word = 'الرازقين';
  assert.deepEqual(play([said(-0.6), QUIET, null], { word }), { words: [word], position: 1 });
  assert.deepEqual(play([said(-0.6), said(-6)], { word, stop: true }).words, [word]); // the clearest moment decides
  assert.deepEqual(play([said(-6), QUIET, null], { word }).words, []);                // left out, not faint
  assert.deepEqual(play([said(-0.6), VOICED, QUIET, null], { word }).words, []);      // still speaking
  assert.deepEqual(play([said(-0.6, 'السع'), QUIET, null]).words, []);                // other endings need all but one letter
});

test('a word first read after the reciter went quiet counts too, and a later blurred reading does not undo it', () => {
  const late = (heard, rest) => ({ ...QUIET, unread: { inside: 1, insideRest: rest, item: { ordinal: 1, time: 2, fit: 0, sure: 0, worst: 0, heard: [heard] } } });
  const word = 'الرازقين';
  assert.deepEqual(play([late('الرازق', -0.6)], { word, stop: true }), { words: [word], position: 1 });
  assert.deepEqual(play([late('الرازق', -6)], { word, stop: true }).words, []);
  assert.deepEqual(play([inside('السعي', 5 / 6), late('السع', -9), null]).words, ['السعير']);
});

test('a last word that only a quick look read to its end counts at the stop, and only as the next word', () => {
  const stopAfter = (full) => {
    const follower = { base: 0, forms: [['خير'], ['الرزقين', 'الرازقين'], ['اذا']], position: 0, heardUntil: 1 };
    const session = new FollowSession(follower);
    session.full = { time: 2, fit: 0, sure: -0.05, worst: 0, heard: ['الرازقين'], ...full };
    return session.finish().filter((result) => result.isFinal).map((result) => result.text);
  };
  assert.deepEqual(stopAfter({ ordinal: 1 }), ['الرزقين']);
  assert.deepEqual(stopAfter({ ordinal: 2 }), []);
  assert.deepEqual(stopAfter({ ordinal: 1, sure: -1 }), []);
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
