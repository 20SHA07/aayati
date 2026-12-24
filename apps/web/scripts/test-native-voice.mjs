// The iPhone app runs the audio model itself (ios-shell): the worker must use
// it when offered, never load the browser model beside it, and fall back when
// the app cannot run it.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createFollowEngine } from '../public/offline-recitation/follow/follow-engine.mjs';

const source = readFileSync(new URL('../public/offline-recitation/recognizer-worker.js', import.meta.url), 'utf8');
const tokensText = readFileSync(new URL('../../../packages/voice-pack/offline-recitation/models/tokens.txt', import.meta.url), 'utf8');

function worker(answer) {
  const messages = [], asked = [];
  const sandbox = { URL, Float32Array, Uint8Array, AbortController, DOMException, performance, console, setTimeout, clearTimeout,
    location: { href: 'http://127.0.0.1:47321/offline-recitation/recognizer-worker.js' },
    postMessage: (value) => messages.push(value), close() {}, caches: { open: async () => { throw new Error('no storage'); } },
    fetch: async (url) => { asked.push(new URL(url).pathname); return answer(new URL(url).pathname); } };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox); vm.runInContext(source, context);
  return { messages, asked, send: (data) => context.onmessage({ data }) };
}

test('the app runs the model: ready without fetching the browser model', async () => {
  const { messages, asked, send } = worker((path) => (path === '/native/voice' ? Response.json({ ready: true, packVersion: 'pack-1', threads: 2, runMs: 40, loadMs: 900 }) : new Response(tokensText)));
  await send({ type: 'load', native: true, engine: 'follow' });   // as the page asks
  const ready = messages.find((message) => message.type === 'ready');
  assert.deepEqual([ready.packVersion, ready.saved, ready.backend], ['pack-1', true, 'native']);
  assert.deepEqual(asked.sort(), ['/native/voice', '/offline-recitation/models/tokens.txt']);
});

test('the app cannot run it: the browser engine loads as on the web', async () => {
  const { messages, asked, send } = worker(() => new Response('', { status: 503 }));
  await send({ type: 'load', native: true });
  assert.ok(asked.includes('/offline-recitation/model-manifest.json'));
  assert.ok(!messages.some((message) => message.type === 'ready'));
});

test('a browser never asks for the native model', async () => {
  const { asked, send } = worker(() => new Response('', { status: 503 }));
  await send({ type: 'load' });
  assert.ok(!asked.includes('/native/voice'));
});

test('the engine follows on whatever the native model returns, and reports an unreadable answer', async () => {
  const vocab = tokensText.split(/\r?\n/).filter(Boolean).length;
  const run = async (nativeModel) => {
    const posted = [];
    const engine = await createFollowEngine({ tokensText, nativeModel, post: (message) => posted.push(message), diag() {} });
    engine.begin('s');
    engine.accept(Float32Array.from({ length: 16000 }, (_, i) => 0.3 * Math.sin(i / 9)));
    await engine.finish();
    return posted;
  };
  let asked = 0;
  assert.ok(!(await run(async (features) => { asked += 1; assert.equal(features.length % 80, 0); return new Float32Array(12 * vocab).fill(-7); })).some((message) => message.type === 'error'));
  assert.ok(asked > 0);
  assert.match((await run(async () => new Float32Array(vocab + 1))).find((message) => message.type === 'error').message, /unreadable/);
});
