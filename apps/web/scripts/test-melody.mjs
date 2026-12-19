// Tests the drill's melody overlay on synthetic voices: pitch accuracy,
// silence, and that the drawn shape ignores voice register and pace while
// still showing a rising word as rising and a falling one as falling.
import assert from 'node:assert/strict';
import test from 'node:test';
import { melodyOverlay, overlayContours, pitchTrack, semitoneContour } from '../app/melody.ts';

/** A harmonic "voice" whose pitch follows hz(t), t in [0, 1]. */
function voice(hz, seconds, sampleRate = 48000) {
  const samples = new Float32Array(Math.round(seconds * sampleRate));
  let phase = 0;
  for (let i = 0; i < samples.length; i++) {
    phase += 2 * Math.PI * hz(i / samples.length) / sampleRate;
    samples[i] = 0.5 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase);
  }
  return { samples, sampleRate };
}
const medianOf = (values) => { const s = values.filter((v) => v != null).sort((a, b) => a - b); return s[s.length >> 1]; };

test('a steady voice is tracked within 1% of its pitch', () => {
  for (const hz of [110, 220, 330]) {
    const { samples, sampleRate } = voice(() => hz, 1);
    const track = pitchTrack(samples, sampleRate);
    assert.ok(track.filter((v) => v != null).length > 80, `${hz} Hz voiced`);
    assert.ok(Math.abs(medianOf(track) - hz) / hz < 0.01, `${hz} Hz tracked as ${medianOf(track)}`);
  }
});

test('silence has no pitch and no contour', () => {
  const track = pitchTrack(new Float32Array(48000), 48000);
  assert.ok(track.every((v) => v == null));
  assert.deepEqual(semitoneContour(track), []);
});

test('a one-octave glide spans about 12 semitones and rises', () => {
  const { samples, sampleRate } = voice((t) => 150 * 2 ** t, 1);
  const contour = semitoneContour(pitchTrack(samples, sampleRate)).filter((v) => v != null);
  const span = contour[contour.length - 1] - contour[0];
  assert.ok(span > 10 && span < 13, `span ${span}`);
});

const gap = (a, b) => { let sum = 0, n = 0; a.forEach((v, i) => { if (v != null && b[i] != null) { sum += Math.abs(v - b[i]); n++; } }); return sum / n; };

test('the same shape in another register and at another pace draws the same line', () => {
  const qari = voice((t) => 120 * 2 ** (Math.sin(Math.PI * t) * 0.5), 1);
  const learner = voice((t) => 240 * 2 ** (Math.sin(Math.PI * t) * 0.5), 1.6, 44100);
  const overlay = melodyOverlay(qari, learner);
  assert.ok(overlay, 'drawable');
  assert.equal(overlay.qari.length, 100);
  assert.equal(overlay.learner.length, 100);
  assert.ok(gap(overlay.qari, overlay.learner) < 0.5, `gap ${gap(overlay.qari, overlay.learner)}`);
});

test('a rising word and a falling one are drawn as rising and falling', () => {
  const rising = voice((t) => 150 * 2 ** (t * 0.6), 1);
  const falling = voice((t) => 150 * 2 ** ((1 - t) * 0.6), 1);
  const overlay = melodyOverlay(rising, falling);
  const ends = (line) => { const v = line.filter((x) => x != null); return v[v.length - 1] - v[0]; };
  assert.ok(ends(overlay.qari) > 5, 'qari line rises');
  assert.ok(ends(overlay.learner) < -5, 'learner line falls');
});

test('too little pitched audio draws nothing', () => {
  assert.equal(overlayContours([1, 2, 3], Array(50).fill(0)), null);
  assert.equal(melodyOverlay(voice(() => 200, 0.08), voice(() => 200, 1)), null);
});
