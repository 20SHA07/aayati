// Runs the actual worklet and hook control flow with deterministic audio ports.
// The protocol worker below does not simulate speech recognition; real WASM
// recognition is covered separately by offline-recitation-worker-smoke.cjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { webcrypto } from 'node:crypto';
import { PcmResampler } from '../public/audio/pcm-resampler.js';
import { prepareRecitationAudio } from '../app/recitation-audio-start.js';

const captureSource = readFileSync(new URL('../public/audio/recitation-capture.js', import.meta.url), 'utf8').replace(/^import .+;\r?$/m, '');
const hookSource = ts.transpileModule(readFileSync(new URL('../app/use-offline-recitation.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const diagnosticsExports = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../app/recitation-diagnostics.ts', import.meta.url), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, { exports: diagnosticsExports, performance });
const tick = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };

function captureProcessor(rate = 16000) {
  let Processor;
  vm.runInNewContext(captureSource, {
    PcmResampler, Float32Array, sampleRate: rate,
    AudioWorkletProcessor: class { constructor() { this.port = { onmessage: null, postMessage: null }; } },
    registerProcessor: (_name, value) => { Processor = value; },
  });
  return new Processor();
}

/** Minimal deterministic React hook lifecycle; the hook implementation is not replaced. */
function hookHost(environment, results) {
  const slots = [];
  let cursor = 0;
  let pending = [];
  let unmounted = false;
  let lateUpdates = 0;
  const equal = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const effect = (callback, deps, layout) => {
    const index = cursor++;
    const old = slots[index];
    if (!old || !equal(old.deps, deps)) {
      slots[index] = { deps, cleanup: old?.cleanup, layout };
      pending.push(() => { slots[index].cleanup?.(); slots[index].cleanup = callback(); });
    }
  };
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      const set = (value) => { if (unmounted) lateUpdates++; slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; };
      return [slots[index].value, set];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useCallback(callback, deps) { const index = cursor++; if (!slots[index] || !equal(slots[index].deps, deps)) slots[index] = { deps, callback }; return slots[index].callback; },
    useEffect(callback, deps) { effect(callback, deps, false); },
    useLayoutEffect(callback, deps) { effect(callback, deps, true); },
    useEffectEvent(callback) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { callback, event: (...args) => slots[index].callback(...args) };
      slots[index].callback = callback;
      return slots[index].event;
    },
  };
  const exports = {};
  vm.runInNewContext(hookSource, { ...environment.globals, exports, require: (name) => { if (name === './recitation-diagnostics.ts') return diagnosticsExports; if (name === './bug-reports.ts') return { saveBugReport: async () => false, bugReportSummary: () => '' }; if (name === './recitation-audio-start.js') return { prepareRecitationAudio }; if (name === './voice-shape.ts') return { voiceMeter: { push() {}, reset() {} } }; assert.equal(name, 'react'); return react; } });
  let active = true;
  return {
    render(nextActive = active) {
      active = nextActive; cursor = 0; pending = [];
      const api = exports.useOfflineRecitation((result) => results.push(result), active);
      for (const run of pending) run();
      return api;
    },
    unmount() {
      for (const slot of slots.filter((value) => value?.layout)) slot.cleanup?.();
      for (const slot of slots.filter((value) => value && !value.layout && value.cleanup)) slot.cleanup();
      unmounted = true;
    },
    get lateUpdates() { return lateUpdates; },
  };
}

function environment() {
  const workers = [];
  const contexts = [];
  const captures = [];
  const tracks = [];
  const documentEvents = new Map();
  const windowEvents = new Map();
  const state = { autoAck: true, flushEnabled: true, microphoneRequests: 0, moduleReady: null, cacheNames: new Set(['hifz-offline-recitation-bootstrap', 'hifz-offline-recitation-pack', 'hifz-offline-quran-v1', 'other-app']), cacheFailure: false };
  class ProtocolWorker {
    constructor() { this.messages = []; this.terminated = false; this.onmessage = null; this.onerror = null; workers.push(this); }
    emit(data) { if (!this.terminated) this.onmessage?.({ data }); }
    postMessage(input, transfer = []) {
      const data = structuredClone(input, { transfer });
      this.messages.push(data);
      if (data.type === 'load') queueMicrotask(() => this.emit({ type: 'ready' }));
      if (data.type === 'audio' && state.autoAck) queueMicrotask(() => this.emit({ type: 'consumed', sessionId: data.sessionId, sequence: data.sequence }));
    }
    finish() {
      const stop = this.messages.findLast((message) => message.type === 'stop');
      assert.ok(stop, 'The worker must receive stop after captured audio');
      this.emit({ type: 'result', sessionId: stop.sessionId, utteranceId: 0, text: 'protocol-final', isFinal: true });
      this.emit({ type: 'stopped', sessionId: stop.sessionId });
    }
    terminate() { this.terminated = true; }
  }
  class CaptureNode {
    constructor() {
      this.processor = captureProcessor();
      this.closed = false;
      this.port = {
        onmessage: null,
        close: () => { this.closed = true; },
        postMessage: (data) => { if (state.flushEnabled) queueMicrotask(() => this.processor.port.onmessage({ data })); },
      };
      this.processor.port.postMessage = (data, transfer = []) => {
        const copy = structuredClone(data, { transfer });
        queueMicrotask(() => { if (!this.closed) this.port.onmessage?.({ data: copy }); });
      };
      captures.push(this);
    }
    connect() {}
    disconnect() {}
    push(samples) { this.processor.process([[samples]]); }
  }
  class Context {
    constructor() { this.state = 'suspended'; this.destination = {}; this.audioWorklet = { addModule: async () => { if (state.moduleReady) await state.moduleReady; } }; this.onstatechange = null; contexts.push(this); }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; this.onstatechange?.(); }
    createMediaStreamSource() { return { connect() {} }; }
    async decodeAudioData() { return { duration: 1 }; }
    createBufferSource() { return { onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }; }
  }
  const globals = {
    console, Float32Array, ArrayBuffer, Number, Map, Set, JSON, Promise, Date, Error, DOMException,
    crypto: webcrypto, AbortController, queueMicrotask, URL, setTimeout, clearTimeout, setInterval, clearInterval,
    caches: { keys: async () => { if (state.cacheFailure) throw new Error('Site storage is unavailable'); return [...state.cacheNames]; }, delete: async key => state.cacheNames.delete(key) },
    AudioContext: Context, AudioWorkletNode: CaptureNode, Worker: ProtocolWorker,
    window: { isSecureContext: true, Worker: ProtocolWorker, WebAssembly, AudioWorkletNode: CaptureNode, addEventListener: (name, fn) => windowEvents.set(name, fn), removeEventListener: (name) => windowEvents.delete(name) },
    document: { hidden: false, addEventListener: (name, fn) => documentEvents.set(name, fn), removeEventListener: (name) => documentEvents.delete(name) },
    navigator: {
      storage: { persist: async () => true },
      mediaDevices: { getUserMedia: async () => {
        state.microphoneRequests++;
        const track = { stopped: false, onended: null, stop() { this.stopped = true; } }; tracks.push(track);
        return { getTracks: () => [track], getAudioTracks: () => [track] };
      } },
    },
    fetch: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }),
  };
  return { globals, state, workers, contexts, captures, tracks, documentEvents, windowEvents };
}

async function listening(kind = 'microphone') {
  const env = environment();
  const results = [];
  const host = hookHost(env, results);
  let api = host.render(); api.load(); await tick(); api = host.render();
  assert.equal(api.status, 'ready');
  assert.equal(await (kind === 'sample' ? api.startSample() : api.start()), true);
  api = host.render();
  assert.equal(api.status, 'listening');
  return { env, results, host, api, worker: env.workers[0], capture: env.captures[0] };
}

test('actual worklet sends first quiet PCM within 100 ms plus one render quantum and preserves its amplitude', () => {
  const processor = captureProcessor();
  const output = [];
  processor.port.postMessage = (data, transfer = []) => output.push(structuredClone(data, { transfer }));
  let inputSamples = 0;
  while (!output.length) { processor.process([[new Float32Array(128).fill(0.00001)]]); inputSamples += 128; }
  assert.equal(output[0].samples.length, 1600);
  assert.ok(inputSamples / 16000 <= 0.108, 'First packet is delivered within 108ms instead of 200ms');
  assert.ok(output[0].samples.every((sample) => Math.abs(sample - 0.00001) < 1e-10), 'Capture never gates or amplifies quiet consonants');
  processor.port.onmessage({ data: { type: 'flush' } });
  const audio = output.filter((message) => message.type === 'audio');
  assert.equal(audio.reduce((sum, message) => sum + message.samples.length, 0), inputSamples);
  assert.equal(output.at(-1).type, 'flushed');
  console.log(`Measured worklet first PCM delivery: ${inputSamples / 16}ms at16kHz; all ${inputSamples} quiet samples retained.`);
});

for (const immediate of [false, true]) test(`${immediate ? 'Immediate hide' : 'Normal stop'} stops hardware synchronously, forwards the partial tail, then waits for final acknowledgement`, async () => {
  const { env, results, host, api, worker, capture } = await listening();
  capture.push(new Float32Array(1703).fill(0.2));
  let done = false;
  const stopped = api.stop(immediate).then(() => { done = true; });
  assert.equal(env.tracks[0].stopped, true, 'Hardware is stopped before any drain await');
  assert.equal(capture.closed, false, 'Port remains open for already captured audio');
  await tick();
  const audio = worker.messages.filter((message) => message.type === 'audio');
  assert.deepEqual(audio.map((message) => message.samples.length), [1600, 103]);
  assert.ok(audio.every((message) => message.samples.every((sample) => Math.abs(sample - 0.2) < 1e-7)));
  assert.equal(worker.messages.at(-1).type, 'stop');
  assert.equal(done, false, 'Stopping remains pending until worker final+stopped');
  worker.finish(); await stopped;
  assert.equal(results.length, 1);
  assert.equal(results[0].text, 'protocol-final');
  assert.equal(capture.closed, true);
  host.unmount(); await tick();
});

test('unmount drains pending audio and delivers final evidence before retiring its worker, without late hook state updates', async () => {
  const { env, results, host, worker, capture } = await listening();
  capture.push(new Float32Array(777).fill(0.3));
  host.unmount();
  assert.equal(env.tracks[0].stopped, true);
  assert.equal(worker.terminated, false);
  await tick();
  assert.equal(worker.messages.find((message) => message.type === 'audio').samples.length, 777);
  worker.finish(); await tick();
  assert.equal(results.length, 1);
  assert.equal(worker.terminated, true);
  assert.equal(host.lateUpdates, 0);
});

test('explicit cancellation rejects queued audio/finals and retires immediately', async () => {
  const { env, results, host, api, worker, capture } = await listening();
  const sessionId = worker.messages.find((message) => message.type === 'start').sessionId;
  capture.push(new Float32Array(1703).fill(0.1));
  api.cancel(); await tick();
  assert.equal(env.tracks[0].stopped, true);
  assert.equal(worker.terminated, true);
  worker.emit({ type: 'result', sessionId, utteranceId: 0, text: 'late', isFinal: true });
  assert.equal(results.length, 0);
  assert.equal(worker.messages.filter((message) => message.type === 'audio').length, 0);
  host.unmount(); await tick();
});

test('concurrent stop requests share the same final acknowledgement and do not cut off the first drain', async () => {
  const { host, api, worker, capture } = await listening();
  capture.push(new Float32Array(345).fill(0.1));
  const first = api.stop();
  const second = api.stop(true);
  assert.equal(first, second);
  await tick();
  assert.equal(worker.messages.filter((message) => message.type === 'stop').length, 1);
  assert.equal(worker.messages.find((message) => message.type === 'audio').samples.length, 345);
  worker.finish(); await first;
  host.unmount(); await tick();
});

test('sample uses the same lossless drain and never requests microphone access', async () => {
  const { env, host, api, worker, capture } = await listening('sample');
  capture.push(new Float32Array(1633).fill(0.15));
  const stopped = api.stop(true); await tick();
  assert.equal(env.state.microphoneRequests, 0);
  assert.equal(worker.messages.filter((message) => message.type === 'audio').reduce((sum, message) => sum + message.samples.length, 0), 1633);
  worker.finish(); await stopped;
  host.unmount(); await tick();
});

test('capture drain has a bounded timeout when a suspended worklet cannot acknowledge', async () => {
  const { env, host, api, worker } = await listening();
  env.state.flushEnabled = false;
  const began = performance.now();
  const stopped = api.stop(true);
  assert.equal(env.tracks[0].stopped, true);
  await new Promise((resolve) => setTimeout(resolve, 230));
  assert.ok(worker.messages.some((message) => message.type === 'stop'));
  assert.ok(performance.now() - began < 1000);
  worker.finish(); await stopped;
  host.unmount(); await tick();
});

test('unacknowledged worker audio remains bounded and stops capture instead of silently dropping chunks', async () => {
  const { env, host, worker, capture } = await listening();
  env.state.autoAck = false;
  for (let index = 0; index < 121; index++) { capture.push(new Float32Array(1600).fill(0.1)); await tick(); }
  assert.equal(worker.terminated, true);
  assert.equal(env.tracks[0].stopped, true);
  assert.equal(worker.messages.filter((message) => message.type === 'audio').length, 120);
  const api = host.render();
  assert.equal(api.status, 'error');
  assert.match(api.error, /could not keep up/);
  host.unmount(); await tick();
});

test('worklet preparation completes before microphone access, avoiding an uncaptured first-word window', async () => {
  const env = environment();
  let ready;
  env.state.moduleReady = new Promise((resolve) => { ready = resolve; });
  const host = hookHost(env, []);
  let api = host.render(); api.load(); await tick(); api = host.render();
  const start = api.start(); await tick();
  assert.equal(env.state.microphoneRequests, 0, 'Hardware stays closed while the worklet module loads');
  ready(); assert.equal(await start, true);
  assert.equal(env.state.microphoneRequests, 1);
  assert.equal(env.captures.length, 1);
  api = host.render(); const stopped = api.stop(); await tick(); env.workers[0].finish(); await stopped;
  host.unmount(); await tick();
});

test('cancel during worklet preparation never opens the microphone after the module finishes', async () => {
  const env = environment();
  let ready;
  env.state.moduleReady = new Promise((resolve) => { ready = resolve; });
  const host = hookHost(env, []);
  let api = host.render(); api.load(); await tick(); api = host.render();
  const start = api.start(); await tick(); api.cancel(); ready();
  assert.equal(await start, false);
  assert.equal(env.state.microphoneRequests, 0);
  assert.equal(env.workers[0].terminated, true);
  assert.equal(env.contexts[0].state, 'closed');
  host.unmount(); await tick();
});

test('voice-pack removal repairs unloaded and failed states without loading the model or touching reading storage', async () => {
  for (const failed of [false, true]) {
    const env = environment(), host = hookHost(env, []);
    let api = host.render();
    if (failed) {
      api.load(); await tick();
      env.workers[0].emit({ type: 'error', message: 'Corrupt cache' });
      api = host.render(); assert.equal(api.status, 'error'); assert.equal(env.workers[0].terminated, true);
    }
    const before = env.workers.length;
    await api.removePack(); api = host.render();
    assert.equal(api.status, 'unloaded'); assert.equal(api.error, null);
    assert.equal(env.workers.length, before, 'Removal does not depend on initializing a recognizer');
    assert.deepEqual([...env.state.cacheNames], ['hifz-offline-quran-v1', 'other-app']);
    assert.equal(env.state.microphoneRequests, 0);
    host.unmount(); await tick();
  }
});

test('voice-pack removal failure remains retryable, and a retired lock callback cannot delete a new pack', async () => {
  const env = environment(), host = hookHost(env, []);
  let api = host.render(); env.state.cacheFailure = true;
  await api.removePack(); api = host.render();
  assert.equal(api.status, 'error'); assert.match(api.error, /storage/);
  env.state.cacheFailure = false;
  let unlock;
  env.globals.navigator.locks = { request: (_name, callback) => new Promise((resolve) => { unlock = async () => resolve(await callback()); }) };
  const pending = api.removePack();
  api.cancel(); env.state.cacheNames.add('hifz-offline-recitation-new');
  await unlock(); await pending;
  assert.ok(env.state.cacheNames.has('hifz-offline-recitation-new'));
  assert.equal(host.render().status, 'unloaded');
  host.unmount(); await tick();
});

test('pack removal cannot interrupt an active microphone session', async () => {
  const { env, host, api, worker } = await listening();
  await api.removePack();
  assert.equal(worker.terminated, false); assert.equal(env.tracks[0].stopped, false);
  assert.ok(env.state.cacheNames.has('hifz-offline-recitation-pack'));
  const stopped = api.stop(); await tick(); worker.finish(); await stopped;
  host.unmount(); await tick();
});


test('expected-word updates carry the active capture session and stop after cancellation', async () => {
  const { host, api, worker } = await listening();
  const session = worker.messages.find(message => message.type === 'start').sessionId;
  api.sendBias(['بسم', 'الله']);
  const sent = worker.messages.filter(message => message.type === 'bias');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].sessionId, session);
  assert.deepEqual(sent[0].words, ['بسم', 'الله']);
  api.cancel();
  api.sendBias(['الرحمن']);
  assert.equal(worker.messages.filter(message => message.type === 'bias').length, 1);
  host.unmount(); await tick();
});

test('desktop selection uses loopback only and switching engines retires the old worker', async () => {
  const env = environment(), results = [];
  env.globals.window.location = { hostname: 'localhost', href: 'http://localhost:3000/?voice=desktop' };
  const host = hookHost(env, results);host.render();await tick();
  let api=host.render();assert.equal(api.desktopAvailable,true);assert.equal(api.desktopMode,true);
  api.load();await tick();api=host.render();
  assert.equal(env.workers[0].messages.find(m=>m.type==='load').serverUrl,'http://127.0.0.1:8765/');
  api.useBrowserEngine();api=host.render();assert.equal(api.desktopMode,false);assert.equal(env.workers[0].terminated,true);
  api.load();await tick();
  assert.equal(env.workers[1].messages.find(m=>m.type==='load').serverUrl,undefined);
  host.unmount();await tick();
});

test('remote web origins cannot select the desktop engine through a query flag', async () => {
  const env=environment();env.globals.window.location={hostname:'example.com',href:'https://example.com/?voice=desktop'};
  const host=hookHost(env,[]);host.render();await tick();const api=host.render();
  assert.equal(api.desktopAvailable,false);assert.equal(api.desktopMode,false);host.unmount();await tick();
});

test('sound still waiting in the audio buffer is kept when the recitation stops', () => {
  const processor = captureProcessor();
  const sent = [];
  processor.port.postMessage = (message) => sent.push(message);
  const quantum = (value) => processor.process([[new Float32Array(128).fill(value)]]);
  quantum(.5);
  processor.port.onmessage({ data: { type: 'flush', drainFrames: 256 } });
  assert.equal(sent.length, 0, 'the flush waits for the buffered sound');
  quantum(.5);
  processor.process([[]]); // The stopped microphone may supply nothing more.
  assert.deepEqual(sent.map(({ type }) => type), ['audio', 'flushed']);
  assert.equal(sent[0].samples.length, 256);
  quantum(.5);
  assert.equal(sent.length, 2, 'nothing is captured after the flush');
});

test('the microphone is read through a buffer large enough not to lose sound', () => {
  const source = readFileSync(new URL('../app/use-offline-recitation.ts', import.meta.url), 'utf8');
  assert.match(source, /CAPTURE_BUFFER_SECONDS = 0\.2;/);
  assert.doesNotMatch(source, /latencyHint: 'interactive'/);
});
