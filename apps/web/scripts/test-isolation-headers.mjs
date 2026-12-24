// The voice engine runs its WebAssembly on several threads only when the page
// is cross-origin isolated. These checks keep the three places that send the
// headers (dev server, Next config, static headers file) from drifting apart.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const COOP = 'same-origin', COEP = 'credentialless';

test('the static headers file isolates every path', () => {
  const text = read('public/_headers');
  assert.match(text, /^\/\*/m);
  assert.ok(text.includes(`Cross-Origin-Opener-Policy: ${COOP}`) && text.includes(`Cross-Origin-Embedder-Policy: ${COEP}`));
});

test('the Next config isolates the home page and every other path', () => {
  const text = read('next.config.ts');
  assert.ok(text.includes("source: '/'") && text.includes("source: '/:path*'"), 'the bare "/" needs its own entry');
  assert.ok(text.includes(`'${COOP}'`) && text.includes(`'${COEP}'`));
});

test('the dev server sends the same two headers', () => {
  const text = read('vite.config.ts');
  assert.ok(text.includes("'Cross-Origin-Opener-Policy', 'same-origin'") && text.includes("'Cross-Origin-Embedder-Policy', safari ? 'require-corp' : 'credentialless'"));
});

test('the voice worker only uses threads after checking they can start', () => {
  const text = read('public/offline-recitation/recognizer-worker.js');
  assert.ok(text.includes('crossOriginIsolated === true ? threadWorkersStart() : false'));
  assert.ok(text.includes('threaded ? Math.max('), 'the check decides the thread count');
  assert.ok(text.includes('ort.env.wasm.numThreads = 1;'), 'a one-thread fallback exists');
});
