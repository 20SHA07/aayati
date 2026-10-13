// Renders VoicePackSheet with stubbed React/DOM deps and checks the
// download/verify/saved copy: cache-sourced loads say "Checking saved voice
// pack" (nothing is downloaded), an update says "Updating voice pack", and a
// pack already committed to Cache Storage shows "Saved on this device" with a
// "Load voice engine" button. Same controlled-boundary style as
// test-tajweed-drill.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync(new URL('../app/voice-pack-sheet.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
const dependencies = {
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: Symbol.for('fragment') },
  'lucide-react': new Proxy({}, { get: (_target, name) => `Icon:${String(name)}` }),
  './ui': { Sheet: 'Sheet' },
  './offline-reading-download': { OfflineReadingDownload: () => null },
};

function render(props) {
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; },
  });
  return exports.VoicePackSheet({ onLoad() {}, onStart() {}, onSample() {}, onStop() {}, onCancel() {}, onRemove() {}, onClose() {}, transcript: '', error: null, cacheWarning: null, progress: { loaded: 0, total: 0 }, ...props });
}

function nodes(predicate, root) {
  if (!root || typeof root !== 'object') return [];
  if (Array.isArray(root)) return root.flatMap((child) => nodes(predicate, child));
  return [...(predicate(root) ? [root] : []), ...nodes(predicate, root.props?.children ?? null)];
}
const text = (root) => root == null || typeof root === 'boolean' ? '' : typeof root !== 'object' ? String(root) : Array.isArray(root) ? root.map(text).join('') : text(root.props?.children);

test('a cache-sourced load reads "Checking saved voice pack" and promises no download', () => {
  const tree = render({ status: 'verifying', progress: { loaded: 50e6, total: 100e6 } });
  assert.match(text(tree), /Checking saved voice pack · 50%/);
  assert.match(text(tree), /Loading from this device — nothing is downloaded/);
  assert.equal(nodes((node) => node.type === 'progress' && node.props['aria-label'] === 'Voice pack check', tree).length, 1);
  assert.doesNotMatch(text(tree), /Keep this page open/);
});

test('a version change announces "Updating voice pack"', () => {
  const tree = render({ status: 'downloading', packUpdate: true, progress: { loaded: 10e6, total: 100e6 } });
  assert.match(text(tree), /Updating voice pack · 10%/);
  assert.match(text(tree), /Keep this page open/);
});

test('a saved pack shows "Saved on this device" and the button becomes "Load voice engine"', () => {
  const tree = render({ status: 'unloaded', savedPack: { version: 'sherpa-v1' } });
  assert.match(text(tree), /Saved on this device · sherpa-v1/);
  const primary = nodes((node) => node.props?.className === 'primary-action', tree);
  assert.equal(text(primary[0]), 'Load voice engine');
});

test('without a saved pack the button still offers a download', () => {
  const tree = render({ status: 'unloaded' });
  assert.doesNotMatch(text(tree), /Saved on this device/);
  const primary = nodes((node) => node.props?.className === 'primary-action', tree);
  assert.equal(text(primary[0]), 'Download / load voice pack');
});
