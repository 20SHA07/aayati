// Exercises the real ReaderPage JSX, aligner, journal and durable storage path.
// Voice input and the browser shell are deterministic doubles; these checks do
// not measure ASR accuracy, audio playback or physical-device rendering.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import ts from '../../app/node_modules/typescript/lib/typescript.js';
import * as alignment from '../../app/app/recitation-alignment.ts';
import * as sessions from '../../app/app/recitation-sessions.ts';
import * as practiceTools from '../../app/app/practice-tools.ts';
import { defaultPreferences } from '../../app/app/app-model.ts';
import * as quranMeta from '../../app/node_modules/quran-meta/dist/hafs.js';

const require = createRequire(new URL('../../app/package.json', import.meta.url));
const chapters = require('quran-json/dist/chapters/en/index.json');
const source = (name) => ts.transpileModule(readFileSync(new URL(`../../app/app/${name}`, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const readerSource = source('reader.tsx');
const journalSource = source('reader-session.ts');
const json = (path) => JSON.parse(readFileSync(new URL(`../../app/public${path}`, import.meta.url), 'utf8'));
const key = (word) => `${word.chapterId}:${word.verseId}:${word.position}`;
const pageWords = (number) => json(`/quran-pages-v1/${number}.json`).words.filter((word) => word.charType === 'word');
const equalDeps = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]));

function memoryStorage() {
  const data = new Map();
  return { get length() { return data.size; }, key: (index) => [...data.keys()][index] ?? null,
    getItem: (name) => data.get(name) ?? null, setItem: (name, value) => data.set(name, String(value)), removeItem: (name) => data.delete(name) };
}

function readerHost({ layout = 'Book', storage = memoryStorage(), resumeSessionId, preferences = {}, initialChapterId, initialVerseId, initialVoiceStatus = 'ready', voiceStart = null } = {}) {
  const slots = []; let cursor = 0; let effects = []; let dirty = true; let tree; let receive;
  let voiceStatus = initialVoiceStatus; let inputKind = null; let elapsed = 0; let stopFinal = null; let voiceOperation = 0;
  let props = { preferences: { ...defaultPreferences, readingLayout: layout, hiddenVerses: true, resumableSessions: true, ...preferences },
    onBack() {}, onSettings() {}, updatePreferences(patch) { props = { ...props, preferences: { ...props.preferences, ...patch } }; dirty = true; },
    resumeSessionId, initialChapterId, initialVerseId, isActive: true };
  const warnings = []; const turns = []; const voiceActions = []; const windowEvents = new Map(); const documentEvents = new Map();
  const timers = new Map(); let timerId = 0;
  const store = new sessions.RecitationSessionStore(storage, 'reader-integration'); store.initialize();
  store.subscribe(() => { dirty = true; });
  const effect = (callback, deps) => {
    const index = cursor++; const old = slots[index];
    if (!old || !equalDeps(old.deps, deps)) {
      slots[index] = { deps, cleanup: old?.cleanup };
      effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = callback(); });
    }
  };
  const react = {
    useState(initial) {
      const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (update) => { const next = typeof update === 'function' ? update(slots[index].value) : update; if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useMemo(callback, deps) { const index = cursor++; if (!slots[index] || !equalDeps(slots[index].deps, deps)) slots[index] = { deps, value: callback() }; return slots[index].value; },
    useEffect: effect, useLayoutEffect: effect,
    useEffectEvent(callback) {
      const index = cursor++; if (!slots[index]) slots[index] = { callback, event: (...args) => slots[index].callback(...args) };
      slots[index].callback = callback; return slots[index].event;
    },
  };
  const jsx = (type, nodeProps, nodeKey) => ({ type, props: nodeProps ?? {}, key: nodeKey });
  const warning = { prepare() { warnings.push(['prepare']); }, stop() { warnings.push(['stop']); }, clear() { warnings.push(['clear']); }, notify(word) { warnings.push(['notify', word]); } };
  const voiceApi = () => ({ status: voiceStatus, inputKind, elapsed, micLevel: 0, progress: 1, error: null, cacheWarning: null, transcript: '',
    async start() { voiceActions.push(['start']); const operation = ++voiceOperation; if (voiceStart) { voiceStatus = 'starting'; dirty = true; const started = await voiceStart; if (operation !== voiceOperation) return false; if (!started) { voiceStatus = 'ready'; dirty = true; return false; } } voiceStatus = 'listening'; inputKind = 'microphone'; dirty = true; return true; },
    async startSample() { voiceStatus = 'listening'; inputKind = 'sample'; dirty = true; return true; },
    async stop(immediate) { voiceActions.push(['stop', immediate]); voiceOperation++; if (stopFinal) { const final = stopFinal; stopFinal = null; receive(final); } voiceStatus = 'ready'; inputKind = null; dirty = true; },
    cancel() { voiceStatus = 'ready'; inputKind = null; dirty = true; }, load() {}, removePack() {},
  });
  const warningSheet = 'VoicePackSheet';
  const practiceSheet = 'ReaderPracticeSheet';
  const dependencies = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'react-dom': { flushSync: (callback) => callback() },
    'lucide-react': new Proxy({}, { get: (_target, name) => `Icon:${String(name)}` }), './data': { chapters }, './ui': { Toast: 'Toast', Sheet: 'Sheet' },
    './recitation-alignment': alignment, './recitation-sessions': sessions, 'quran-meta/hafs': quranMeta,
    './practice-tools': practiceTools, './reader-practice': { ReaderPracticeSheet: practiceSheet },
    './quran-search-panel': { QuranSearchPanel: 'QuranSearchPanel', SimilarPhrasesPanel: 'SimilarPhrasesPanel' },
    './use-recitation-sessions': { useRecitationSessions: () => ({ ...store.getSnapshot(), saveSession: store.saveSession, removeSession: store.removeSession }) },
    './use-offline-recitation': { useOfflineRecitation: (callback) => { receive = callback; return voiceApi(); } },
    './use-recitation-warning': { useRecitationWarning: () => warning }, './voice-pack-sheet': { VoicePackSheet: warningSheet },
    './reader-page-swipe': { useReaderPageSwipe: (options) => ({ viewportRef: { current: null }, surfaceRef: { current: null }, previousRef: { current: null }, nextRef: { current: null },
      async turnPage(next) { turns.push(next); return options.onPageChange(next); }, cancel() {}, handlers: {} }) },
  };
  const load = (code) => {
    const exports = {};
    vm.runInNewContext(code, { exports, require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; },
      console, structuredClone, crypto: webcrypto, performance: { now: () => elapsed * 1000 }, queueMicrotask,
      FontFace: class { constructor() {} async load() { return this; } },
      fetch: async (path) => ({ ok: true, json: async () => json(path) }),
      document: { hidden: false, fonts: { add() {} }, addEventListener: (name, callback) => documentEvents.set(name, callback), removeEventListener: (name) => documentEvents.delete(name) },
      window: { localStorage: storage, addEventListener: (name, callback) => windowEvents.set(name, callback), removeEventListener: (name) => windowEvents.delete(name),
        setTimeout(callback, delay) { const id = ++timerId; timers.set(id, callback); if (delay === 0) queueMicrotask(() => { if (timers.delete(id)) callback(); }); return id; },
        clearTimeout: (id) => timers.delete(id), setInterval(callback) { const id = ++timerId; timers.set(id, callback); return id; }, clearInterval: (id) => timers.delete(id) },
    });
    return exports;
  };
  dependencies['./reader-session'] = load(journalSource);
  const { ReaderPage } = load(readerSource);
  function render() { cursor = 0; effects = []; dirty = false; tree = ReaderPage(props); for (const run of effects) run(); }
  async function settle() { for (let round = 0; round < 40; round++) { await Promise.resolve(); if (dirty) render(); } }
  function nodes(predicate, root = tree) {
    if (!root || typeof root !== 'object') return [];
    if (Array.isArray(root)) return root.flatMap((child) => nodes(predicate, child));
    return [...(predicate(root) ? [root] : []), ...nodes(predicate, root.props?.children ?? null)];
  }
  const text = (root) => root == null || typeof root === 'boolean' ? '' : typeof root !== 'object' ? String(root)
    : Array.isArray(root) ? root.map(text).join('') : text(root.props?.children);
  const find = (predicate) => { const found = nodes(predicate); assert.equal(found.length, 1, 'Expected exactly one rendered control'); return found[0]; };
  return {
    storage, store, warnings, turns, voiceActions, nodes, text, settle, tree: () => tree,
    async ready() { render(); await settle(); },
    async click(label) { const control = find((node) => node.type === 'button' && node.props['aria-label'] === label); assert.ok(!control.props.disabled, `${label} must be enabled`); control.props.onClick(); await settle(); },
    async clickText(label) { const control = find((node) => node.type === 'button' && text(node) === label); assert.ok(!control.props.disabled, `${label} must be enabled`); control.props.onClick(); await settle(); },
    searchQuery() { return find((node) => node.type === 'input' && node.props['aria-label'] === 'Search by chapter, verse, Arabic words, or English meaning').props.value; },
    async typeSearch(value) { find((node) => node.type === 'input' && node.props['aria-label'] === 'Search by chapter, verse, Arabic words, or English meaning').props.onChange({ target: { value } }); await settle(); },
    async selectSearchVerse(chapter, verse) { find((node) => node.type === 'QuranSearchPanel').props.onSelect(chapter, verse); await settle(); },
    async voiceReady() { voiceStatus = 'ready'; dirty = true; await settle(); },
    async practice(range, testing = false) { await this.click('Listen and practise'); await find((node) => node.type === practiceSheet).props[testing ? 'onTest' : 'onPractice'](range); await settle(); },
    async preferences(patch) { props.updatePreferences(patch); await settle(); },
    async sample() { await this.click('Manage offline voice recognition'); find((node) => node.type === warningSheet).props.onSample(); await settle(); },
    async emit(value, final = true, id = `phrase-${++elapsed}`) { receive({ utteranceId: id, text: value, isFinal: final }); await settle(); },
    stopWithFinal(value) { stopFinal = { utteranceId: 'stop-final', text: value, isFinal: true }; },
    async active(value) { props = { ...props, isActive: value }; dirty = true; await settle(); },
    current() { return store.getSnapshot().sessions[0] ?? null; },
    voiceStatus() { return voiceStatus; },
    currentWords() { return nodes((node) => node.props['data-reader-page'] && !node.props['data-neighbor']).flatMap((surface) => nodes((node) => node.props['data-word-key'], surface)); },
    hold() { return nodes((node) => node.props.className === 'reader-word-hold'); },
    count() { return text(find((node) => node.props.className === 'voice-word-count')); },
    notifications() { return warnings.filter(([kind]) => kind === 'notify').map(([, word]) => word); },
  };
}

test('AUDIT: showing text during a resumed memory session still credits memorization', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الله الرحمن الرحيم'); await host.click('Stop recitation');
  await host.preferences({ hiddenVerses: false }); await host.click('Start recitation');
  await host.emit('الحمد لله رب العالمين'); await host.click('Stop recitation');
  const current = host.current();
  const progress = sessions.getProgressStats([current], [], new Date());
  assert.equal(current.memorization, true);
  assert.ok(progress.memorizedVerseKeys.includes('1:2'));
  console.log('AUDIT_EVIDENCE', JSON.stringify({ memorization: current.memorization, visibleVerseStillCounted: progress.memorizedVerseKeys.includes('1:2'), words: current.confirmedWordKeys }));
});

test('AUDIT: showing words during an active session retains the memory label', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation');
  await host.click('Toggle hidden verses'); await host.emit('بسم الله الرحمن الرحيم');
  const current = host.current();
  assert.equal(current.memorization, true);
  assert.ok(sessions.getProgressStats([current], [], new Date()).memorizedVerseKeys.includes('1:1'));
  console.log('AUDIT_EVIDENCE', JSON.stringify({ duringLiveToggleStillMemorization: current.memorization }));
});

test('AUDIT: empty recognition revisions leave old voice search text visible', async () => {
  const host=readerHost(); await host.ready(); await host.click('Search Quran'); await host.click('Voice search');
  await host.emit('نهاية الدرس', false, 'noise');
  await host.emit('', false, 'noise'); await host.emit('', true, 'noise');
  assert.equal(host.searchQuery(), 'نهاية الدرس');
  console.log('AUDIT_EVIDENCE', JSON.stringify({ staleVoiceQuery: host.searchQuery(), afterEmptyFinal: true }));
});

test('AUDIT: short wrong phrase stalls without repeat prompt or pause', async () => {
  const host=readerHost({ initialChapterId:112, initialVerseId:2, preferences:{pauseOnMistake:true} }); await host.ready(); await host.click('Start recitation');
  await host.emit('الله أكبر');
  assert.equal(host.current().confirmedWordKeys.length,1);
  assert.equal(host.current().resumeWordKey,'112:2:2');
  assert.equal(host.hold().length,0);
  assert.equal(host.voiceStatus(),'listening');
  assert.deepEqual(host.notifications(),[]);
  console.log('AUDIT_EVIDENCE',JSON.stringify({ afterWrongShortPhrase:host.current().resumeWordKey, prompts:host.hold().length, microphone:host.voiceStatus(), review:host.current().reviewWords }));
});

