// Letter-by-letter reveal: the replay clock that turns the engine's per-word
// token timings into letters appearing at the reciter's pace.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LETTER_TUNING, LetterReveal, letterEdge } from '../app/letter-reveal.ts';

// Plays the reveal for `seconds` of wall time in 20 ms steps; returns what it did.
function play(reveal, seconds, step = 0.02) {
  const trace = []; let released = [];
  for (let t = 0; t < seconds; t += step) {
    const frame = reveal.advance(step);
    for (const change of frame.changes) trace.push({ at: Number((t + step).toFixed(2)), ...change });
    released = released.concat(frame.released);
  }
  return { trace, released };
}

test('a single-token word is revealed gradually over its own span, not at once', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 3, words: [{ ordinal: 10, done: true, marks: [[1, 1]] }, { ordinal: 11, done: true, marks: [[1.5, 1]] }] });
  assert.equal(reveal.holds(10), true, 'held back until its letters have played');
  const { trace, released } = play(reveal, 3);
  const first = trace.filter((item) => item.ordinal === 10);
  assert.ok(first.length >= 5, `several steps, got ${first.length}`);
  assert.ok(first.every((item, i) => i === 0 || item.fraction >= first[i - 1].fraction), 'only ever grows');
  assert.ok(first[0].fraction < 0.2, 'starts small');
  assert.deepEqual(released.slice(0, 2), [10, 11]);
  assert.equal(reveal.holds(10), false);
});

test('multi-token words follow their tokens: shares come in at the token times', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 3, words: [{ ordinal: 4, done: true, marks: [[1, 0.25], [1.4, 0.5], [1.8, 1]] }] });
  const { trace } = play(reveal, 3);
  // Wall time starts at the word's first token (audio 1 s); the clock runs a
  // little fast because 1.3 s of speech arrived at once.
  const at = (seconds) => trace.filter((item) => item.at <= seconds).at(-1)?.fraction ?? 0;
  assert.ok(at(0.1) > 0.05 && at(0.1) < 0.5, `partway early on: ${at(0.1)}`);
  assert.ok(at(0.4) > at(0.1) && at(0.4) < 1, `more later, not yet complete: ${at(0.4)}`);
  assert.equal(at(3), 1);
  const steps = new Set(trace.map((item) => item.fraction));
  assert.ok(steps.size >= 8, `a smooth sweep, not three jumps: ${steps.size} distinct steps`);
});

test('an unfinished word shows what is known and is never held back', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 2, words: [{ ordinal: 7, done: false, marks: [[1, 0.4]] }] });
  assert.equal(reveal.holds(7), false);
  const { trace, released } = play(reveal, 2);
  const last = trace.filter((item) => item.ordinal === 7).at(-1);
  assert.ok(last.fraction <= 0.4 + 1e-6, `never beyond what was heard: ${last.fraction}`);
  assert.deepEqual(released, []);
  // ...and completes when the word is reported finished.
  reveal.accept({ end: 3, words: [{ ordinal: 7, done: true, marks: [[1, 0.4], [1.3, 1]] }] });
  const rest = play(reveal, 2);
  assert.deepEqual(rest.released, [7]);
});

test('a backlog is played faster than real time, but still in order', () => {
  const reveal = new LetterReveal();
  const words = Array.from({ length: 6 }, (_, i) => ({ ordinal: i, done: true, marks: [[i * 0.5, 1]] }));   // 3 s of speech arrives at once
  reveal.accept({ end: 4, words });
  const { trace, released } = play(reveal, 2.2);
  assert.deepEqual(released, [0, 1, 2, 3, 4, 5], 'all shown in order, well inside real time');
  const order = []; for (const item of trace) if (!order.includes(item.ordinal)) order.push(item.ordinal);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
});

test('a pause in the recitation is not replayed', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 1, words: [{ ordinal: 1, done: true, marks: [[0.2, 1]] }] });
  play(reveal, 1.2);
  // The next word comes 8 s later in audio time.
  reveal.accept({ end: 10, words: [{ ordinal: 2, done: true, marks: [[8.2, 1]] }] });
  const { trace } = play(reveal, 0.3);
  assert.ok(trace.some((item) => item.ordinal === 2 && item.at <= 0.1), 'starts at once');
});

test('a word is never held longer than the hold limit', () => {
  const reveal = new LetterReveal();
  // Marks far in the "future" of the clock can only be a hold by mistake.
  reveal.accept({ end: 1, words: [{ ordinal: 3, done: true, marks: [[0, 0.1]] }] });
  const { released } = play(reveal, LETTER_TUNING.holdSeconds + 1);
  assert.deepEqual(released, [3]);
});

test('a word that already finished is not replayed when it is reported again', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 2, words: [{ ordinal: 5, done: true, marks: [[0.5, 1]] }] });
  play(reveal, 2);
  reveal.accept({ end: 3, words: [{ ordinal: 5, done: true, marks: [[0.5, 1]] }] });
  assert.equal(reveal.holds(5), false);
  assert.equal(reveal.advance(0.1).changes.length, 0);
});

test('reset forgets everything', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 2, words: [{ ordinal: 5, done: true, marks: [[0.5, 1]] }] });
  reveal.reset();
  assert.equal(reveal.holds(5), false);
  assert.equal(reveal.active, false);
});

test('letterEdge grows from 0 to 1 with the share of letters and counts only letters', () => {
  const word = 'ٱلرَّحۡمَٰنِ';
  assert.equal(letterEdge(word, 0), 0);
  assert.equal(letterEdge(word, 1), 1);
  let last = 0;
  for (let share = 0.1; share <= 1.0001; share += 0.1) { const edge = letterEdge(word, share); assert.ok(edge >= last, `monotonic at ${share}`); last = edge; }
  // Wide letters take more of the word than narrow ones: the same share of
  // "ساا" shows more by its first letter than "ااس" does.
  assert.ok(letterEdge('ساا', 1 / 3) > letterEdge('ااس', 1 / 3));
  assert.equal(letterEdge('', 0.5), 1);
});
