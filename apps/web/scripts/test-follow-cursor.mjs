import assert from 'node:assert/strict';
import test from 'node:test';
import { cursorAt, pace } from '../public/offline-recitation/follow/cursor.mjs';

const letters = () => 4;
// Four-letter words said one per second.
const done = new Map([[0, 1], [1, 2], [2, 3], [3, 4]]);

test('pace is measured from the words already heard', () => {
  assert.equal(pace(done, 3, letters), 0.25);
  assert.equal(pace(new Map([[0, 1]]), 0, letters), 0.14);
});

test('the highlight stays on the next word, then moves on when it is due', () => {
  const cursor = cursorAt({ done, position: 3, letters, now: 4.5, quiet: false, delay: 0.1 });
  assert.equal(cursor.ordinal, 4);
  assert.ok(Math.abs(cursor.dueIn - 0.8) < 1e-9);
  assert.equal(cursorAt({ done, position: 3, letters, now: 5.5, quiet: false, delay: 0 }).ordinal, 5);
});

test('it does not run on while the reciter pauses or before anything was heard', () => {
  assert.equal(cursorAt({ done, position: 3, letters, now: 4.5, quiet: true, delay: 0 }).dueIn, null);
  assert.deepEqual(cursorAt({ done: new Map(), position: -1, letters, now: 1, quiet: false, delay: 0 }), { ordinal: 0, dueIn: null });
});
