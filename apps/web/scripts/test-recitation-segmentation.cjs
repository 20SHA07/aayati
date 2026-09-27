/* eslint-disable @typescript-eslint/no-require-imports -- Tests the shipped classic worker in a Node VM. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/offline-recitation/recognizer-worker.js'), 'utf8');
// speechProbability(block) -> 0..1 turns the test double into the VAD path:
// every fed block reports speech/silence instantly and never queues a finished
// segment, so phrase endpoints still come from the shared state machine.
function fixture(inferenceMs = 0, { speechProbability = null, results = null } = {}) {
  const messages = [], decodes = [], timers = new Map();
  let timerId = 0, now = 0;
  const sandbox = { URL, Float32Array, performance: { now: () => now }, console,
    location: { href: 'https://hifz.test/offline-recitation/recognizer-worker.js' },
    postMessage: message => messages.push(message),
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    fakeRecognizer: {
      createStream: () => ({ handle: 1, acceptWaveform(_rate, pcm) { this.pcm = Float32Array.from(pcm); }, free() {} }),
      decode(stream) { now += inferenceMs; decodes.push(stream.pcm); },
      getResult: () => (results ? results(decodes.length) : { text: 'recognized' }),
    },
    fakeVad: speechProbability === null ? null : {
      detected: false,
      acceptWaveform(block) { this.detected = speechProbability(block) >= 0.5; },
      isDetected() { return this.detected; },
      isEmpty() { return true; },
      pop() {}, reset() {}, free() {},
    },
  };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(source + '\nrecognizer = fakeRecognizer;\nif (fakeVad) vad = fakeVad;', context);
  const send = data => context.onmessage({ data });
  let sequence = 0;
  return { messages, decodes, timers, send,
    start: id => send({ type: 'start', sessionId: id }),
    audio: (samples, id = 'test') => send({ type: 'audio', sessionId: id, sequence: ++sequence, sampleRate: 16000, samples }),
    stop: (id = 'test') => send({ type: 'stop', sessionId: id }),
    flush() { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
  };
}
function tone(seconds, amplitude = 0.015) {
  return Float32Array.from({ length: Math.round(16000 * seconds) }, (_, i) => amplitude * Math.sin(i * 2 * Math.PI * 180 / 16000));
}

test('quiet voiced PCM is retained and eligible for a provisional decode by 800 ms', async () => {
  const f = fixture(); await f.start('test');
  const quiet = tone(0.8, 0.0008); await f.audio(quiet); f.flush();
  assert.equal(f.decodes.length, 1);
  assert.deepEqual(f.decodes[0], Float32Array.from(quiet, value => value * 32));
  assert.equal(f.messages.filter(m => m.type === 'result')[0].isFinal, false);
});

test('a normal pause settles within 640 ms and preserves the complete voiced phrase', async () => {
  const f = fixture(); await f.start('test');
  const voice = tone(1.2, 0.6); await f.audio(voice); f.flush();
  await f.audio(new Float32Array(16000 * 0.62));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 0);
  await f.audio(new Float32Array(320));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 1);
  assert.deepEqual(f.decodes.at(-1).slice(0, voice.length), voice);
});

test('a 200 ms word gap does not split a phrase; a long phrase can end at a natural pause', async () => {
  const f = fixture(); await f.start('test');
  await f.audio(tone(4)); await f.audio(new Float32Array(3200)); await f.audio(tone(4.2));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 0);
  await f.audio(new Float32Array(5760));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 1);
});

test('a nonzero room-sound bed can end a phrase without requiring digital silence', async () => {
  const f = fixture(); await f.start('test');
  await f.audio(tone(4.5, 0.1));
  await f.audio(tone(0.26, 0.008));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 0);
  await f.audio(tone(0.02, 0.008));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 1);
  assert.equal(f.decodes.at(-1).length, 16000 * 4.78);
});

test('room sound after a phrase does not immediately trigger another guessed phrase', async () => {
  const f = fixture(); await f.start('test');
  await f.audio(tone(4.5, 0.1)); await f.audio(tone(0.28, 0.008));
  await f.audio(tone(0.8, 0.008)); f.flush(); await f.stop();
  assert.equal(f.decodes.length, 1);
});

test('the next phrase does not inherit the previous long phrase decode delay', async () => {
  const f = fixture(1500); await f.start('test');
  await f.audio(tone(4.5, 0.1)); await f.audio(new Float32Array(4480));
  assert.equal(f.decodes.length, 1);
  await f.audio(tone(0.8, 0.1)); f.flush();
  assert.equal(f.decodes.length, 2);
  assert.equal(f.messages.filter(m => m.type === 'result').at(-1).isFinal, false);
});

test('queued PCM coalesces into one current partial without losing samples or acknowledgements', async () => {
  const f = fixture(); await f.start('test');
  for (let i = 0; i < 20; i++) await f.audio(tone(0.1));
  assert.equal(f.timers.size, 1); assert.equal(f.decodes.length, 0);
  f.flush();
  assert.equal(f.decodes.length, 1); assert.equal(f.decodes[0].length, 32000);
  assert.equal(f.messages.filter(m => m.type === 'consumed').length, 20);
});

test('expensive inference reduces partial frequency instead of building obsolete decode work', async () => {
  const f = fixture(1500); await f.start('test');
  await f.audio(tone(0.8)); f.flush();
  await f.audio(tone(0.8)); f.flush(); assert.equal(f.decodes.length, 1);
  await f.audio(tone(3)); f.flush(); assert.equal(f.decodes.length, 2);
  await f.stop(); assert.equal(f.messages.at(-1).type, 'stopped');
});

test('silence, DC offset, and a single brief click never produce a recognized phrase', async () => {
  for (const audio of [new Float32Array(128000), new Float32Array(128000).fill(0.01), Float32Array.from({ length: 128000 }, (_, i) => i === 100 ? 0.5 : 0)]) {
    const f = fixture(); await f.start('test'); await f.audio(audio); f.flush(); await f.stop();
    assert.equal(f.decodes.length, 0);
    assert.equal(f.messages.filter(m => m.type === 'result').length, 0);
  }
});

test('quiet-speech normalization is bounded, cannot compound across partials, and leaves loud PCM unchanged', async () => {
  const f = fixture(); await f.start('test');
  await f.audio(tone(0.8, 0.02)); f.flush(); await f.audio(tone(0.8, 0.02)); f.flush();
  const first = f.decodes[0], second = f.decodes[1];
  assert.deepEqual(second.slice(0, first.length), first);
  assert.ok(Math.max(...first) <= 0.501);
  const loud = fixture(); await loud.start('test'); const pcm = tone(0.8, 0.8); await loud.audio(pcm); loud.flush();
  assert.deepEqual(loud.decodes[0], pcm);
});

test('stop cancels a pending partial, delivers final first, and cannot leak it into a new session', async () => {
  const f = fixture(); await f.start('test'); await f.audio(tone(0.8));
  await f.stop(); await f.start('next'); f.flush();
  const results = f.messages.filter(m => m.type === 'result');
  assert.equal(results.length, 1); assert.equal(results[0].isFinal, true);
  assert.equal(results[0].sessionId, 'test');
  assert.ok(f.messages.indexOf(results[0]) < f.messages.findIndex(m => m.type === 'stopped'));
});

test('diagnostics start emits onset, endpoint and decode events for the same fixture', async () => {
  const f = fixture();
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  await f.audio(tone(1.2, 0.6));
  await f.audio(new Float32Array(16000 * 0.62));
  await f.audio(new Float32Array(320));
  const diagnostic = f.messages.filter(m => m.type === 'diagnostic');
  assert.ok(diagnostic.length >= 3);
  assert.ok(diagnostic.every(m => m.sessionId === 'test'));
  assert.equal(diagnostic.find(m => m.event === 'speech-onset') !== undefined, true);
  const endpoint = diagnostic.find(m => m.event === 'endpoint');
  assert.equal(endpoint.reason, 'pause');
  assert.equal(typeof endpoint.phraseSeconds, 'number');
  assert.equal(typeof endpoint.noiseFloor, 'number');
  const decodes = diagnostic.filter(m => m.event === 'decode');
  assert.ok(decodes.length >= 1);
  const final = decodes.at(-1);
  assert.equal(final.isFinal, true);
  assert.equal(final.text, 'recognized');
  assert.equal(typeof final.gain, 'number');
  assert.equal(typeof final.inferenceMs, 'number');
});

test('without diagnostics the worker never emits a diagnostic message', async () => {
  const f = fixture();
  await f.start('test');
  await f.audio(tone(1.2, 0.6));
  await f.audio(new Float32Array(16000 * 0.62));
  await f.audio(new Float32Array(320));
  f.flush();
  await f.stop();
  assert.equal(f.messages.filter(m => m.type === 'diagnostic').length, 0);
});

test('continuous input remains bounded and every forced-boundary sample is retained exactly once', async () => {
  const f = fixture(); await f.start('test');
  const audio = tone(10);
  for (let i = 0; i < 4; i++) await f.audio(audio);
  await f.stop();
  assert.equal(f.decodes.reduce((sum, pcm) => sum + pcm.length, 0), 640000);
  assert.ok(f.decodes.every(pcm => pcm.length <= 480000));
  assert.equal(f.messages.filter(m => m.type === 'consumed').length, 4);
});

test('a VAD speech decision decodes a quiet tone the energy rule would reject', async () => {
  const f = fixture(0, { speechProbability: block => block.some(sample => sample !== 0) ? 1 : 0 });
  await f.start('test');
  await f.audio(tone(0.8, 0.0008)); f.flush();
  assert.equal(f.decodes.length, 1);
  assert.equal(f.messages.filter(m => m.type === 'result')[0].isFinal, false);
});

test('a long voiced phrase commits at the last word gap and keeps a one-second tail', async () => {
  const f = fixture(0, {
    speechProbability: block => block.some(sample => sample !== 0) ? 1 : 0,
    results: count => count === 1
      ? { text: 'الف باء جيم دال', tokens: ['الف', ' باء', ' جيم', ' دال'], timestamps: [0.5, 1.5, 2.5, 3.7], durations: [0.4, 0.4, 0.4, 0.5] }
      : { text: 'tail' },
  });
  await f.start('test');
  // A 200 ms acoustic gap at 3.5-3.7 s is too short to endpoint the phrase but
  // is a provable word-gap commit point for the timestamped decode.
  const audio8 = new Float32Array(16000 * 8);
  audio8.set(tone(3.5)); audio8.set(tone(4.3), 16000 * 3.7);
  await f.audio(audio8); f.flush();
  const results = f.messages.filter(m => m.type === 'result');
  assert.equal(results[0].isFinal, false);
  assert.equal(results[0].utteranceId, 0);
  assert.equal(results[1].isFinal, true);
  assert.equal(results[1].utteranceId, 0);
  assert.equal(results[1].text, 'الف باء جيم');
  assert.equal(results[2].isFinal, false);
  assert.equal(results[2].utteranceId, 1);
  assert.ok(f.decodes[1].length < 16000 * 8);
  assert.ok(f.decodes[1].length >= 16000 * 0.9);
});

test('no token gap means no mid-phrase commit before the thirty-second bound', async () => {
  const f = fixture(0, {
    speechProbability: block => block.some(sample => sample !== 0) ? 1 : 0,
    results: () => ({ text: 'x', tokens: ['x', ' y'], timestamps: [1, 5], durations: [4, 4] }),
  });
  await f.start('test');
  for (let i = 0; i < 12; i++) await f.audio(tone(1));
  f.flush();
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 0);
  for (let i = 0; i < 20; i++) await f.audio(tone(1));
  f.flush();
  assert.ok(f.messages.filter(m => m.type === 'result' && m.isFinal).length >= 1);
});
