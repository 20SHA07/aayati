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

function render(props, packBytes = null) {
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require(name) { if (name === 'react') return { useEffect() {}, useState: () => [packBytes, () => {}] }; assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; },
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

test('a saved pack shows "Saved on this device" and the button becomes "Prepare recitation"', () => {
  const tree = render({ status: 'unloaded', savedPack: { version: 'sherpa-v1' } });
  assert.match(text(tree), /Saved on this device/);
  assert.doesNotMatch(text(tree), /sherpa-v1/);
  const primary = nodes((node) => node.props?.className === 'primary-action', tree);
  assert.equal(text(primary[0]), 'Prepare recitation');
});

test('without a saved pack the button still offers a download', () => {
  const tree = render({ status: 'unloaded' });
  assert.doesNotMatch(text(tree), /Saved on this device/);
  const primary = nodes((node) => node.props?.className === 'primary-action', tree);
  assert.equal(text(primary[0]), 'Download voice pack');
});


test('download size comes from current metadata, not the retired 480 MB pack', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/offline-recitation/model-manifest.json', import.meta.url), 'utf8'));
  const bytes = manifest.files.reduce((sum, file) => sum + file.size, 0);
  const tree = render({ status: 'unloaded' }, bytes);
  assert.match(text(tree), new RegExp('About ' + Math.ceil(bytes / 1e6) + ' MB'));
  assert.doesNotMatch(text(tree), /480 MB/);
  assert.doesNotMatch(text(render({ status: 'unloaded' })), /About .* MB/);
});

test('sample is discoverable before setup and enabled only when the engine is ready', () => {
  const sample = tree => nodes(node => node.props.className === 'voice-pack-sample', tree)[0];
  assert.equal(sample(render({ status: 'unloaded' })).props.disabled, true);
  assert.equal(sample(render({ status: 'loading' })).props.disabled, true);
  let calls = 0;
  const ready = render({ status: 'ready', onSample: () => calls++ });
  assert.equal(sample(ready).props.disabled, false);
  assert.match(text(ready), /No microphone needed/);
  sample(ready).props.onClick();
  assert.equal(calls, 1);
});

test('the main action preserves setup, cancellation, start and stop behavior', () => {
  for (const [status, callback] of [['unloaded', 'onLoad'], ['downloading', 'onCancel'], ['ready', 'onStart'], ['listening', 'onStop']]) {
    let calls = 0;
    const tree = render({ status, [callback]: () => calls++ });
    nodes(node => node.props.className === 'primary-action', tree)[0].props.onClick();
    assert.equal(calls, 1, status);
  }
});

test('desktop mode connects without offering a browser pack download or removal', () => {
  let connects = 0, switches = 0;
  const tree = render({ status: 'unloaded', desktopMode: true, desktopAvailable: true, savedPack: {version:'saved'}, onLoad: () => connects++, onBrowser: () => switches++ }, 210e6);
  assert.match(text(tree), /Desktop voice engine/);
  assert.doesNotMatch(text(tree), /Download voice pack|Remove downloaded voice pack|One-time download/);
  nodes(node => node.props.className === 'primary-action', tree)[0].props.onClick();
  nodes(node => node.type === 'button' && text(node).startsWith('Use browser engine'), tree)[0].props.onClick();
  assert.equal(connects, 1); assert.equal(switches, 1);
  assert.match(text(tree), /no external audio upload/);
});
