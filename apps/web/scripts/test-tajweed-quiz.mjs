// Tests the tajweed-quiz storage helpers (load/validate/draw/persist) and a
// render smoke of TajweedQuizSheet with a controlled tajweed word map. React,
// storage and the asset fetch are controlled browser-boundary doubles in the
// style of test-reader-practice.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as core from '@hifz/recitation-core';
import * as tajweedQuiz from '../app/tajweed-quiz.ts';
import * as tajweedStore from '../app/tajweed-quiz-store.ts';

const require = createRequire(import.meta.url);
const chapters = require('quran-json/dist/chapters/en/index.json');
const code = ts.transpileModule(readFileSync(new URL('../app/reader-tajweed.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

const WORDS = {
  '1:1:1': 'بِسۡمِ',
  '1:1:2': '[ham_wasl:ٱ]للَّهِ',
  '1:1:3': '[ham_wasl:ٱ][laam_shamsiyah:ل]رَّحۡمَ[madda_normal:ـٰ]نِ',
  '1:1:4': '[ham_wasl:ٱ][laam_shamsiyah:ل]رَّح[madda_permissible:ِي]مِ',
};

const memoryStorage = (initial = {}) => {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
  };
};

test('load validates the stored blob and falls back to an empty state', () => {
  const empty = memoryStorage();
  assert.deepEqual(tajweedStore.loadTajweedQuizState(empty), { version: 1, scores: {}, bags: {}, last: null, drill: { scores: {}, bags: {} } });
  const corrupt = memoryStorage({ [tajweedStore.TAJWEED_QUIZ_KEY]: '{oops' });
  assert.equal(tajweedStore.loadTajweedQuizState(corrupt).version, 1);
  const badShape = memoryStorage({ [tajweedStore.TAJWEED_QUIZ_KEY]: JSON.stringify({ version: 2, scores: {} }) });
  assert.equal(tajweedStore.loadTajweedQuizState(badShape).version, 1);
  const mixed = memoryStorage({
    [tajweedStore.TAJWEED_QUIZ_KEY]: JSON.stringify({
      version: 1,
      scores: { qalaqah: { asked: 2, correct: 1, updatedAt: 'x' }, bogus: { asked: -1 } },
      bags: { 'all:1': ['identify:1:1:1:0', 'junk'], 'all:2': ['identify:1:2:1:0'] },
      last: { family: 'madd', chapterId: 112 },
    }),
  });
  const loaded = tajweedStore.loadTajweedQuizState(mixed);
  assert.equal(loaded.scores.bogus, undefined, 'invalid score entries drop the whole scores map');
  assert.equal(loaded.scores.qalaqah, undefined);
  assert.deepEqual(loaded.bags, { 'all:2': ['identify:1:2:1:0'] }, 'a bag with a malformed id invalidates only that bag');
  assert.deepEqual(loaded.last, { family: 'madd', chapterId: 112 });
});

test('draw consumes the persisted bag, refills it once empty and records the last scope', () => {
  const storage = memoryStorage();
  const scope = { family: 'all', chapterId: 1 };
  const candidates = tajweedQuiz.tajweedQuestionCandidates(WORDS, scope);
  let state = tajweedStore.loadTajweedQuizState(storage);
  const seen = new Set();
  for (let i = 0; i < candidates.length; i++) {
    const drawn = tajweedStore.drawTajweedQuestionId(storage, state, scope, candidates, () => 0.42);
    assert.ok(drawn);
    seen.add(drawn.id);
    state = drawn.state;
  }
  assert.equal(seen.size, candidates.length, 'every candidate is drawn once before reuse');
  const persisted = JSON.parse(storage.map.get(tajweedStore.TAJWEED_QUIZ_KEY));
  assert.deepEqual(persisted.last, scope);
  // The bag is exhausted; the next draw refills it (up to 40 ids) and takes one.
  assert.equal(persisted.bags['all:1'].length, 0);
  const expected = Math.min(tajweedStore.TAJWEED_BAG_LIMIT, candidates.length) - 1;
  const redrawn = tajweedStore.drawTajweedQuestionId(storage, state, scope, candidates);
  assert.equal(JSON.parse(storage.map.get(tajweedStore.TAJWEED_QUIZ_KEY)).bags['all:1'].length, expected);
  state = tajweedStore.restoreTajweedQuestionId(storage, redrawn.state, scope, redrawn.id);
  assert.equal(JSON.parse(storage.map.get(tajweedStore.TAJWEED_QUIZ_KEY)).bags['all:1'].length, expected + 1);
});

test('consecutive draws advance the bag — an unbuildable id is not redrawn', () => {
  const storage = memoryStorage();
  const scope = { family: 'all', chapterId: 1 };
  const candidates = tajweedQuiz.tajweedQuestionCandidates(WORDS, scope);
  let state = tajweedStore.loadTajweedQuizState(storage);
  const first = tajweedStore.drawTajweedQuestionId(storage, state, scope, candidates);
  const second = tajweedStore.drawTajweedQuestionId(storage, first.state, scope, candidates);
  assert.ok(first && second);
  assert.notEqual(first.id, second.id, 'the store must advance past a consumed id');
});

test('draw on an empty candidate list returns null and writes nothing', () => {
  const storage = memoryStorage();
  const state = tajweedStore.loadTajweedQuizState(storage);
  assert.equal(tajweedStore.drawTajweedQuestionId(storage, state, { family: 'madd', chapterId: 2 }, []), null);
  assert.equal(storage.map.has(tajweedStore.TAJWEED_QUIZ_KEY), false);
});

function quizHost({ words = WORDS, storageData = new Map() } = {}) {
  let cursor = 0; let effects = []; let dirty = true; let tree;
  const slots = [];
  const stored = storageData;
  const storage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)) };
  const react = {
    useState(initial) {
      const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (update) => { const value = typeof update === 'function' ? update(slots[index].value) : update; if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useEffect(callback, deps) {
      const index = cursor++; const previous = slots[index];
      if (!previous || !sameDeps(previous.deps, deps)) { slots[index] = { deps, cleanup: previous?.cleanup }; effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = callback(); }); }
    },
  };
  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const dependencies = {
    react,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: Symbol.for('fragment') },
    'lucide-react': new Proxy({}, { get: (_target, name) => `Icon:${String(name)}` }),
    '@hifz/recitation-core': core,
    './ui': { Sheet: 'Sheet' },
    './tajweed': { ...core, loadTajweedWords: async () => words, tajweedSpans: (map, key, plain) => { const marked = key ? map?.[key] : undefined; return marked ? core.parseTajweed(marked) : [{ rule: null, text: plain }]; } },
    './tajweed-quiz': tajweedQuiz,
    './tajweed-quiz-store': tajweedStore,
    './data': { chapters },
  };
  const exports = {};
  vm.runInNewContext(code, { exports, require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; }, console, localStorage: storage });
  let closed = 0;
  const props = { reference: { chapterId: 1 }, onClose() { closed++; } };
  function render() { cursor = 0; effects = []; dirty = false; tree = exports.TajweedQuizSheet(props); for (const effect of effects) effect(); }
  async function settle() { for (let round = 0; round < 20; round++) { await Promise.resolve(); if (dirty) render(); } }
  function nodes(predicate, root = tree) {
    if (!root || typeof root !== 'object') return [];
    if (Array.isArray(root)) return root.flatMap((child) => nodes(predicate, child));
    return [...(predicate(root) ? [root] : []), ...nodes(predicate, root.props?.children ?? null)];
  }
  const text = (root) => root == null || typeof root === 'boolean' ? '' : typeof root !== 'object' ? String(root) : Array.isArray(root) ? root.map(text).join('') : text(root.props?.children);
  return {
    nodes, stored,
    async ready() { render(); await settle(); },
    text: () => text(tree),
    async click(node) { assert.ok(node, 'Expected a node to click'); node.props.onClick(); await settle(); },
    button(label) { const found = nodes((node) => node.type === 'button' && text(node) === label); assert.equal(found.length, 1, `button ${label}`); return found[0]; },
    closes: () => closed,
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('the quiz sheet starts a session, answers a question and persists the result', async () => {
  const stored = new Map();
  const host = quizHost({ storageData: stored });
  await host.ready();
  assert.match(host.text(), /Know your rules/);
  assert.match(host.text(), /Loading tajweed data|Your quiz|No answers recorded yet/);
  await host.click(host.button('Start'));
  assert.match(host.text(), /Which rule marks|Tap every word with/);
  const isIdentify = /Which rule marks/.test(host.text());
  const chipOrChoice = (cls) => host.nodes((node) => node.type === 'button' && String(node.props?.className ?? '').split(' ').includes(cls))[0];
  if (isIdentify) {
    await host.click(chipOrChoice('tajweed-quiz-choice'));
  } else {
    await host.click(chipOrChoice('tajweed-quiz-chip'));
    await host.click(host.button('Check'));
  }
  assert.match(host.text(), /Correct|Not quite/);
  assert.match(host.text(), /This session: [01]\/1 correct/);
  await host.click(host.button('Next question'));
  const saved = JSON.parse(stored.get(tajweedStore.TAJWEED_QUIZ_KEY));
  assert.equal(saved.version, 1);
  assert.ok(Object.keys(saved.scores).length === 1, 'one rule scored');
  assert.ok(saved.bags['all:1'], 'the remaining bag is persisted');
});

test('an unavailable tajweed asset shows a friendly message and no Start', async () => {
  const host = quizHost({ words: {} });
  await host.ready();
  assert.match(host.text(), /markup is unavailable/);
  assert.equal(host.nodes((node) => node.type === 'button' && node.props?.className === 'primary-action').length, 0);
});
