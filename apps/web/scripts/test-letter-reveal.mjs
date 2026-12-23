// Letter-by-letter reveal: the clock that turns the engine's per-word token
// timings into letters appearing with the reciter's voice.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LETTER_TUNING, LetterReveal, WordGlide, letterEdge } from '../app/letter-reveal.ts';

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

test('a word that is still being said appears letter by letter at the reciter\'s pace', () => {
  const reveal = new LetterReveal();
  // Heard 0.1 s after it began; four letters at 0.2 s each.
  reveal.accept({ end: 1, now: 1.1, pace: 0.2, words: [{ ordinal: 10, done: false, letters: 4, marks: [[1, 1]] }] });
  assert.equal(reveal.holds(10), false, 'an unfinished word is never held back');
  const { trace } = play(reveal, 1);
  const at = (seconds) => trace.filter((item) => item.at <= seconds + 1e-9).at(-1)?.fraction ?? 0;
  assert.ok(Math.abs(at(0.1) - 0.25) < 0.05, `one letter in: ${at(0.1)}`);
  assert.ok(Math.abs(at(0.4) - 0.625) < 0.05, `partway: ${at(0.4)}`);
  assert.equal(at(1), 1);
  assert.ok(trace.every((item, i) => i === 0 || item.fraction >= trace[i - 1].fraction), 'only ever grows');
});

test('letters whose sound has already passed are shown at once', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 3, now: 3.2, words: [{ ordinal: 4, done: true, marks: [[1, 0.25], [1.4, 0.5], [1.8, 1]] }, { ordinal: 5, done: true, marks: [[2.2, 1]] }] });
  const frame = reveal.advance(0.02);
  assert.deepEqual(frame.changes, [{ ordinal: 4, fraction: 1 }, { ordinal: 5, fraction: 1 }]);
  assert.deepEqual(frame.released, [4, 5]);
});

test('a partly heard word runs on a little but is not completed until it is heard', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 2, words: [{ ordinal: 7, done: false, marks: [[1, 0.4]] }] });
  const { trace, released } = play(reveal, 2);
  const last = trace.filter((item) => item.ordinal === 7).at(-1);
  assert.ok(last.fraction > 0.4 && last.fraction <= 0.4 + 0.6 * LETTER_TUNING.ahead + 1e-6, `at most half of the rest: ${last.fraction}`);
  assert.deepEqual(released, []);
  // ...and completes when the word is reported finished.
  reveal.accept({ end: 3, words: [{ ordinal: 7, done: true, marks: [[1, 0.4], [1.3, 1]] }] });
  assert.deepEqual(play(reveal, 2).released, [7]);
});

test('a backlog is shown at once, in order', () => {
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

// What the screen does, frame by frame, for words asked for all at once.
function sweep(glide, seconds, step = 1 / 60) {
  const frames = [];
  for (let t = step; t <= seconds; t += step) frames.push({ t, changes: glide.step(step).changes });
  return frames;
}
const firstAt = (frames, key, share) => frames.find((frame) => frame.changes.some((change) => change.key === key && change.shown >= share))?.t ?? Infinity;

test('a word that arrives whole still sweeps in', () => {
  const glide = new WordGlide(); glide.aim('a', 1, 1);
  const frames = sweep(glide, 0.5);
  let last = 0; for (const frame of frames) for (const change of frame.changes) { assert.ok(change.shown - last < 0.12, 'no frame adds more than a sliver'); last = change.shown; }
  assert.ok(firstAt(frames, 'a', 0.5) > 0.07 && firstAt(frames, 'a', 1) < 0.45);
});

test('words that arrive together appear one after another, in reading order', () => {
  const glide = new WordGlide(); glide.aim('c', 3, 1); glide.aim('a', 1, 1); glide.aim('b', 2, 1);
  const frames = sweep(glide, 1);
  assert.ok(firstAt(frames, 'a', 0.01) < firstAt(frames, 'b', 0.01) && firstAt(frames, 'b', 0.01) < firstAt(frames, 'c', 0.01));
  assert.ok(firstAt(frames, 'c', 1) < 0.7, 'and the burst is over quickly');
});

test('a partly said word does not hold up the next one, and a slow frame does not jump', () => {
  const glide = new WordGlide(); glide.aim('a', 1, 0.3); sweep(glide, 0.5); glide.aim('b', 2, 1);
  const jump = glide.step(0.6).changes.find((change) => change.key === 'b').shown;
  assert.ok(jump > 0 && jump < 0.2, `one slow frame: ${jump}`);
  glide.aim('a', 1, 0.1); assert.equal(glide.shown('a'), 0.3, 'never shrinks');
});

test('a stretched word slows down instead of stopping, and never finishes on its own', () => {
  const reveal = new LetterReveal();
  reveal.accept({ end: 1, now: 1, pace: 0.14, words: [{ ordinal: 1, done: false, marks: [[0.9, 0.25]], letters: 4 }] });
  let before = 0;
  for (let second = 0; second < 3; second += 1) {
    for (let i = 0; i < 60; i += 1) reveal.advance(1 / 60);
    const shown = reveal.shown(1);
    assert.ok(shown > before, `still moving after ${second + 1} s`);
    before = shown;
  }
  assert.ok(before < 0.25 + 0.75 * 0.5, 'no more than half of what was not heard');
});

test('on a screen that stays slow the words keep up with the reciter', () => {
  // Two words a second on 3 frames a second; counting only part of each frame left dozens of words blank.
  const glide = new WordGlide(); let worst = 0;
  for (let frame = 1; frame <= 3 * 30; frame += 1) {
    const said = Math.floor(frame * 2 / 3);
    if (said) glide.aim(`w${said}`, said, 1);
    glide.step(1 / 3);
    let behind = 0; for (let word = 1; word <= said; word += 1) if (glide.shown(`w${word}`) < 1) behind += 1;
    worst = Math.max(worst, behind);
  }
  assert.ok(worst <= 2, `${worst} words behind`);
});

test('a long backlog is finished at once, and only the newest words sweep in', () => {
  const glide = new WordGlide(); for (let word = 1; word <= 12; word += 1) glide.aim(`w${word}`, word, 1);
  glide.step(1 / 60);
  assert.equal(glide.shown('w7'), 1);
  assert.ok(glide.shown('w8') <= 0.2 && glide.shown('w12') === 0);
});
