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
function fixture(inferenceMs = 0, { speechProbability = null, results = null, hybrid = false, contextual = false } = {}) {
  const messages = [], decodes = [], decodeKinds = [], timers = new Map();
  let timerId = 0, now = 0;
  const makeStream = (contextual = false) => ({ handle: 1, contextual, acceptWaveform(_rate, pcm) { this.pcm = Float32Array.from(pcm); }, free() {} });
  const sandbox = { URL, Float32Array, performance: { now: () => now }, console,
    location: { href: 'https://hifz.test/offline-recitation/recognizer-worker.js' },
    postMessage: message => messages.push(message),
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    OfflineStream: function () { return makeStream(true); },
    fakeRuntime: { lengthBytesUTF8: text => text.length * 4, _malloc: () => 1, stringToUTF8() {}, _free() {}, _SherpaOnnxCreateOfflineStreamWithHotwords: () => 1 },
    fakeRecognizer: {
      createStream: makeStream,
      decode(stream) { now += inferenceMs; decodes.push(stream.pcm); decodeKinds.push(stream.contextual); },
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
  vm.runInContext(source + '\nrecognizer = fakeRecognizer;\nruntime = fakeRuntime;\nif (fakeVad) vad = fakeVad;', context);
  vm.runInContext(`supportsHotwords = ${hybrid || contextual}; hybridDecoder = ${hybrid};`, context);
  const send = data => context.onmessage({ data });
  let sequence = 0;
  return { messages, decodes, decodeKinds, timers, send,
    bias: () => vm.runInContext('biasText', context),
    normalize(pcm) {
      context.pcmForNormalization = pcm;
      return vm.runInContext('phrase.set(pcmForNormalization); recognitionPcm(0, pcmForNormalization.length)', context);
    },
    start: id => send({ type: 'start', sessionId: id }),
    audio: (samples, id = 'test') => send({ type: 'audio', sessionId: id, sequence: ++sequence, sampleRate: 16000, samples }),
    stop: (id = 'test') => send({ type: 'stop', sessionId: id }),
    flush() { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
  };
}
function tone(seconds, amplitude = 0.015) {
  return Float32Array.from({ length: Math.round(16000 * seconds) }, (_, i) => amplitude * Math.sin(i * 2 * Math.PI * 180 / 16000));
}

test('worker TUNING matches the bounds these tests encode', () => {
  // The pause/commit fixtures below hard-code timings derived from the
  // worker's TUNING constants. When tuning changes, update both together —
  // this guard fails fast instead of leaving cryptic timing failures behind.
  const tuning = Object.fromEntries(source.match(/TUNING = Object\.freeze\(\{([^}]+)\}\)/)[1]
    .split(',').map(entry => entry.trim().split(':').map(part => part.trim())));
  const expected = { silenceEndpointSeconds: '0.5', longPhraseSeconds: '4', longPhraseSilenceEndpointSeconds: '0.28',
    forcedCommitSeconds: '5', forcedCommitHardSeconds: '7', commitWindowSeconds: '0.2', commitGatedWindowSeconds: '0.12',
    commitMinLeadSeconds: '1.0', commitTailSeconds: '0.8', commitOverlapSeconds: '1.0', partialMinSeconds: '0.6', partialMaxSeconds: '5' };
  for (const [key, value] of Object.entries(expected))
    assert.equal(tuning[key], value, `TUNING.${key} changed to ${tuning[key]} — update the timing fixtures in this file to match`);
});

test('quiet voiced PCM is retained and eligible for a provisional decode by 800 ms', async () => {
  const f = fixture(); await f.start('test');
  const quiet = tone(0.8, 0.0008); await f.audio(quiet); f.flush();
  assert.equal(f.decodes.length, 1);
  assert.deepEqual(f.decodes[0], Float32Array.from(quiet, value => value * 32));
  assert.equal(f.messages.filter(m => m.type === 'result')[0].isFinal, false);
});

test('a normal pause settles within 520 ms and preserves the complete voiced phrase', async () => {
  const f = fixture(); await f.start('test');
  const voice = tone(1.2, 0.6); await f.audio(voice); f.flush();
  await f.audio(new Float32Array(16000 * 0.48));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 0);
  await f.audio(new Float32Array(320));
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 1);
  assert.deepEqual(f.decodes.at(-1).slice(0, voice.length), voice);
});

test('a 200 ms word gap does not split a phrase; a long phrase can end at a natural pause', async () => {
  const f = fixture(); await f.start('test');
  await f.audio(tone(4)); await f.audio(new Float32Array(3200)); await f.audio(tone(4.2));
  // The gap may host a soft-tier commit, which is not an endpoint — the phrase
  // still continues and only the later real pause produces an endpoint final.
  await f.audio(new Float32Array(5760));
  assert.ok(f.messages.filter(m => m.type === 'result' && m.isFinal).length >= 1);
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.ok(commits.length <= 1);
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

test('continuous input remains bounded and forced-boundary duplication stays under the commit overlap', async () => {
  const f = fixture(); await f.start('test');
  const audio = tone(10);
  for (let i = 0; i < 4; i++) await f.audio(audio);
  await f.stop();
  // A commit retains up to commitOverlapSeconds before the cut so a word split
  // at the boundary decodes whole; each decode can carry at most one overlap.
  const overlap = Math.round(16000 * 0.8);
  assert.ok(f.decodes.reduce((sum, pcm) => sum + pcm.length, 0) <= 640000 + f.decodes.length * overlap);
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

test('a 300 ms pause containing a single loud 20 ms blip still ends a long phrase', async () => {
  const f = fixture(); await f.start('test');
  await f.audio(tone(4.5));
  const gap = new Float32Array(16000 * 0.3);
  gap.set(tone(0.02, 0.6), 16000 * 0.14);
  await f.audio(gap);
  assert.equal(f.messages.filter(m => m.type === 'result' && m.isFinal).length, 1);
});

test('a long phrase past the soft bound commits only inside a real silence gap', async () => {
  const f = fixture();
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  // 6.4 s of voiced bursts with 250 ms gaps: past the soft bound but under the
  // 7 s hard bound the gated commit may fire, but only inside an all-quiet gap.
  for (let i = 0; i < 8; i++) {
    await f.audio(tone(0.55));
    await f.audio(new Float32Array(16000 * 0.25));
  }
  f.flush();
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].forced, true);
  assert.equal(commits[0].gated, true);
  const gap = (i) => commits[0].cutSeconds >= i * 0.8 + 0.55 && commits[0].cutSeconds <= i * 0.8 + 0.8;
  assert.ok(Array.from({ length: 8 }, (_, i) => i).some(gap), `cut ${commits[0].cutSeconds} outside every gap`);
});

test('a seven-second phrase with 250 ms gaps commits in a gap; the phrase still ends at the endpoint', async () => {
  const f = fixture();
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  for (let i = 0; i < 9; i++) {
    await f.audio(tone(0.5));
    await f.audio(new Float32Array(4000));
  }
  f.flush();
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].gated, true);
  const gap = (i) => commits[0].cutSeconds >= i * 0.75 + 0.5 && commits[0].cutSeconds <= i * 0.75 + 0.75;
  assert.ok(Array.from({ length: 9 }, (_, i) => i).some(gap), `cut ${commits[0].cutSeconds} outside every gap`);
  await f.audio(new Float32Array(16000));
  assert.ok(f.messages.filter(m => m.type === 'result' && m.isFinal).length >= 1);
});

test('the gated commit defers across voiced speech and the hard bound still cuts ungated', async () => {
  const f = fixture(0, { results: count => count === 1 ? { text: 'prefix' } : { text: 'tail' } });
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  // 6.5 s of unbroken voice past the soft bound: every gated attempt defers,
  // so the phrase keeps growing and one commit-deferred diagnostic is recorded.
  await f.audio(tone(4)); f.flush();
  await f.audio(tone(2.5)); f.flush();
  assert.equal(f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit').length, 0);
  const deferred = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit-deferred');
  assert.equal(deferred.length, 1);
  assert.ok(deferred[0].phraseSeconds >= 6);
  // Past the 7 s hard bound the quietest window is cut even though it is voiced.
  await f.audio(tone(1.5)); f.flush();
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].forced, true);
  assert.equal(commits[0].gated, false);
});

test('a single pause inside a voiced stretch hosts the gated commit', async () => {
  const f = fixture(0, { results: count => count === 1 ? { text: 'prefix' } : { text: 'tail' } });
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  // 250 ms is under the long-phrase endpoint yet wide enough for the 120 ms
  // gated window: the only qualifying cut lands inside this gap.
  const audio = tone(6.4);
  audio.fill(0, 16000 * 3.0, 16000 * 3.25);
  await f.audio(audio); f.flush();
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].gated, true);
  assert.ok(commits[0].cutSeconds >= 3.0 && commits[0].cutSeconds <= 3.25, `cut ${commits[0].cutSeconds} outside the gap`);
});

test('a phrase past forcedCommitSeconds commits at its quietest window', async () => {
  const f = fixture(0, { results: count => count === 1 ? { text: 'prefix' } : { text: 'tail' } });
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  // 11 s of unbroken tone with a 200 ms dip at 40% amplitude centered on 6.1 s;
  // fed as one message under the 12 s per-packet cap, decoded on flush.
  const audio = tone(11);
  for (let i = 16000 * 6.0; i < 16000 * 6.2; i++) audio[i] *= 0.4;
  await f.audio(audio); f.flush();
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  assert.equal(commits[0].forced, true);
  assert.ok(commits[0].cutSeconds > 5.95 && commits[0].cutSeconds < 6.25);
  assert.equal(commits[0].committedText, 'prefix');
  const results = f.messages.filter(m => m.type === 'result');
  assert.equal(results[0].isFinal, true);
  assert.equal(results[0].text, 'prefix');
  assert.equal(results[0].utteranceId, 0);
  assert.equal(results[1].isFinal, false);
  assert.equal(results[1].text, 'tail');
  assert.equal(results[1].utteranceId, 1);
  assert.equal(f.decodes[0].length, Math.round(commits[0].cutSeconds * 16000));
  assert.equal(f.decodes[0].length + f.decodes[1].length, audio.length + 16000 * 1.0);
});

test('a prefix that decodes to empty text is dropped without a final', async () => {
  const f = fixture(0, { results: count => count === 1 ? { text: '' } : { text: 'tail' } });
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  await f.audio(tone(10.5)); f.flush();
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  const results = f.messages.filter(m => m.type === 'result');
  assert.equal(results.filter(m => m.isFinal).length, 0);
  assert.equal(results.at(-1).isFinal, false);
  assert.equal(results.at(-1).utteranceId, 0);
  // The tail keeps commitOverlapSeconds of already-committed audio for context.
  assert.ok(f.decodes[0].length + f.decodes[1].length <= 16000 * 10.5 + Math.round(16000 * 1.0));
  assert.ok(f.decodes[1].length < 16000 * 10.5);
});

test('an endpoint on a phrase longer than forcedCommitSeconds emits two finals', async () => {
  const f = fixture(0, { results: count => count === 1 ? { text: 'first' } : { text: 'rest' } });
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  // Amplitude ramps down so the quietest window is deterministic at the end.
  const audio = tone(11);
  for (let i = 0; i < audio.length; i++) audio[i] *= 1 - 0.6 * (i / audio.length);
  await f.audio(audio); f.flush();
  await f.audio(new Float32Array(16000 * 0.7));
  const finals = f.messages.filter(m => m.type === 'result' && m.isFinal);
  assert.equal(finals.length, 2);
  assert.equal(finals[0].text, 'first');
  assert.equal(finals[0].utteranceId, 0);
  assert.equal(finals[1].text, 'rest');
  assert.equal(finals[1].utteranceId, 1);
  assert.equal(f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit').length, 1);
  assert.ok(f.decodes.every(pcm => pcm.length < 16000 * 10.2));
});

test('the forced commit fires within one chunk of crossing forcedCommitHardSeconds despite a long decode interval', async () => {
  const f = fixture(4000);
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  await f.audio(tone(6)); f.flush();
  assert.equal(f.decodes.length, 1);
  // 4 s inference stretches the interval well past the remaining audio; the
  // next decode is not due for seconds, but crossing the 7 s hard bound must
  // commit immediately.
  await f.audio(tone(1.5)); f.flush();
  assert.equal(f.decodes.length, 3);
  const commits = f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits.length, 1);
  // After the shift the phrase is below the bound again: no commit storm.
  await f.audio(tone(0.5)); f.flush();
  assert.equal(f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit').length, 1);
});


test('isolated handling impulses cannot suppress normalization of quiet speech', async () => {
  const quiet = tone(1.2, 0.002);
  quiet[4000] = 0.8; quiet[4001] = -0.8;
  const original = Float32Array.from(quiet);
  const f = fixture();
  const decoded = f.normalize(quiet);
  // The quiet voiced samples still receive the bounded 32x amplification.
  assert.ok(Math.abs(decoded[200]) > 0.05);
  assert.equal(decoded[4000], 1); assert.equal(decoded[4001], -1);
  assert.ok(decoded.every(value => Number.isFinite(value) && Math.abs(value) <= 1));
  assert.deepEqual(quiet, original, 'captured PCM must remain unchanged');
  const again = f.normalize(quiet);
  assert.ok(again.every((value, i) => value === decoded[i]), 'normalization cannot compound');
});

test('sustained loud speech remains in the gain estimate', async () => {
  const pcm = tone(1.2, 0.002);
  pcm.set(tone(0.1, 0.8), 3000);
  const f = fixture();
  const decoded = f.normalize(pcm);
  assert.ok(decoded.every((value, i) => value === pcm[i]), 'a voiced burst must not be mistaken for an isolated impulse');
});


test('context is session-scoped, bounded, and malformed updates cannot poison a running phrase', async () => {
  const f = fixture();
  await f.send({ type: 'bias', sessionId: 'test', words: ['الله'] });
  assert.equal(f.bias(), '');
  await f.start('test');
  await f.send({ type: 'bias', sessionId: 'test', words: ['بسم', 'الله'] });
  assert.equal(f.bias(), 'بسم/الله');
  for (const words of [null, 'الرحمن', Array(41).fill('الله'), ['الله/الرحمن'], [null]]) {
    await f.send({ type: 'bias', sessionId: 'test', words });
    assert.equal(f.bias(), 'بسم/الله');
  }
  await f.send({ type: 'bias', sessionId: 'old-session', words: ['الرحمن'] });
  assert.equal(f.bias(), 'بسم/الله');
  await f.start('next');
  await f.send({ type: 'bias', sessionId: 'test', words: ['الرحمن'] });
  assert.equal(f.bias(), '');
});

test('stop recomputes a provisional result when its expected-word context changed', async () => {
  const f = fixture(0, { contextual: true, results: count => ({ text: count === 1 ? 'old hypothesis' : 'new context result' }) });
  await f.start('test'); await f.audio(tone(0.8)); f.flush();
  assert.equal(f.decodes.length, 1);
  await f.send({ type: 'bias', sessionId: 'test', words: ['بسم', 'الله'] });
  await f.stop();
  assert.equal(f.decodes.length, 2);
  assert.equal(f.messages.find(message => message.type === 'result' && message.isFinal).text, 'new context result');
});

test('hybrid decoding follows without context and verifies the same PCM before finalizing', async () => {
  const f = fixture(0, { hybrid: true });
  await f.start('test'); await f.send({ type: 'bias', sessionId: 'test', words: ['بسم', 'الله'] });
  await f.audio(tone(1)); f.flush();
  assert.deepEqual(f.decodeKinds, [false]);
  assert.ok(f.messages.some(message => message.type === 'result' && !message.isFinal));
  await f.stop();
  assert.deepEqual(f.decodeKinds, [false, true], 'A cached greedy partial is not a verified contextual final');
  assert.deepEqual(f.decodes[0], f.decodes[1]);
  assert.ok(f.messages.some(message => message.type === 'result' && message.isFinal));
});

test('without expected words the hybrid decoder can reuse its exact plain partial on stop', async () => {
  const f = fixture(0, { hybrid: true });
  await f.start('test'); await f.audio(tone(1)); f.flush(); await f.stop();
  assert.deepEqual(f.decodeKinds, [false]);
});

test('a forced hybrid commit uses verification while its provisional tail uses the fast decoder', async () => {
  const f = fixture(0, { hybrid: true });
  await f.start('test'); await f.send({ type: 'bias', sessionId: 'test', words: ['بسم', 'الله'] });
  for (let index = 0; index < 36; index++) await f.audio(tone(.2));
  f.flush();
  assert.deepEqual(f.decodeKinds, [true, false]);
  await f.stop(); assert.equal(f.decodeKinds.at(-1), true);
});

test('an unbiased decoder reuses the same PCM result when unused reference context changes', async () => {
  const f = fixture(); await f.start('test'); await f.audio(tone(.8)); f.flush();
  await f.send({ type: 'bias', sessionId: 'test', words: ['بسم', 'الله'] }); await f.stop();
  assert.equal(f.decodes.length, 1);
  assert.ok(f.messages.some(message => message.type === 'result' && message.isFinal));
});

test('carried overlap cannot bypass adaptive decoding before uncommitted audio reaches the hard limit', async () => {
  const f = fixture(3000);
  await f.send({ type: 'start', sessionId: 'test', diagnostics: true });
  const audio = tone(11);
  for (let i = 16000 * 6; i < 16000 * 6.2; i++) audio[i] *= 0.4;
  await f.audio(audio); f.flush();
  const commits = () => f.messages.filter(m => m.type === 'diagnostic' && m.event === 'commit');
  assert.equal(commits().length, 1);
  assert.equal(f.decodes.length, 2);
  const initialDecodes = f.decodes.length;
  // The retained prefix plus new audio exceeds seven seconds, but fewer than
  // seven seconds are uncommitted. Respect the measured 3.6-second cadence.
  await f.audio(tone(1.2)); f.flush();
  assert.equal(f.decodes.length, initialDecodes, 'Already committed context must not trigger another expensive decode');
  // The real hard bound still bypasses the interval when enough NEW audio arrives.
  await f.audio(tone(1.2)); f.flush();
  assert.ok(commits().length >= 2, 'Seven seconds of uncommitted PCM must still commit promptly');
});

test('a voiced phrase that decodes to nothing is retried from a start 0.1 s later', async () => {
  // Recorded 2026-11-12: one exact window of clear speech decoded to '' while
  // the same audio started 0.1 s later read whole.
  const f = fixture(0, { results: count => ({ text: count === 1 ? '' : 'recovered words' }) }); await f.start('test');
  await f.audio(tone(2, 0.6)); f.flush();
  assert.equal(f.decodes.length, 2);
  assert.equal(f.decodes[0].length - f.decodes[1].length, 1600);
  assert.equal(f.messages.filter(m => m.type === 'result').at(-1).text, 'recovered words');
});

test('a short or unvoiced empty decode is not retried', async () => {
  const f = fixture(0, { results: () => ({ text: '' }) }); await f.start('test');
  await f.audio(tone(1, 0.6)); f.flush();
  assert.equal(f.decodes.length, 1);
});
