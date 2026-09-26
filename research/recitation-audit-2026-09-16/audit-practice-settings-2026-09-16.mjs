// Executes the real listening/practice component and queue helpers. Audio,
// time, storage, and parent navigation are controlled browser-boundary doubles.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from '../../app/node_modules/typescript/lib/typescript.js';
import { defaultPreferences } from '../../app/app/app-model.ts';
import * as practiceTools from '../../app/app/practice-tools.ts';

const require = createRequire(new URL('../../app/package.json', import.meta.url));
const chapters = require('quran-json/dist/chapters/en/index.json');
const code = ts.transpileModule(readFileSync(new URL('../../app/app/reader-practice.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const deferred = () => { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

function practiceHost({ preferences = {}, onPractice = async () => {}, onTest = async () => {}, playResults = [], storageData = new Map() } = {}) {
  let cursor = 0; let effects = []; let dirty = true; let mounted = true; let tree; let nextTimer = 0; let afterUnmountWrites = 0;
  const slots = []; const audios = []; const plays = []; const timers = new Map(); const allTimers = new Map();
  const documentEvents = new Map(); const stored = storageData; const writes = []; const practiceCalls = []; const testCalls = []; const preferenceChanges = [];
  const document = { hidden: false, addEventListener: (name, callback) => documentEvents.set(name, callback), removeEventListener: (name) => documentEvents.delete(name) };
  const storage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => { writes.push([key, value]); stored.set(key, String(value)); } };
  class MockAudio {
    src = ''; playbackRate = 1; preload = ''; onended = null; onerror = null; pauses = 0; loads = 0;
    constructor() { audios.push(this); }
    play() { plays.push({ src: this.src, speed: this.playbackRate }); return playResults.shift() ?? Promise.resolve(); }
    pause() { this.pauses++; }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() { this.loads++; }
  }
  const react = {
    useState(initial) {
      const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (update) => { if (!mounted) afterUnmountWrites++; const value = typeof update === 'function' ? update(slots[index].value) : update; if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useEffect(callback, deps) {
      const index = cursor++; const previous = slots[index];
      if (!previous || !sameDeps(previous.deps, deps)) { slots[index] = { deps, cleanup: previous?.cleanup }; effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = callback(); }); }
    },
  };
  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const dependencies = { react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'lucide-react': new Proxy({}, { get: (_target, name) => `Icon:${String(name)}` }), './data': { chapters }, './ui': { Sheet: 'Sheet' }, './practice-tools': practiceTools };
  const exports = {};
  const setTimeout = (callback, delay) => { const id = ++nextTimer; const timer = { callback, delay }; timers.set(id, timer); allTimers.set(id, timer); return id; };
  const clearTimeout = (id) => timers.delete(id);
  vm.runInNewContext(code, { exports, require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; }, console, document, localStorage: storage, Audio: MockAudio, AbortController, setTimeout, clearTimeout, window: { setTimeout, clearTimeout, localStorage: storage } });
  const props = {
    reference: { chapterId: 1, verseId: 1 }, preferences: { ...defaultPreferences, ...preferences },
    updatePreferences(patch) { preferenceChanges.push(patch); props.preferences = { ...props.preferences, ...patch }; dirty = true; },
    onPractice(...args) { practiceCalls.push(args); return onPractice(...args); },
    onTest(...args) { testCalls.push(args); return onTest(...args); },
    onClose() { unmount(); },
  };
  function render() { cursor = 0; effects = []; dirty = false; tree = exports.ReaderPracticeSheet(props); for (const effect of effects) effect(); }
  async function settle() { for (let round = 0; round < 20; round++) { await Promise.resolve(); if (dirty && mounted) render(); } }
  function nodes(predicate, root = tree) {
    if (!root || typeof root !== 'object') return [];
    if (Array.isArray(root)) return root.flatMap((child) => nodes(predicate, child));
    return [...(predicate(root) ? [root] : []), ...nodes(predicate, root.props?.children ?? null)];
  }
  const text = (root) => root == null || typeof root === 'boolean' ? '' : typeof root !== 'object' ? String(root) : Array.isArray(root) ? root.map(text).join('') : text(root.props?.children);
  const one = (predicate) => { const result = nodes(predicate); assert.equal(result.length, 1, 'Expected one matching control'); return result[0]; };
  const button = (label) => one((node) => node.type === 'button' && text(node) === label);
  function unmount() { if (!mounted) return; mounted = false; for (const slot of slots) slot?.cleanup?.(); }
  return {
    audios, plays, timers, allTimers, documentEvents, stored, writes, practiceCalls, testCalls, preferenceChanges, settle, unmount,
    async ready() { render(); await settle(); },
    async click(label) { const control = button(label); assert.ok(!control.props.disabled, `${label} must be enabled`); control.props.onClick(); await settle(); },
    button, text: () => text(tree), afterUnmountWrites: () => afterUnmountWrites, mounted: () => mounted,
    async field(label, value) { const fieldset = one((node) => node.type === 'fieldset'); assert.ok(!fieldset.props.disabled, 'Fields must be enabled'); const node = one((node) => node.type === 'label' && node.props.children[0] === label); const input = nodes((child) => child.type === 'select' || child.type === 'input', node)[0]; input.props.onChange({ target: { value: String(value) } }); await settle(); },
    async ended() { assert.equal(typeof audios.at(-1)?.onended, 'function'); audios.at(-1).onended(); await settle(); },
    async fireNextTimer() { const [id, timer] = timers.entries().next().value ?? []; assert.ok(timer, 'Expected a scheduled listening delay'); timers.delete(id); timer.callback(); await settle(); return timer.delay; },
    async hidden(value = true) { document.hidden = value; documentEvents.get('visibilitychange')?.(); await settle(); },
    async close() { tree.props.onClose(); await settle(); },
  };
}

test('AUDIT: configured reciter and 1.75x silently fall back to a different voice and 1x', async () => {
  const host = practiceHost({ preferences: { reciter: 'Yasser Al-Dosari', speed: 1.75 } });
  await host.ready();
  await host.click('Listen and repeat');
  assert.match(host.plays[0].src, /Husary_128kbps_Mujawwad/);
  assert.equal(host.plays[0].speed, 1);
  assert.deepEqual(host.preferenceChanges, []);
  console.log('REPRODUCED: Settings permits Yasser Al-Dosari at 1.75x; actual practice uses Husary Mujawwad at 1x without updating saved preference.');
  host.unmount();
});

