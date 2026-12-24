// Exercises the real ReaderPage JSX, aligner, journal and durable storage path.
// Voice input and the browser shell are deterministic doubles; these checks do
// not measure ASR accuracy, audio playback or physical-device rendering.
import { movesByItself } from '../app/jump-rule.ts';
import { wordKeyAt } from '../app/verse-keys.ts';
import { changeReview } from '../../../packages/recitation-core/src/review.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import * as alignment from '../../../packages/recitation-core/src/recitation-alignment.ts';
import * as sessions from '../app/recitation-sessions.ts';
import * as wordIndex from '../../../packages/recitation-core/src/quran-word-index.js';
import * as practiceTools from '../app/practice-tools.ts';
import { defaultPreferences } from '../app/app-model.ts';
import { wordRuns } from '../app/use-vowel-check.ts';
import * as quranMeta from 'quran-meta/hafs';

const require = createRequire(import.meta.url);
const chapters = require('quran-json/dist/chapters/en/index.json');
const source = (name) => ts.transpileModule(readFileSync(new URL(`${name}`, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const readerSource = source('../app/reader.tsx');
const coreSource = (name) => source(`../../../packages/recitation-core/src/${name}`);
const journalSource = coreSource('reader-session.ts');
const json = (path) => JSON.parse(readFileSync(new URL(`../public${path}`, import.meta.url), 'utf8'));
const key = (word) => `${word.chapterId}:${word.verseId}:${word.position}`;
const pageWords = (number) => json(`/quran-pages-v1/${number}.json`).words.filter((word) => word.charType === 'word');
const equalDeps = (a, b) => a && b && a.length === b.length && a.every((item, index) => Object.is(item, b[index]));

function memoryStorage() {
  const data = new Map();
  return { get length() { return data.size; }, key: (index) => [...data.keys()][index] ?? null,
    getItem: (name) => data.get(name) ?? null, setItem: (name, value) => data.set(name, String(value)), removeItem: (name) => data.delete(name) };
}

function readerHost({ layout = 'Book', storage = memoryStorage(), resumeSessionId, reviewWordKey, preferences = {}, initialChapterId, initialVerseId, initialVoiceStatus = 'ready', voiceStart = null, referenceLoad = null, pageFetch = null, realWarning = false } = {}) {
  const slots = []; let cursor = 0; let effects = []; let dirty = true; let tree; let receive, jumpHandler, vowelReports; const vowelChecks = [];
  let voiceStatus = initialVoiceStatus; let inputKind = null; let elapsed = 0; let stopFinal = null; let voiceOperation = 0;
  const downloadNowCalls = []; const biasCalls = [];
  // Existing word-following cases exercise the explicit selected-place setting
  // and the hold-at-a-mistake mode; tests opt into the production defaults
  // (find-start, keep-following) separately.
  let props = { preferences: { ...defaultPreferences, autoFindStart: false, followPastMistakes: false, askRecitationMode: false, readingLayout: layout, hiddenVerses: true, resumableSessions: true, ...preferences },
    onBack() {}, onSettings() {}, updatePreferences(patch) { props = { ...props, preferences: { ...props.preferences, ...patch } }; dirty = true; },
    resumeSessionId, reviewWordKey, initialChapterId, initialVerseId, isActive: true };
  const warnings = []; const turns = []; const voiceActions = []; const windowEvents = new Map(); const documentEvents = new Map();
  const timers = new Map(); const intervals = new Set(); let timerId = 0;
  const store = new sessions.RecitationSessionStore(storage, 'reader-integration'); store.initialize();
  store.subscribe(() => { dirty = true; });
  const effect = (callback, deps) => {
    const index = cursor++; const old = slots[index];
    if (!old || !equalDeps(old.deps, deps)) {
      slots[index] = { deps, cleanup: old?.cleanup };
      effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = callback(); });
    }
  };
  const wordAudioCalls = []; const wordAudioLiveStates = []; let wordAudioGate = null;
  const wordAudioStub = { hasSegments: true,
    play(options) { wordAudioCalls.push(options); wordAudioLiveStates.push(voiceStatus); return wordAudioGate ? wordAudioGate.promise : Promise.resolve(true); },
    stop() {} };
  const react = {
    Fragment: 'Fragment',
    useState(initial) {
      const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (update) => { const next = typeof update === 'function' ? update(slots[index].value) : update; if (!Object.is(next, slots[index].value)) { slots[index].value = next; dirty = true; } }];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useMemo(callback, deps) { const index = cursor++; if (!slots[index] || !equalDeps(slots[index].deps, deps)) slots[index] = { deps, value: callback() }; return slots[index].value; },
    useCallback(callback, deps) { return react.useMemo(() => callback, deps); },
    useEffect: effect, useLayoutEffect: effect,
    useEffectEvent(callback) {
      const index = cursor++; if (!slots[index]) slots[index] = { callback, event: (...args) => slots[index].callback(...args) };
      slots[index].callback = callback; return slots[index].event;
    },
  };
  const jsx = (type, nodeProps, nodeKey) => ({ type, props: nodeProps ?? {}, key: nodeKey });
  let warningPlayer = null;
  const tones = [];
  const warning = { prepare() { warnings.push(['prepare']); warningPlayer?.prepare(); }, stop() { warnings.push(['stop']); warningPlayer?.stop(); }, clear() { warnings.push(['clear']); warningPlayer?.clear(); }, notify(word) { warnings.push(['notify', word]); warningPlayer?.notify(word); }, finishCue() { warnings.push(['finishCue']); warningPlayer?.finishCue(); } };
  const voiceApi = () => ({ status: voiceStatus, inputKind, elapsed, micLevel: 0, progress: 1, error: null, cacheWarning: null, transcript: '',
    load() { voiceActions.push(['load']); },
    async start() { voiceActions.push(['start']); const operation = ++voiceOperation; if (voiceStart) { voiceStatus = 'starting'; dirty = true; const started = await voiceStart; if (operation !== voiceOperation) return false; if (!started) { voiceStatus = 'ready'; dirty = true; return false; } } voiceStatus = 'listening'; inputKind = 'microphone'; dirty = true; return true; },
    async startSample() { voiceStatus = 'listening'; inputKind = 'sample'; dirty = true; return true; },
    reseat() { voiceActions.push(['reseat']); return voiceStatus === 'listening'; },
    async stop(immediate) { voiceActions.push(['stop', immediate]); voiceOperation++; if (stopFinal) { const final = stopFinal; stopFinal = null; receive(final); } voiceStatus = 'ready'; inputKind = null; dirty = true; },
    cancel() { voiceStatus = 'ready'; inputKind = null; dirty = true; }, removePack() {},
    queuedSamples: () => 320,
    sendBias(words) { biasCalls.push([...words]); }, sendExpect() {},
    diagnostics: { available: false, seconds: 0, events: 0, note() {}, download() {}, downloadNow() { downloadNowCalls.push(1); } },
    recording: { noteFlag() {}, takeWav: () => null },
  });
  const warningSheet = 'VoicePackSheet';
  const practiceSheet = 'ReaderPracticeSheet';
  const dependencies = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' }, 'react-dom': { flushSync: (callback) => callback() },
    'lucide-react': new Proxy({}, { get: (_target, name) => `Icon:${String(name)}` }), './data': { chapters }, './ui': { Toast: 'Toast', Sheet: 'Sheet' },
    './recitation-alignment': alignment, './recitation-alignment.js': alignment, './recitation-alignment.ts': alignment, './recitation-sessions': sessions, 'quran-meta/hafs': quranMeta,
    './quran-word-index.js': wordIndex, './practice-tools': practiceTools, './reader-practice': { ReaderPracticeSheet: practiceSheet },
    './reader-tajweed': { TajweedQuizSheet: 'TajweedQuizSheet' },
    './reader-tajweed-drill': { TajweedDrillSheet: 'TajweedDrillSheet' },
    './recitation-mode-sheet': { RecitationModeSheet: 'RecitationModeSheet' },
    './tajweed-quiz': { tajweedRulesIn: () => [] },
    './quran-search-panel': { QuranSearchPanel: 'QuranSearchPanel', SimilarPhrasesPanel: 'SimilarPhrasesPanel' },
    './use-recitation-sessions': { useRecitationSessions: () => ({ ...store.getSnapshot(), saveSession: store.saveSession, removeSession: store.removeSession, getSession: store.getSession }) },
    './use-offline-recitation': { useOfflineRecitation: (callback, _active, options) => { receive = callback; jumpHandler = options && options.onJump; return voiceApi(); } },
    './use-recitation-warning': { useRecitationWarning: () => warning }, './voice-pack-sheet': { VoicePackSheet: warningSheet },
    './follow-forms': { followForms: (text) => [text] },
    './jump-rule': { movesByItself }, './review-management': { changeReview },
    './use-vowel-check': { wordRuns, useVowelCheck: (enabled, onReports) => { vowelReports = onReports; return { ready: enabled, accept() {}, check: (...args) => vowelChecks.push(args) }; } },
    './verse-keys': { wordKeyAt },
    './letter-reveal': { WordGlide: class { reset() {} shown() { return null; } forget() {} aim() {} step() { return { changes: [], moving: false }; } }, LetterReveal: class { reset() {} accept() {} holds() { return false; } advance() { return { changes: [], released: [], active: false }; } }, letterEdge: () => 1 },
    './quran-knowledge-sheets': { SurahInfoSheet: 'SurahInfoSheet', TopicsSheet: 'TopicsSheet', VerseKnowledge: 'VerseKnowledge' },
    './use-mushaf-fit': { useMushafLineFit: () => {} },
    './reader-page-swipe': { useReaderPageSwipe: (options) => ({ viewportRef: { current: null }, surfaceRef: { current: null }, previousRef: { current: null }, nextRef: { current: null },
      async turnPage(next) { turns.push(next); return options.onPageChange(next); }, cancel() {}, handlers: {} }) },
  };
  const load = (code) => {
    const exports = {};
    vm.runInNewContext(code, { exports, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; },
      console, structuredClone, setTimeout, clearTimeout, AbortController, crypto: webcrypto, performance: { now: () => elapsed * 1000 }, queueMicrotask,
      FontFace: class { constructor() {} async load() { return this; } },
      fetch: async (path) => { if (path === '/quran-reference-v1.json' && referenceLoad) await referenceLoad; if (pageFetch && /^\/quran-pages-v1\/\d+\.json$/.test(path)) await pageFetch(path); return { ok:true, json:async () => json(path) }; },
      document: { hidden: false, fonts: { add() {} }, addEventListener: (name, callback) => documentEvents.set(name, callback), removeEventListener: (name) => documentEvents.delete(name) },
      window: { localStorage: storage, prompt: () => 'tester note', addEventListener: (name, callback) => windowEvents.set(name, callback), removeEventListener: (name) => windowEvents.delete(name),
        setTimeout(callback, delay) { const id = ++timerId; timers.set(id, callback); if (delay === 0) queueMicrotask(() => { if (timers.delete(id)) callback(); }); return id; },
        clearTimeout: (id) => timers.delete(id), setInterval(callback) { const id = ++timerId; timers.set(id, callback); intervals.add(id); return id; }, clearInterval: (id) => { timers.delete(id); intervals.delete(id); } },
    });
    return exports;
  };
  dependencies['./recitation-sessions.ts'] = load(coreSource('recitation-sessions.ts'));
  dependencies['./reader-session'] = load(journalSource);
  dependencies['./recitation-reference'] = load(coreSource('recitation-reference.ts'));
  dependencies['./recitation-locator'] = load(coreSource('recitation-locator.ts'));
  dependencies['@hifz/recitation-core'] = { ...alignment, ...wordIndex,
    ...dependencies['./recitation-reference'], ...dependencies['./recitation-locator'], ...load(coreSource('tashkeel.ts')) };
  dependencies['./session-recordings'] = { saveRecording: async () => true, listSessionRecordings: async () => [], deleteSessionRecordings: async () => {} };
  dependencies['./goto-query'] = load(source('../app/goto-query.ts'));
  dependencies['./mushaf-scripts'] = load(source('../app/mushaf-scripts.ts'));
  dependencies['./mistake-heat'] = load(source('../app/mistake-heat.ts'));
  dependencies['./tajweed'] = { TAJWEED_COLORS: {}, TAJWEED_LEGEND: [], parseTajweed: (marked) => [{ rule: null, text: marked }], loadTajweedWords: async () => ({}) };
  dependencies['./glass-bubble'] = { GlassBubble: 'GlassBubble' };
  dependencies['./verse-wave'] = { VerseWave: 'VerseWave' };
  dependencies['./verse-sheet'] = { VerseSheet: 'VerseSheet', VerseQuickCard: 'VerseQuickCard' };
  dependencies['./quran-resources'] = { fetchTranslationCatalog: async () => ({ version: 1, translations: [] }), fetchTafsirCatalog: async () => ({ version: 1, tafsirs: [] }), fetchTranslation: async () => null, fetchTafsirChapter: async () => null, fetchRevelationOrder: async () => ({}), translationLabel: (_catalog, id) => (id === 'quran-en' ? 'Saheeh International' : id) };
  dependencies['./use-word-audio'] = { SEGMENT_RECITERS: {}, useWordAudio: () => wordAudioStub };
  if (realWarning) {
    const context = { state:'running', currentTime:0, destination:{}, close(){ this.state='closed'; return Promise.resolve(); },
      createOscillator(){ const tone = {frequency:{setValueAtTime(){}},connect(){},disconnect(){},start(){},stop(){},onended:null}; tones.push(tone); return tone; },
      createGain(){ return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){},cancelScheduledValues(){}},connect(){},disconnect(){}}; } };
    const { RecitationWarningPlayer } = load(source('../app/use-recitation-warning.ts'));
    warningPlayer = new RecitationWarningPlayer(() => context, () => 'Bounce');
  }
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
    storage, store, warnings, tones, turns, voiceActions, nodes, text, settle, tree: () => tree,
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
    async jump(payload) { jumpHandler(payload); await settle(); },
    stopWithFinal(value) { stopFinal = { utteranceId: 'stop-final', text: value, isFinal: true }; },
    async active(value) { props = { ...props, isActive: value }; dirty = true; await settle(); },
    async tickIntervals() { for (const id of [...intervals]) timers.get(id)?.(); await settle(); },
    async unmount() { for (const slot of slots) slot?.cleanup?.(); await settle(); },
    vowelChecks, async vowelReports(id, reports) { vowelReports(id, reports); await settle(); },
    current() { return store.getSnapshot().sessions[0] ?? null; },
    voiceStatus() { return voiceStatus; },
    wordAudioCalls, wordAudioLiveStates,
    holdWordAudio() { let release; wordAudioGate = { promise: new Promise((resolve) => { release = resolve; }), release }; },
    releaseWordAudio() { wordAudioGate?.release(true); wordAudioGate = null; },
    currentWords() { return nodes((node) => node.props['data-reader-page'] && !node.props['data-neighbor']).flatMap((surface) => nodes((node) => node.props['data-word-key'], surface)); },
    hold() { return nodes((node) => node.props.className === 'reader-word-hold'); },
    holdBar() { return nodes((node) => node.props.className === 'reader-hold-bar'); },
    async skipWord() { const bar = find((node) => node.props.className === 'reader-hold-bar'); nodes((node) => node.type === 'button', bar)[0].props.onClick(); await settle(); },
    devReport() { return nodes((node) => node.props.className === 'reader-dev-report'); },
    downloadNowCalls, biasCalls,
    count() { return text(find((node) => node.props.className === 'voice-word-count')); },
    notifications() { return warnings.filter(([kind]) => kind === 'notify').map(([, word]) => word); },
  };
}

for (const layout of ['Book', 'Quran Text']) test(`${layout}: the missed word is revealed, forward words remain hidden, and saved/count progress waits for final correction`, async () => {
  const host = readerHost({ layout }); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الرحمن الرحيم', false, 'missed');
  assert.equal(host.count(), '0 words');
  assert.deepEqual(host.notifications(), [], 'A partial cannot sound a warning');
  await host.emit('بسم الرحمن الرحيم', true, 'missed');
  assert.equal(host.count(), '1 word');
  assert.equal(host.current().resumeWordKey, '1:1:2');
  assert.equal(host.hold().length, 0, 'no correction card is rendered');
  assert.deepEqual(host.notifications(), ['1:1:2']);
  const missed = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2');
  assert.equal(missed.props['data-recitation-waiting'], true);
  assert.doesNotMatch(missed.props.className, /hidden-(?:flow-)?word/);
  const later = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:3');
  assert.match(later.props.className, /hidden-(?:flow-)?word/);
  await host.emit('الرحمن الرحيم');
  assert.equal(host.count(), '1 word');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1']);
  await host.emit('الله الرحمن الرحيم', false, 'repair');
  assert.equal(host.count(), '1 word', 'A partial repair cannot become saved progress');
  assert.equal(host.current().reviewWords[0].resolvedAt, undefined);
  await host.emit('الله الرحمن الرحيم', true, 'repair');
  assert.equal(host.count(), '4 words');
  assert.equal(host.hold().length, 0);
  assert.equal(host.current().resumeWordKey, '1:2:1');
  assert.ok(host.current().reviewWords[0].resolvedAt);
  assert.equal(host.notifications().length, 2, 'The settled repair must not notify a new warning');
});

test('a paused held word survives storage reload and starts the resumed aligner at exactly that word', async () => {
  const first = readerHost(); await first.ready(); await first.click('Start recitation'); await first.emit('بسم الرحمن الرحيم');
  await first.click('Stop recitation');
  assert.equal(first.current().status, 'paused');
  const id = first.current().id;
  const resumed = readerHost({ storage: first.storage, resumeSessionId: id }); await resumed.ready(); await resumed.click('Start recitation');
  assert.equal(resumed.current().id, id);
  await resumed.emit('الرحمن الرحيم');
  assert.equal(resumed.current().resumeWordKey, '1:1:2');
  assert.deepEqual(resumed.current().confirmedWordKeys, ['1:1:1']);
  await resumed.emit('الله الرحمن الرحيم');
  assert.equal(resumed.current().resumeWordKey, '1:2:1');
  assert.equal(resumed.current().segments.length, 2);
  assert.deepEqual(resumed.current().segments[1].confirmedWordKeys, ['1:1:2', '1:1:3', '1:1:4']);
});

test('sample mistakes and final transcripts drained after Stop are saved without warning sounds', async () => {
  const sample = readerHost(); await sample.ready(); await sample.sample(); await sample.emit('بسم الرحمن الرحيم');
  assert.equal(sample.current().kind, 'sample');
  assert.equal(sample.current().resumeWordKey, '1:1:2');
  assert.equal(sample.hold().length, 0);
  assert.deepEqual(sample.notifications(), []);
  const stopped = readerHost(); await stopped.ready(); await stopped.click('Start recitation');
  stopped.stopWithFinal('بسم الرحمن الرحيم'); await stopped.click('Stop recitation');
  assert.equal(stopped.current().resumeWordKey, '1:1:2');
  assert.equal(stopped.current().status, 'paused');
  assert.deepEqual(stopped.notifications(), []);
});

test('a gap on the current page prevents confirmed words or automatic page turns beyond it', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation');
  const first = pageWords(1); const second = pageWords(2); const gap = first.length - 2;
  const continued = [...first.slice(0, gap), first[gap + 1], ...second.slice(0, 4)].map((word) => word.text).join(' ');
  await host.emit(continued);
  assert.equal(host.current().resumeWordKey, key(first[gap]));
  assert.deepEqual(host.current().confirmedWordKeys, first.slice(0, gap).map(key));
  assert.deepEqual(host.turns, []);
  assert.equal(host.hold().length, 0);
  assert.equal(host.currentWords().find((node) => node.props['data-word-key'] === key(first[gap])).props['data-recitation-waiting'], true);
});

test('final audio drained when leaving the active reader stays silent', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation');
  host.stopWithFinal('بسم الرحمن الرحيم'); await host.active(false);
  assert.equal(host.current().resumeWordKey, '1:1:2');
  assert.equal(host.current().status, 'interrupted');
  assert.deepEqual(host.notifications(), []);
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: hints follow the read prefix and reveal only the requested words without reading credit`, async () => {
  const host = readerHost({ layout }); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الله');
  await host.click('Reveal next word');
  const hinted = host.currentWords().filter((node) => node.props['data-recitation-evidence'] === 'hint');
  assert.deepEqual(hinted.map((node) => node.props['data-word-key']), ['1:1:3']);
  assert.doesNotMatch(hinted[0].props.className, /hidden-(?:flow-)?word/);
  assert.match(host.currentWords().find((node) => node.props['data-word-key'] === '1:1:4').props.className, /hidden-(?:flow-)?word/);
  assert.equal(host.count(), '2 words');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:2']);
  await host.click('Reveal next verse');
  assert.deepEqual(host.currentWords().filter((node) => node.props['data-recitation-evidence'] === 'hint').map((node) => node.props['data-word-key']), ['1:1:3', '1:1:4']);
  assert.equal(host.count(), '2 words');
  assert.equal(host.current().resumeWordKey, '1:1:3');
});

test('a hint at a selected later verse starts there and never reveals earlier verses or counts a word', async () => {
  const host = readerHost({ initialChapterId: 1, initialVerseId: 5 }); await host.ready();
  await host.click('Reveal next word');
  assert.deepEqual(host.currentWords().filter((node) => node.props['data-recitation-evidence'] === 'hint').map((node) => node.props['data-word-key']), ['1:5:1']);
  assert.match(host.currentWords().find((node) => node.props['data-word-key'] === '1:1:1').props.className, /hidden-word/);
  assert.equal(host.count(), '0 words');
  assert.equal(host.current(), null);
});

test('the selected practice range completes only on final evidence, stops the microphone, and gives no credit outside it', async () => {
  const host = readerHost(); await host.ready();
  await host.practice({ chapterId: 1, firstVerse: 1, lastVerse: 1 });
  await host.click('Start recitation');
  await host.emit('بسم الله الرحمن الرحيم', false, 'range');
  assert.equal(host.voiceStatus(), 'listening');
  assert.equal(host.current().status, 'active');
  assert.equal(host.count(), '0 words');
  await host.emit('بسم الله الرحمن الرحيم الحمد لله رب العالمين', true, 'range');
  assert.equal(host.voiceStatus(), 'ready');
  assert.equal(host.current().status, 'completed');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
  assert.equal(host.count(), '4 words');
  assert.equal(host.nodes((node) => node.type === 'button' && node.props['aria-label'] === 'Start recitation').length, 1);
  assert.match(host.text(host.tree()), /You finished this part!/);
});

test('a missing word inside practice cannot finish the range, even if the final range word is heard', async () => {
  const host = readerHost(); await host.ready();
  await host.practice({ chapterId: 1, firstVerse: 1, lastVerse: 1 });
  await host.click('Start recitation'); await host.emit('بسم الرحمن الرحيم');
  assert.equal(host.current().status, 'active');
  assert.equal(host.voiceStatus(), 'listening');
  assert.equal(host.current().resumeWordKey, '1:1:2');
  assert.doesNotMatch(host.text(host.tree()), /You finished this part!/);
  await host.emit('الله الرحمن الرحيم');
  assert.equal(host.current().status, 'completed');
  assert.equal(host.voiceStatus(), 'ready');
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: pause on a different word preserves the hold and a final retry highlights the corrected word`, async () => {
  const host = readerHost({ layout, preferences: { pauseOnMistake: true, correctedHighlight: true } });
  await host.ready(); await host.click('Start recitation');
  await host.emit('بسم خطأ الرحمن الرحيم', false, 'wrong');
  assert.equal(host.voiceStatus(), 'listening', 'a revisable partial cannot stop the microphone');
  await host.emit('بسم خطأ الرحمن الرحيم', true, 'wrong');
  assert.equal(host.voiceStatus(), 'ready');
  assert.equal(host.current().status, 'paused');
  assert.equal(host.current().resumeWordKey, '1:1:2');
  assert.equal(host.current().reviewWords[0].issueKind, 'different');
  assert.equal(host.hold().length, 0);
  const held = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2');
  assert.equal(held.props['data-recitation-waiting'], true);
  assert.doesNotMatch(held.props.className, /hidden-(?:flow-)?word/);
  const sessionId = host.current().id;
  await host.click('Start recitation');
  assert.equal(host.current().id, sessionId);
  assert.equal(host.current().resumeWordKey, '1:1:2');
  await host.emit('الله', false, 'correct');
  assert.doesNotMatch(host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2').props.className, /corrected-word/);
  await host.emit('الله', true, 'correct');
  assert.match(host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2').props.className, /corrected-word/);
  assert.equal(host.hold().length, 0);
  assert.equal(host.count(), '2 words');
  assert.equal(host.current().resumeWordKey, '1:1:3');
});

test('an extra word triggers its own held-word message and the optional microphone pause', async () => {
  const host = readerHost({ preferences: { pauseOnMistake: false } }); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم خطأ الله الرحمن الرحيم');
  assert.equal(host.voiceStatus(), 'listening');
  assert.equal(host.current().reviewWords[0].issueKind, 'extra');
  assert.equal(host.hold().length, 0);
  assert.equal(host.current().resumeWordKey, '1:1:2');
  await host.preferences({ pauseOnMistake: true });
  // The spurious token must sit mid-utterance: a leading unknown token whose
  // followers re-anchor exactly is stepped over as recognizer clipping.
  await host.emit('الله خطأ الرحمن الرحيم');
  assert.equal(host.voiceStatus(), 'ready');
  assert.equal(host.current().status, 'paused');
});

test('the closer vowel check gets each phrase and its late answer marks the word, unless another session is open', async () => {
  const host = readerHost({ preferences: { vowelCheck: true } });
  await host.ready(); await host.click('Start recitation'); await host.emit('بسم الله الرحمن الرحيم');
  const [id, runs, queued] = host.vowelChecks.at(-1);
  assert.equal(id, host.current().id); assert.equal(queued, 320);
  assert.deepEqual(Array.from(runs[0], (word) => [word.key, word.ordinal]), [['1:1:1', 0], ['1:1:2', 1], ['1:1:3', 2], ['1:1:4', 3]]);
  const flags = () => JSON.stringify(host.current()).match(/"tashkeel"/g)?.length ?? 0;
  const report = { key: '1:1:3', heard: 'الرَّحْمَنُ', flagged: true, letters: 5, sounds: 5 };
  await host.vowelReports('another-session', [report]); assert.equal(flags(), 0);
  await host.vowelReports(id, [{ ...report, key: '1:1:2', flagged: false }]); assert.equal(flags(), 0);
  await host.vowelReports(id, [report]); assert.ok(flags() > 0);
});
test('with the closer vowel check off, nothing is sent to it', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation'); await host.emit('بسم الله الرحمن الرحيم');
  assert.equal(host.vowelChecks.length, 0);
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: mistake and correction colors respect preferences while the uncertain word still holds progress`, async () => {
  const host = readerHost({ layout, preferences: { detectMistakes: false, correctedHighlight: false, mistakeHistory: false } });
  await host.ready(); await host.click('Start recitation'); await host.emit('بسم خطأ الرحمن الرحيم');
  const held = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2');
  assert.doesNotMatch(held.props.className, /review-word/);
  assert.doesNotMatch(held.props.className, /hidden-(?:flow-)?word/);
  assert.equal(host.count(), '1 word');
  await host.emit('الله');
  assert.doesNotMatch(host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2').props.className, /corrected-word/);
  assert.equal(host.count(), '2 words');
  await host.preferences({ hiddenVerses: false });
  assert.ok(host.currentWords().every((node) => !/hidden-(?:flow-)?word/.test(node.props.className)));
});

test('voice search follows revised speech, stops on its final and never creates recitation credit', async () => {
  const host = readerHost(); await host.ready(); await host.click('Search Quran'); await host.click('Voice search');
  assert.equal(host.voiceStatus(), 'listening');
  assert.match(host.text(host.tree()), /Recite a few words/);
  await host.emit('بسم', false, 'search'); assert.equal(host.searchQuery(), 'بسم');
  await host.emit('بسم الله الرحمن', false, 'search'); assert.equal(host.searchQuery(), 'بسم الله الرحمن');
  await host.emit('بسم الله', true, 'search');
  assert.equal(host.searchQuery(), 'بسم الله');
  assert.equal(host.voiceStatus(), 'ready');
  assert.doesNotMatch(host.text(host.tree()), /Recite a few words/);
  assert.equal(host.current(), null); assert.deepEqual(host.store.getSnapshot().sessions, []); assert.deepEqual(host.notifications(), []);
  await host.click('Back to Quran'); assert.equal(host.count(), '0 words');
});

test('voice search after an earlier recording cannot add heard search words to that saved session', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation'); await host.emit('بسم الله');
  await host.click('Search Quran'); const saved = host.current();
  await host.click('Voice search'); await host.emit('الرحمن الرحيم', true, 'search');
  assert.equal(host.searchQuery(), 'الرحمن الرحيم');
  assert.equal(host.current().id, saved.id);
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.equal(host.current().resumeWordKey, '1:1:3');
  assert.equal(host.store.getSnapshot().sessions.length, 1);
  await host.click('Back to Quran'); assert.equal(host.count(), '2 words');
});

for (const action of ['back', 'typing', 'stop']) test(`${action} stops voice search and leaves no recording or review words`, async () => {
  const host = readerHost(); await host.ready(); await host.click('Search Quran'); await host.click('Voice search');
  await host.emit('بسم الله', false, 'search');
  if (action === 'back') await host.click('Back to Quran');
  else if (action === 'typing') await host.typeSearch('mercy');
  else await host.clickText('Stop voice search');
  assert.equal(host.voiceStatus(), 'ready'); assert.equal(host.current(), null); assert.deepEqual(host.notifications(), []);
  if (action === 'typing') assert.equal(host.searchQuery(), 'mercy');
  if (action === 'back') assert.equal(host.count(), '0 words');
  assert.ok(host.voiceActions.some(([kind, immediate]) => kind === 'stop' && immediate === true));
});

test('an unavailable voice pack opens setup from search and its start button returns to voice search', async () => {
  const unloaded = readerHost({ initialVoiceStatus: 'unloaded' }); await unloaded.ready(); await unloaded.click('Search Quran'); await unloaded.click('Voice search');
  const sheets = unloaded.nodes((node) => node.type === 'VoicePackSheet'); assert.equal(sheets.length, 1);
  assert.equal(sheets[0].props.status, 'unloaded');
  assert.equal(unloaded.voiceActions.filter(([kind]) => kind === 'start').length, 0);
  assert.equal(unloaded.current(), null);
  await unloaded.voiceReady(); unloaded.nodes((node) => node.type === 'VoicePackSheet')[0].props.onStart(); await unloaded.settle();
  assert.equal(unloaded.voiceStatus(), 'listening');
  await unloaded.emit('قل هو الله أحد', true, 'search');
  assert.equal(unloaded.searchQuery(), 'قل هو الله أحد'); assert.equal(unloaded.current(), null);
});

test('asking to recite while the voice engine is still loading starts on its own once ready, without the setup sheet', async () => {
  const host = readerHost({ initialVoiceStatus: 'loading' }); await host.ready();
  await host.click('Start recitation'); await host.settle();
  assert.equal(host.nodes((node) => node.type === 'VoicePackSheet').length, 0, 'no setup sheet');
  assert.equal(host.voiceActions.filter(([kind]) => kind === 'start').length, 0, 'not started before the engine is ready');
  await host.voiceReady(); await host.settle();
  assert.equal(host.voiceActions.filter(([kind]) => kind === 'start').length, 1, 'started by itself');
  assert.equal(host.voiceStatus(), 'listening');
  assert.equal(host.nodes((node) => node.type === 'VoicePackSheet').length, 0);
});

test('speech from a far-off place offers to move there; Stay remembers the answer', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation'); await host.emit('بسم الله الرحمن الرحيم', false, 'one');
  // The follow engine heard recitation that belongs in Ya-Sin (36:5), far from the reader's place.
  // Two words are not enough to move there without asking (jump-rule.ts).
  const far = { here: 4, start: 56684, completed: 56685 };
  await host.jump(far);
  const prompts = () => host.nodes((node) => node.props && typeof node.props.className === 'string' && node.props.className.includes('reader-jump-prompt'));
  assert.equal(prompts().length, 1, 'the question is asked');
  const text = JSON.stringify(prompts()[0]);
  assert.ok(text.includes('Ya-Sin') && text.includes('36') && text.includes('Move here') && text.includes('Stay'), text.slice(0, 300));
  assert.ok(text.includes('somewhere else in the Quran'), 'a far jump is not described in thousands of words');
  await host.clickText('Stay');
  assert.equal(prompts().length, 0, 'Stay closes it');
  await host.jump({ ...far, completed: far.completed + 4 });
  assert.equal(prompts().length, 0, 'the same place is not offered again after Stay');
});

test('beginning a verse of another surah moves there without asking, and Go back returns for good', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation'); await host.emit('بسم الله الرحمن الرحيم', false, 'one');
  const bars = () => host.nodes((node) => node.props && typeof node.props.className === 'string' && node.props.className.includes('reader-jump-prompt')).map((node) => JSON.stringify(node));
  const kinds = (from) => host.voiceActions.slice(from).map(([kind]) => kind);
  const far = { here: 4, start: 56684, completed: 56686 };
  let before = host.voiceActions.length;
  await host.jump(far); await host.settle();
  assert.equal(bars().length, 1); assert.ok(bars()[0].includes('Moved to ') && bars()[0].includes('Ya-Sin') && !bars()[0].includes('Stay'), bars()[0].slice(0, 300));
  assert.ok(kinds(before).includes('reseat') && !kinds(before).includes('stop') && !kinds(before).includes('start'), 'the microphone keeps running: ' + kinds(before));
  before = host.voiceActions.length;
  await host.clickText('Go back'); await host.settle();
  assert.ok(kinds(before).includes('reseat'), 'back at the old place: ' + kinds(before));
  assert.equal(bars().length, 0);
  before = host.voiceActions.length;
  await host.jump(far); await host.settle();
  assert.equal(bars().length, 0, 'it does not move there again'); assert.ok(!kinds(before).includes('reseat'));
});
test('the first word of the new surah is not left as a mistake at the old place (14:23, 2026-12-23), but a real one is', async () => {
  for (const [said, flagged, kept] of [['بسم الله الرحمن الرحيم خطأ لله رب العالمين', '1:2:1', 0], ['بسم خطأ الرحمن الرحيم', '1:1:2', 1]]) {
    const host = readerHost({ preferences: { followPastMistakes: true } }); await host.ready(); await host.click('Start recitation');
    await host.emit(said);
    const id = host.current().id;
    assert.deepEqual(host.current().reviewWords.map((word) => word.key), [flagged], said);
    await host.jump({ here: 4, start: 56684, completed: 56686 }); await host.settle();
    const left = host.store.getSession(id);
    assert.equal(left.reviewWords.filter((word) => !word.dismissedAt).length, kept, `${flagged} after moving`);
  }
});
test('Move here keeps the microphone running and reseats the engine at the new place', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation'); await host.emit('بسم الله الرحمن الرحيم', false, 'one');
  await host.jump({ here: 4, start: 56684, completed: 56685 });
  const before = host.voiceActions.length;
  await host.clickText('Move here'); await host.settle();
  const after = host.voiceActions.slice(before).map(([kind]) => kind);
  assert.ok(after.includes('reseat'), 'the engine is reseated on the live microphone: ' + after);
  assert.ok(!after.includes('stop') && !after.includes('start'), 'the microphone is not stopped and reopened: ' + after);
  assert.equal(host.voiceStatus(), 'listening');
});

test('opening the reader prepares the voice pack once without being asked, and never while it is already ready', async () => {
  const unloaded = readerHost({ initialVoiceStatus: 'unloaded' }); await unloaded.ready(); await unloaded.settle();
  assert.equal(unloaded.voiceActions.filter(([kind]) => kind === 'load').length, 1);
  await unloaded.click('Search Quran'); await unloaded.settle();
  assert.equal(unloaded.voiceActions.filter(([kind]) => kind === 'load').length, 1, 'a later render does not load again');
  const ready = readerHost(); await ready.ready(); await ready.settle();
  assert.equal(ready.voiceActions.filter(([kind]) => kind === 'load').length, 0);
});

test('leaving search while microphone permission is pending does not reopen setup or start recitation', async () => {
  let finish; const pending = new Promise((resolve) => { finish = resolve; });
  const host = readerHost({ voiceStart: pending }); await host.ready(); await host.click('Search Quran'); await host.click('Voice search');
  assert.equal(host.voiceStatus(), 'starting');
  await host.click('Back to Quran'); finish(true); await host.settle();
  assert.equal(host.voiceStatus(), 'ready'); assert.equal(host.current(), null); assert.equal(host.count(), '0 words');
  assert.equal(host.nodes((node) => node.type === 'VoicePackSheet').length, 0);
});

test('practice hints survive an automatic page turn, accumulate across pages and reset for a new range', async () => {
  const host = readerHost(); await host.ready(); await host.practice({ chapterId: 2, firstVerse: 1, lastVerse: 6 });
  await host.click('Reveal next word');
  assert.match(host.text(host.tree()), /1 word peeked at/);
  assert.equal(host.count(), '0 words');
  await host.click('Start recitation');
  const firstPage = pageWords(2); const nextPagePrefix = pageWords(3).slice(0, 2);
  await host.emit([...firstPage, ...nextPagePrefix].map((word) => word.text).join(' '));
  assert.deepEqual(host.turns, [3], 'only final evidence may turn to the next practice page');
  assert.match(host.text(host.tree()), /Page 3 of 604/);
  assert.match(host.text(host.tree()), /1 word peeked at/, 'an automatic page turn must retain earlier hint count');
  const before = host.current().confirmedWordKeys.length;
  await host.click('Reveal next word');
  assert.match(host.text(host.tree()), /2 words peeked at/);
  assert.equal(host.current().confirmedWordKeys.length, before, 'a second-page hint still gives no reading credit');
  await host.practice({ chapterId: 2, firstVerse: 6, lastVerse: 6 });
  assert.match(host.text(host.tree()), /0 words peeked at/);
  assert.equal(host.currentWords().filter((node) => node.props['data-recitation-evidence'] === 'hint').length, 0);
});

test('ordinary navigation clears earlier page hints and practice scope', async () => {
  const host = readerHost(); await host.ready(); await host.practice({ chapterId: 2, firstVerse: 1, lastVerse: 6 });
  await host.click('Reveal next word'); await host.click('Search Quran'); await host.selectSearchVerse(1, 1);
  assert.equal(host.nodes((node) => String(node.props.className ?? '').startsWith('reader-practice-strip')).length, 0);
  assert.equal(host.currentWords().filter((node) => node.props['data-recitation-evidence'] === 'hint').length, 0);
  assert.match(host.text(host.tree()), /Page 1 of 604/);
});

// Optional static visual fixture: actual held ReaderPage markup, app CSS and
// canonical fonts, without browser state injection or microphone permission.
if (process.argv.includes('--visual')) {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const icons = await import('lucide-react');
  const toReact = (node, fallbackKey = 'root') => {
    if (node == null || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((child, index) => toReact(child, `${fallbackKey}-${index}`));
    if (typeof node.type === 'function') return toReact(node.type(node.props), fallbackKey);
    const type = node.type === 'Fragment' ? React.Fragment : node.type.startsWith('Icon:') ? icons[node.type.slice(5)] : node.type;
    const { children, ...nodeProps } = node.props; delete nodeProps.ref;
    return React.createElement(type, { ...nodeProps, key: node.key ?? fallbackKey }, toReact(children, `${fallbackKey}-child`));
  };
  const styles = ['globals.css', 'product.css', 'advanced.css', 'refinement.css', 'home-refinement.css', 'settings-refinement.css', 'reader.css', 'responsive.css', 'responsive-settings.css', 'voice-recitation.css', 'reader-session.css', 'home-sessions.css', 'session-pages.css']
    .map((name) => readFileSync(new URL(`../app/${name}`, import.meta.url), 'utf8').replace(/@import 'tailwindcss';/, '')).join('\n');
  const preflight = readFileSync(require.resolve('tailwindcss/preflight.css'), 'utf8');
  const font = readFileSync(require.resolve('@fontsource/noto-naskh-arabic/files/noto-naskh-arabic-arabic-400-normal.woff2')).toString('base64');
  const output = new URL('../../research/voice-word-hold/', import.meta.url); mkdirSync(output, { recursive: true });
  for (const layout of ['Book', 'Quran Text']) {
    const host = readerHost({ layout }); await host.ready(); await host.click('Start recitation'); await host.emit('بسم الرحمن الرحيم');
    const markup = renderToStaticMarkup(toReact(host.tree()));
    writeFileSync(new URL(`reader-held-${layout === 'Book' ? 'book' : 'flow'}.html`, output), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="http://localhost:3000/"><title>Held word verification — ${layout}</title><style>${preflight}\n${styles}\n@font-face{font-family:'Noto Naskh Arabic';font-weight:400;src:url(data:font/woff2;base64,${font}) format('woff2')}@font-face{font-family:qcf-p1;src:url('/quran-fonts/v1/p1.woff2')}@font-face{font-family:qcf-p2;src:url('/quran-fonts/v1/p2.woff2')}</style></head><body><div class="app-canvas"><div class="app-root theme-dark"><aside class="web-sidebar" aria-hidden="true"></aside><div class="app-stage"><div class="route-viewport route-reader">${markup}</div></div></div></div></body></html>`);
  }
}


test('visible/hidden switches drain the old segment and attribute the resumed words to the new mode', async () => {
  const host=readerHost(); await host.ready(); await host.click('Start recitation');
  host.stopWithFinal('بسم الله الرحمن الرحيم'); await host.click('Toggle hidden verses');
  assert.equal(host.voiceStatus(),'ready');
  await host.click('Start recitation'); await host.emit('الحمد لله رب العالمين'); await host.click('Stop recitation');
  let progress=sessions.getProgressStats([host.current()],[],new Date());
  assert.ok(progress.memorizedVerseKeys.includes('1:1'));
  assert.ok(!progress.memorizedVerseKeys.includes('1:2'));
  assert.ok(progress.completedVerseKeys.includes('1:2'));
  await host.click('Toggle hidden verses'); await host.click('Start recitation'); await host.emit('الرحمن الرحيم');
  progress=sessions.getProgressStats([host.current()],[],new Date());
  assert.ok(progress.memorizedVerseKeys.includes('1:3'));
  assert.deepEqual(host.current().segments.map(segment=>segment.memorization),[true,false,true]);
});

test('hinted words keep reading credit but do not claim unaided memory coverage', async () => {
  const host=readerHost({initialChapterId:112,initialVerseId:2}); await host.ready();
  await host.click('Reveal next word'); await host.click('Start recitation'); await host.emit('الله الصمد');
  const current=host.current(); assert.ok(current.segments[0].hintedWordKeys.includes('112:2:1'));
  const stats=sessions.getProgressStats([current],[],new Date());
  assert.ok(stats.completedVerseKeys.includes('112:2')); assert.ok(!stats.memorizedVerseKeys.includes('112:2'));
});

test('empty voice revisions retract old text and empty finals end search without reading credit', async () => {
  const host=readerHost(); await host.ready(); await host.click('Search Quran'); await host.click('Voice search');
  await host.emit('نهاية الدرس',false,'noise'); await host.emit('',false,'noise'); assert.equal(host.searchQuery(),'');
  await host.emit('',true,'noise'); assert.equal(host.searchQuery(),''); assert.equal(host.voiceStatus(),'ready'); assert.equal(host.current(),null);
});

test('uncertain short phrases show a neutral retry prompt without calling them a definite mistake', async () => {
  const host=readerHost({initialChapterId:112,initialVerseId:2,preferences:{pauseOnMistake:true}}); await host.ready(); await host.click('Start recitation');
  await host.emit('الله أكبر'); assert.equal(host.current().resumeWordKey,'112:2:2');
  assert.equal(host.hold().length,0); assert.deepEqual(host.notifications(),[]);
  await host.emit('الصمد'); assert.equal(host.hold().length,0);
});

test('automatic mistake pause plays its actual warning while manual exit still cancels it', async () => {
  const host=readerHost({preferences:{pauseOnMistake:true},realWarning:true}); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الله الرحمن العظيم'); assert.equal(host.voiceStatus(),'ready'); assert.equal(host.tones.length,2);
  await host.active(false);
});

test('capture waits for the full canonical text and delayed display pages do not lose spoken words', async () => {
  let release; const loading=new Promise(resolve=>{release=resolve;});
  const host=readerHost({referenceLoad:loading,pageFetch:async path=>{if(path==='/quran-pages-v1/2.json')throw new Error('Page delayed');}});
  await host.ready(); await host.click('Start recitation'); assert.equal(host.voiceActions.filter(([action])=>action==='start').length,0);
  release(); await host.settle(); assert.equal(host.voiceStatus(),'listening');
  const words=[...pageWords(1),...pageWords(2).slice(0,5)]; await host.emit(words.map(word=>word.text).join(' '));
  assert.deepEqual(host.current().confirmedWordKeys,words.map(key));
});

test('reference failure gives retry and never opens the microphone', async () => {
  const failed=Promise.reject(new Error('Reference unavailable')); void failed.catch(()=>{});
  const host=readerHost({referenceLoad:failed}); await host.ready(); await host.click('Start recitation');
  assert.equal(host.voiceActions.filter(([action])=>action==='start').length,0); assert.equal(host.current(),null);
  assert.match(host.text(host.tree()),/word reference could not load/);
});

for (const reload of [false, true]) test(`a revealed mistake word stays prompted after ${reload ? 'reloading the saved session' : 'automatic pause and restart'}`, async () => {
  const initial = readerHost({ preferences: { pauseOnMistake: true } });
  await initial.ready(); await initial.click('Start recitation');
  await initial.emit('بسم الله الرحمن العظيم');
  assert.equal(initial.voiceStatus(), 'ready');
  assert.ok(initial.current().segments[0].hintedWordKeys.includes('1:1:4'));
  const host = reload ? readerHost({ storage: initial.storage, resumeSessionId: initial.current().id, preferences: { pauseOnMistake: true } }) : initial;
  if (reload) await host.ready();
  await host.click('Start recitation'); await host.emit('الرحيم');
  assert.ok(host.current().segments[1].hintedWordKeys.includes('1:1:4'));
  const stats = sessions.getProgressStats([host.current()], [], new Date());
  assert.ok(stats.completedVerseKeys.includes('1:1'));
  assert.ok(!stats.memorizedVerseKeys.includes('1:1'));
});

test('a fresh hidden session can earn memory coverage after an earlier prompted attempt', async () => {
  const initial = readerHost({ preferences: { pauseOnMistake: true } });
  await initial.ready(); await initial.click('Start recitation'); await initial.emit('بسم الله الرحمن العظيم');
  await initial.click('Start recitation'); await initial.emit('الرحيم'); await initial.click('Stop recitation');
  const fresh = readerHost({ storage: initial.storage, initialChapterId: 1, initialVerseId: 1 });
  await fresh.ready(); await fresh.click('Start recitation'); await fresh.emit('بسم الله الرحمن الرحيم');
  assert.notEqual(fresh.current().id, initial.current().id);
  assert.deepEqual(fresh.current().segments[0].hintedWordKeys, []);
  assert.ok(sessions.getProgressStats([fresh.current()], [], new Date()).memorizedVerseKeys.includes('1:1'));
});

test('hidden translation layout does not expose the phonetic answer and visible reading restores it', async () => {
  const host = readerHost({ layout: 'Translation / Transliteration' }); await host.ready();
  assert.equal(host.nodes((node) => node.props.className === 'verse-transliteration').length, 0);
  assert.ok(host.nodes((node) => node.props.className === 'verse-translation').length > 0);
  await host.click('Toggle hidden verses');
  const visible = host.nodes((node) => node.props.className === 'verse-transliteration');
  assert.ok(visible.length > 0);
  assert.match(host.text(visible[0]), /Bismi Allahi/);
  await host.click('Toggle hidden verses');
  assert.equal(host.nodes((node) => node.props.className === 'verse-transliteration').length, 0);
});

for (const action of ['stop', 'leave']) test(`${action} cancels a pending reference load without starting the microphone later`, async () => {
  let release; const loading = new Promise(resolve => { release = resolve; });
  const host = readerHost({ referenceLoad: loading }); await host.ready(); await host.click('Start recitation');
  assert.match(host.text(host.tree()), /Preparing Quran words/);
  if (action === 'stop') await host.click('Stop recitation');
  else await host.active(false);
  release(); await host.settle();
  assert.equal(host.voiceActions.filter(([kind]) => kind === 'start').length, 0);
  assert.equal(host.current(), null);
  assert.doesNotMatch(host.text(host.tree()), /Preparing Quran words/);
});

const phraseWords = (chapter, verse) => sessions.getVerseWordKeys(`${chapter}:${verse}`).map((wordKey) => pageWords(sessions.getWordPage(wordKey)).find((word) => key(word) === wordKey));
const phraseText = (words) => words.map((word) => word.text).join(' ');
const locatedPhrase = phraseWords(112, 1);
const earlierPhrase = [...phraseWords(1, 4), ...phraseWords(1, 5)];

for (const layout of ['Book', 'Quran Text']) test(`${layout}: startup finds a distant final phrase, jumps directly, and credits its first heard words once`, async () => {
  const host = readerHost({ layout, preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation');
  const id = host.current().id;
  await host.emit(phraseText(locatedPhrase), false, 'locating-first');
  assert.equal(host.count(), '0 words');
  assert.match(host.text(host.tree()), /Page 1 of 604/);
  assert.match(host.text(host.tree()), /Finding your place/);
  assert.deepEqual(host.current().reviewWords, []);
  await host.emit(phraseText(locatedPhrase), true, 'locating-first');
  assert.equal(host.current().id, id);
  assert.equal(host.current().startWordKey, '112:1:1');
  assert.equal(host.current().resumeWordKey, '112:2:1');
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
  assert.deepEqual(host.current().segments[0].confirmedWordKeys, locatedPhrase.map(key));
  assert.equal(host.count(), '4 words');
  assert.match(host.text(host.tree()), /Page 604 of 604/);
  assert.deepEqual(host.turns, [], 'startup uses one direct jump instead of walking every intervening page');
  await host.emit(phraseText(locatedPhrase), true, 'locating-first');
  assert.equal(host.current().resumeWordKey, '112:2:1');
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
});

test('startup can move backwards to an earlier page', async () => {
  const host = readerHost({ initialChapterId: 112, preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation');
  assert.match(host.text(host.tree()), /Page 604 of 604/);
  await host.emit(phraseText(earlierPhrase));
  assert.match(host.text(host.tree()), /Page 1 of 604/);
  assert.equal(host.current().startWordKey, '1:4:1');
  assert.deepEqual(host.current().confirmedWordKeys, earlierPhrase.map(key));
  assert.deepEqual(host.turns, []);
});

test('startup can begin inside a verse and never credits the words before the heard phrase', async () => {
  const heard = [...phraseWords(1, 5).slice(1), ...phraseWords(1, 6)];
  const host = readerHost({ initialChapterId: 112, preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation');
  await host.emit(phraseText(heard));
  assert.equal(host.current().startWordKey, '1:5:2');
  assert.equal(host.current().resumeWordKey, '1:7:1');
  assert.deepEqual(host.current().confirmedWordKeys, heard.map(key));
  assert.ok(!host.current().confirmedWordKeys.includes('1:5:1'));
  assert.match(host.text(host.tree()), /Page 1 of 604/);
});

test('an ambiguous opening waits without blame until the following final identifies the full phrase', async () => {
  const first = phraseWords(55, 13); const continuation = phraseWords(55, 14);
  const host = readerHost({ preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation');
  await host.emit(phraseText(first), true, 'ambiguous-opening');
  assert.equal(host.count(), '0 words');
  assert.deepEqual(host.current().reviewWords, []);
  assert.deepEqual(host.notifications(), []);
  assert.match(host.text(host.tree()), /more than one place/);
  assert.match(host.text(host.tree()), /Page 1 of 604/);
  await host.emit(phraseText(continuation), true, 'resolved-opening');
  assert.equal(host.current().startWordKey, '55:13:1');
  assert.deepEqual(host.current().confirmedWordKeys, [...first, ...continuation].map(key));
  assert.equal(host.current().resumeWordKey, '55:15:1');
  assert.doesNotMatch(host.text(host.tree()), /Finding your place/);
});

test('a located session never searches again while following, paused, or reloaded even when ordinary resume is off', async () => {
  const first = readerHost({ preferences: { autoFindStart: true, resumableSessions: false } }); await first.ready(); await first.click('Start recitation');
  await first.emit(phraseText(locatedPhrase));
  const id = first.current().id;
  await first.emit(phraseText(earlierPhrase));
  assert.equal(first.current().startWordKey, '112:1:1');
  assert.equal(first.current().resumeWordKey, '112:2:1');
  assert.match(first.text(first.tree()), /Page 604 of 604/);
  await first.click('Stop recitation'); await first.click('Start recitation');
  await first.emit(phraseText(phraseWords(112, 2)));
  assert.equal(first.current().id, id);
  assert.equal(first.current().resumeWordKey, '112:3:1');
  assert.equal(first.current().confirmedWordKeys.length, 6);
  await first.click('Stop recitation');
  const resumed = readerHost({ storage: first.storage, resumeSessionId: id, preferences: { autoFindStart: true, resumableSessions: false } });
  await resumed.ready(); await resumed.click('Start recitation'); await resumed.emit(phraseText(earlierPhrase));
  assert.equal(resumed.current().id, id);
  assert.equal(resumed.current().resumeWordKey, '112:3:1');
  assert.match(resumed.text(resumed.tree()), /Page 604 of 604/);
  await resumed.emit(phraseText(phraseWords(112, 3)));
  assert.equal(resumed.current().resumeWordKey, '112:4:1');
});

test('pausing before a place is identified resumes startup discovery', async () => {
  const host = readerHost({ preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation');
  await host.emit('الله'); await host.click('Stop recitation');
  assert.equal(host.current().confirmedWordKeys.length, 0);
  await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase));
  assert.equal(host.current().startWordKey, '112:1:1');
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
});

test('startup retains shown hints and changing reading mode keeps the found session locked', async () => {
  const host = readerHost({ initialChapterId: 112, preferences: { autoFindStart: true } }); await host.ready(); await host.click('Reveal next word'); await host.click('Start recitation');
  await host.emit(phraseText(locatedPhrase));
  const id = host.current().id;
  assert.deepEqual(host.current().segments[0].hintedWordKeys, ['112:1:1']);
  let stats = sessions.getProgressStats([host.current()], [], new Date());
  assert.ok(stats.completedVerseKeys.includes('112:1'));
  assert.ok(!stats.memorizedVerseKeys.includes('112:1'));
  await host.click('Toggle hidden verses'); await host.click('Start recitation'); await host.emit(phraseText(phraseWords(112, 2)));
  assert.equal(host.current().id, id);
  assert.equal(host.current().resumeWordKey, '112:3:1');
  assert.deepEqual(host.current().segments.map((segment) => segment.memorization), [true, false]);
  stats = sessions.getProgressStats([host.current()], [], new Date());
  assert.ok(stats.completedVerseKeys.includes('112:2'));
  assert.ok(!stats.memorizedVerseKeys.includes('112:2'));
});

test('starting an explicitly new session allows finding a different place again', async () => {
  const host = readerHost({ preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase));
  const firstId = host.current().id;
  await host.click('Session actions'); await host.clickText('Start new session'); await host.click('Start recitation'); await host.emit(phraseText(earlierPhrase));
  assert.notEqual(host.current().id, firstId);
  assert.equal(host.current().startWordKey, '1:4:1');
  assert.deepEqual(host.current().confirmedWordKeys, earlierPhrase.map(key));
  assert.match(host.text(host.tree()), /Page 1 of 604/);
});

test('explicit practice and review retain their requested starting word with automatic startup enabled', async () => {
  const practice = readerHost({ preferences: { autoFindStart: true } }); await practice.ready();
  await practice.practice({ chapterId: 111, firstVerse: 1, lastVerse: 1 }); await practice.click('Start recitation');
  await practice.emit(phraseText(locatedPhrase));
  assert.equal(practice.current().startWordKey, '111:1:1');
  assert.equal(practice.current().confirmedWordKeys.length, 0);
  assert.doesNotMatch(practice.text(practice.tree()), /Finding your place/);
  const review = readerHost({ reviewWordKey: '112:2:1', preferences: { autoFindStart: true } }); await review.ready(); await review.click('Start recitation');
  await review.emit(phraseText(earlierPhrase));
  assert.equal(review.current().startWordKey, '112:2:1');
  assert.equal(review.current().confirmedWordKeys.length, 0);
  await review.emit(phraseText(phraseWords(112, 2)));
  assert.deepEqual(review.current().confirmedWordKeys, phraseWords(112, 2).map(key));
});

test('a locating final drained during Stop earns credit but does not jump after exit', async () => {
  const host = readerHost({ preferences: { autoFindStart: true } }); await host.ready(); await host.click('Start recitation');
  host.stopWithFinal(phraseText(locatedPhrase)); await host.click('Stop recitation'); await host.tickIntervals();
  assert.equal(host.voiceStatus(), 'ready');
  assert.equal(host.current().status, 'paused');
  assert.equal(host.current().startWordKey, '112:1:1');
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
  assert.match(host.text(host.tree()), /Page 1 of 604/);
  assert.deepEqual(host.turns, []);
  assert.deepEqual(host.notifications(), []);
});

for (const action of ['stop', 'navigation', 'leave']) test(`${action} cancels a pending detected-page display without losing recognized words`, async () => {
  let release; const pending = new Promise((resolve) => { release = resolve; });
  const host = readerHost({ preferences: { autoFindStart: true }, pageFetch: (path) => path === '/quran-pages-v1/604.json' ? pending : undefined });
  await host.ready(); await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase));
  assert.match(host.text(host.tree()), /Loading page/);
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
  if (action === 'stop') await host.click('Stop recitation');
  else if (action === 'leave') await host.active(false);
  else { await host.click('Search Quran'); await host.selectSearchVerse(2, 1); }
  release(); await host.settle(); await host.tickIntervals();
  assert.equal(host.voiceStatus(), 'ready');
  assert.match(host.text(host.tree()), new RegExp(`Page ${action === 'navigation' ? 2 : 1} of 604`));
  assert.match(host.text(host.tree()), new RegExp(`Page ${action === 'navigation' ? 2 : 1} of 604\\. ${chapters[action === 'navigation' ? 1 : 0].transliteration}\\.`), 'page announcement must name the displayed chapter after cancellation');
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
  assert.deepEqual(host.turns, [], 'a cancelled startup jump cannot become automatic forward turns');
});

test('a delayed detected page keeps following the locked words while display catches up', async () => {
  let release; const pending = new Promise((resolve) => { release = resolve; });
  const host = readerHost({ preferences: { autoFindStart: true }, pageFetch: (path) => path === '/quran-pages-v1/604.json' ? pending : undefined });
  await host.ready(); await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase));
  await host.emit(phraseText(phraseWords(112, 2))); await host.emit(phraseText(earlierPhrase));
  assert.equal(host.current().startWordKey, '112:1:1');
  assert.equal(host.current().resumeWordKey, '112:3:1');
  assert.equal(host.current().confirmedWordKeys.length, 6);
  release(); await host.settle(); await host.tickIntervals();
  assert.match(host.text(host.tree()), /Page 604 of 604/);
  assert.equal(host.current().resumeWordKey, '112:3:1');
});

test('a detected-page fetch that rejects after Stop cannot show a stale retry error', async () => {
  let rejectPage; const pending = new Promise((_resolve, reject) => { rejectPage = reject; });
  const host = readerHost({ preferences: { autoFindStart: true }, pageFetch: (path) => path === '/quran-pages-v1/604.json' ? pending : undefined });
  await host.ready(); await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase)); await host.click('Stop recitation');
  rejectPage(new Error('cancelled page response failed')); await host.settle(); await host.tickIntervals();
  assert.match(host.text(host.tree()), /Page 1 of 604/);
  assert.doesNotMatch(host.text(host.tree()), /This page could not be loaded/);
  assert.match(host.text(host.tree()), new RegExp(`Page 1 of 604\\. ${chapters[0].transliteration}\\.`));
  assert.equal(host.current().startWordKey, '112:1:1');
  assert.deepEqual(host.current().confirmedWordKeys, locatedPhrase.map(key));
});

test('automatic mistake pause lets an identified page finish loading so the held word stays visible', async () => {
  let release; const pending = new Promise((resolve) => { release = resolve; });
  const host = readerHost({ preferences: { autoFindStart: true, pauseOnMistake: true }, pageFetch: (path) => path === '/quran-pages-v1/604.json' ? pending : undefined });
  await host.ready(); await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase));
  await host.emit('الله خطأ لم يلد ولم يولد');
  assert.equal(host.voiceStatus(), 'ready');
  assert.equal(host.current().status, 'paused');
  assert.equal(host.current().resumeWordKey, '112:2:2');
  assert.deepEqual(host.current().confirmedWordKeys, [...locatedPhrase.map(key), '112:2:1']);
  release(); await host.settle(); await host.tickIntervals();
  assert.match(host.text(host.tree()), /Page 604 of 604/);
  const held = host.currentWords().find((node) => node.props['data-word-key'] === '112:2:2');
  assert.ok(held, 'the held word must be on the displayed Quran page');
  assert.equal(held.props['data-recitation-waiting'], true);
  assert.doesNotMatch(held.props.className, /hidden-(?:flow-)?word/);
  assert.equal(host.hold().length, 0);
  assert.equal(host.current().resumeWordKey, '112:2:2');
});

test('retrying a failed detected page preserves its locked session and already heard words', async () => {
  let fail = true;
  const host = readerHost({ preferences: { autoFindStart: true }, pageFetch: (path) => { if (fail && path === '/quran-pages-v1/604.json') throw new Error('temporary page failure'); } });
  await host.ready(); await host.click('Start recitation'); await host.emit(phraseText(locatedPhrase));
  const id = host.current().id;
  assert.match(host.text(host.tree()), /This page could not be loaded/);
  await host.emit(phraseText(phraseWords(112, 2)));
  fail = false; await host.clickText('This page could not be loaded. Tap to try again.');
  assert.match(host.text(host.tree()), /Page 604 of 604/);
  assert.equal(host.current().id, id);
  assert.equal(host.current().startWordKey, '112:1:1');
  assert.equal(host.current().resumeWordKey, '112:3:1');
  assert.equal(host.current().confirmedWordKeys.length, 6);
  assert.equal(host.voiceStatus(), 'listening');
});

test('automatic startup does not alter sample recitation or explicit voice search', async () => {
  const sample = readerHost({ preferences: { autoFindStart: true } }); await sample.ready(); await sample.sample(); await sample.emit('بسم الله الرحمن الرحيم');
  assert.equal(sample.current().kind, 'sample');
  assert.equal(sample.current().confirmedWordKeys.length, 4);
  assert.doesNotMatch(sample.text(sample.tree()), /Finding your place/);
  const search = readerHost({ preferences: { autoFindStart: true } }); await search.ready(); await search.click('Search Quran'); await search.click('Voice search');
  await search.emit(phraseText(locatedPhrase));
  assert.equal(search.current(), null);
  assert.equal(search.searchQuery(), phraseText(locatedPhrase));
  assert.equal(search.voiceStatus(), 'ready');
});

test('Book layout exposes canonical Arabic only for revealed words and hides decorative glyphs', async () => {
  const host=readerHost(); await host.ready(); let first=host.currentWords()[0]; assert.equal(first.props['aria-hidden'],true);
  await host.click('Reveal next word'); first=host.currentWords()[0]; assert.equal(first.props.lang,'ar'); assert.equal(first.props['aria-hidden'],undefined);
  const glyph=host.nodes(node=>String(node.props['aria-hidden'])==='true',first); assert.ok(glyph.length);
  const canonical=host.nodes(node=>node.props.className==='reader-accessible-word',first); assert.equal(canonical.length,1);
  assert.equal(host.text(canonical[0]),pageWords(1)[0].text);
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: stop-and-wait holds at a mistake with a bar, and Skip word reveals it and carries on without credit`, async () => {
  const host = readerHost({ layout }); await host.ready(); await host.click('Start recitation');
  assert.equal(host.holdBar().length, 0, 'no bar before any mistake');
  await host.emit('بسم الرحمن الرحيم', true, 'a');
  assert.deepEqual(host.notifications(), ['1:1:2'], 'the warning plays for the held word');
  assert.equal(host.holdBar().length, 1, 'the bar appears while the reader waits at the word');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1']);
  // Saying later words does not move on.
  await host.emit('الرحمن الرحيم', true, 'b');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1'], 'nothing after the held word counts');
  assert.equal(host.holdBar().length, 1);
  // The reciter reveals it and carries on.
  await host.skipWord();
  assert.equal(host.holdBar().length, 0);
  const revealed = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2');
  assert.notEqual(revealed.props['data-recitation-waiting'], true, 'the word is no longer held');
  await host.emit('الرحمن الرحيم', true, 'c');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:3', '1:1:4']);
  assert.ok(!host.current().confirmedWordKeys.includes('1:1:2'), 'the revealed word earns no credit');
  assert.ok(host.current().reviewWords.some((word) => word.key === '1:1:2'), 'it stays flagged for review');
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: keep-going mode shows no hold bar`, async () => {
  const host = readerHost({ layout, preferences: { followPastMistakes: true } }); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الرحمن الرحيم', true, 'a');
  assert.equal(host.holdBar().length, 0);
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: words held steady across partials count as followed before the phrase ends, but are saved only on the final`, async () => {
  const host = readerHost({ layout }); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الله', false, 'phrase');
  assert.equal(host.count(), '0 words', 'one partial proves nothing');
  await host.emit('بسم الله الرحمن', false, 'phrase');
  await host.emit('بسم الله الرحمن الرحيم', false, 'phrase');
  assert.equal(host.count(), '3 words', 'three words stayed matched; the newest is held back');
  const first = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:1');
  assert.equal(first.props['data-recitation-evidence'], 'confirmed');
  assert.doesNotMatch(first.props.className, /hidden-(?:flow-)?word/, 'a settled word is revealed in hidden mode');
  assert.deepEqual(host.current()?.confirmedWordKeys ?? [], [], 'nothing is saved before the final');
  await host.emit('بسم الله الرحمن الرحيم', true, 'phrase');
  assert.equal(host.count(), '4 words');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: unexplained trailing tokens neither mark, reveal nor hint the next word`, async () => {
  const host = readerHost({ layout, preferences: { followPastMistakes: true } });
  await host.ready(); await host.click('Start recitation');
  // A forced phrase cut can end on fragments that match nothing.
  await host.emit('بسم الله كتاب قلم');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:2']);
  assert.deepEqual(host.current().reviewWords, []);
  assert.deepEqual(host.notifications(), []);
  const next = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:3');
  assert.equal(next.props['data-recitation-waiting'], undefined);
  assert.notEqual(next.props['data-recitation-evidence'], 'hint');
  assert.doesNotMatch(next.props.className, /review-word/);
  assert.match(next.props.className, /hidden-(?:flow-)?word/);
});

for (const layout of ['Book', 'Quran Text']) test(`${layout}: keep-following marks the missed word for review while later words still confirm`, async () => {
  const host = readerHost({ layout, preferences: { followPastMistakes: true } });
  await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الرحمن الرحيم');
  assert.equal(host.hold().length, 0, 'A review flag must not become a hold banner');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:3', '1:1:4']);
  assert.deepEqual(host.current().reviewWords.map((word) => [word.key, word.reason]), [['1:1:2', 'skipped']]);
  assert.equal(host.current().resumeWordKey, '1:2:1');
  assert.deepEqual(host.notifications(), ['1:1:2']);
  const missed = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:2');
  assert.equal(missed.props['data-recitation-waiting'], undefined);
  assert.match(missed.props.className, /review-word/);
  const later = host.currentWords().find((node) => node.props['data-word-key'] === '1:1:4');
  assert.equal(later.props['data-recitation-evidence'], 'confirmed');
});

test('developer mode shows a save-bug-report button while listening and it triggers a live download', async () => {
  const host = readerHost({ preferences: { developerMode: true } });
  await host.ready();
  assert.equal(host.devReport().length, 0, 'no button before a session has data');
  await host.click('Start recitation');
  const button = host.devReport();
  assert.equal(button.length, 1, 'the button appears while listening');
  button[0].props.onClick();
  assert.equal(host.downloadNowCalls.length, 1);
  const off = readerHost({ preferences: { developerMode: false } });
  await off.ready(); await off.click('Start recitation');
  assert.equal(off.devReport().length, 0, 'hidden without developer mode');
});

test('startup locks on a long unique partial; its own final still confirms the words', async () => {
  const words = phraseWords(2, 255);
  const heard = words.slice(2, 8); // 'اله الا هو الحي القيوم لا' — unique to 2:255 (3:2 ends at القيوم)
  const host = readerHost({ initialChapterId: 112, preferences: { autoFindStart: true } });
  await host.ready(); await host.click('Start recitation');
  // Six exact words plus a clipped seventh token: the partial locks
  // provisionally so the highlight moves before any final arrives.
  await host.emit(`${phraseText(heard)} تاخ`, false, 'early-lock');
  assert.match(host.text(host.tree()), /Page 42 of 604/);
  assert.equal(host.count(), '0 words');
  assert.deepEqual(host.currentWords().filter((node) => node.props['data-recitation-evidence'] === 'tentative').map((node) => node.props['data-word-key']), heard.map(key));
  // The same utterance is not consumed by the provisional lock, so its final
  // confirms the phrase normally — no duplicates, no invented skips.
  await host.emit(`${phraseText(heard)} تاخذه`, true, 'early-lock');
  assert.equal(host.current().startWordKey, '2:255:3');
  assert.deepEqual(host.current().confirmedWordKeys, [...heard, words[8]].map(key));
  assert.deepEqual(host.current().reviewWords, []);
});

// The drawer is a component node in the stub tree — invoke it to render its
// contents. Each invocation consumes hook slots, so the result is cached per
// rendered tree and only recomputed after the host re-renders.
const makeDrawer = (host) => {
  let lastTree; let lastDrawer;
  return () => {
    const tree = host.tree();
    if (tree !== lastTree) {
      lastTree = tree;
      const node = host.nodes((item) => typeof item.type === 'function' && item.props && 'onPage' in item.props && 'navTab' in item.props)[0];
      lastDrawer = node ? node.type(node.props) : null;
    }
    return lastDrawer;
  };
};
const gotoInput = (host, drawer) => host.nodes((node) => node.type === 'input' && node.props['aria-label'] === 'Go to', drawer())[0];
const gotoType = async (host, drawer, value) => { gotoInput(host, drawer).props.onChange({ target: { value } }); await host.settle(); };
const gotoEnter = async (host, drawer) => { gotoInput(host, drawer).props.onKeyDown({ key: 'Enter', preventDefault() {}, stopPropagation() {} }); await host.settle(); };

test('the Go-to field navigates by verse reference, page, and juz', async () => {
  const host = readerHost(); await host.ready();
  const drawer = makeDrawer(host);

  await host.click('Open Quran navigation');
  await gotoType(host, drawer, '2:255'); await gotoEnter(host, drawer);
  assert.match(host.text(host.tree()), /Page 42 of 604/);

  await host.click('Open Quran navigation');
  await gotoType(host, drawer, 'page 50'); await gotoEnter(host, drawer);
  assert.match(host.text(host.tree()), /Page 50 of 604/);

  await host.click('Open Quran navigation');
  await gotoType(host, drawer, 'juz 30'); await gotoEnter(host, drawer);
  assert.match(host.text(host.tree()), /Page 582 of 604/);
});

test('the Go-to field lists matching surahs and rejects bad references', async () => {
  const host = readerHost(); await host.ready();
  const drawer = makeDrawer(host);
  await host.click('Open Quran navigation');

  await gotoType(host, drawer, 'kahf');
  const results = host.nodes((node) => node.props?.role === 'option', drawer());
  assert.equal(results[0].props['aria-selected'], true);
  assert.match(host.text(results[0]), /Al-Kahf/);
  results[0].props.onClick(); await host.settle();
  assert.match(host.text(host.tree()), /Page 293 of 604/);

  await host.click('Open Quran navigation');
  await gotoType(host, drawer, '2:300');
  assert.match(host.text(drawer()), /No such verse/);
  await gotoEnter(host, drawer);
  assert.match(host.text(drawer()), /No such verse/); // still in the drawer — no navigation happened
});


test('tentative progress cannot steer expected words away from the confirmed starting place', async () => {
  const host = readerHost(); await host.ready(); await host.click('Start recitation');
  assert.ok(host.biasCalls.length > 0, 'a selected place primes context before the first transcript');
  const initial = host.biasCalls.at(-1);
  const reference = json('/quran-reference-v1.json').words;
  assert.equal(initial[0], reference[0]);
  await host.emit('بسم الله الرحمن الرحيم', false, 'provisional');
  assert.equal(host.count(), '0 words');
  assert.deepEqual(host.biasCalls.at(-1), initial);
  const count = host.biasCalls.length;
  await host.emit('بسم الله الرحمن الرحيم الحمد لله', false, 'provisional');
  assert.equal(host.biasCalls.length, count, 'another tentative guess cannot change decoder context');
  await host.emit('بسم الله الرحمن الرحيم', true, 'provisional');
  assert.equal(host.count(), '4 words');
  assert.equal(host.biasCalls.at(-1)[0], reference[4]);
  await host.unmount();
});


for (const layout of ['Book', 'Quran Text']) test(`${layout}: microphone revisions never rehide already displayed words or award them credit`, async () => {
  const host = readerHost({ layout }); await host.ready(); await host.click('Start recitation');
  await host.emit('بسم الله الرحمن الرحيم', false, 'changing');
  await host.emit('بسم الله', false, 'changing');
  await host.emit('بسم الله الرحمن', false, 'changing');
  const word = (key) => host.currentWords().find((node) => node.props['data-word-key'] === key);
  assert.match(word('1:1:3').props.className, /active-word/, 'the current hypothesis moves the cursor despite an older held word');
  await host.emit('بسم الله', true, 'changing');
  await host.emit('', true, 'silence');
  assert.equal(host.count(), '2 words');
  assert.deepEqual(host.current().confirmedWordKeys, ['1:1:1', '1:1:2']);
  for (const key of ['1:1:3', '1:1:4']) {
    assert.doesNotMatch(word(key).props.className, /hidden-(?:flow-)?word/);
    assert.equal(word(key).props['data-recitation-evidence'], 'unconfirmed');
  }
  assert.match(word('1:2:1').props.className, /hidden-(?:flow-)?word/, 'unheard words stay hidden');
  await host.click('Stop recitation');
  assert.doesNotMatch(word('1:1:4').props.className, /hidden-(?:flow-)?word/, 'pause retains the visual preview');
  await host.click('Start recitation');
  assert.match(word('1:1:4').props.className, /hidden-(?:flow-)?word/, 'a fresh attempt clears unconfirmed previews');
  assert.equal(host.count(), '2 words');
  await host.unmount();
});

test('practice context contains only words inside the chosen verse range', async () => {
  const host = readerHost(); await host.ready();
  await host.practice({ chapterId: 1, firstVerse: 1, lastVerse: 1 });
  await host.click('Start recitation');
  const reference = json('/quran-reference-v1.json').words;
  assert.deepEqual(host.biasCalls.at(-1), [...new Set(reference.slice(0, 4))]);
  await host.emit('بسم الله الرحمن الرحيم', true, 'practice-final');
  assert.deepEqual(host.biasCalls.at(-1), []);
  await host.unmount();
});

for (const layout of ['Book','Quran Text']) test(`${layout}: listening reveals words across gaps without awarding progress or rehiding them on Stop`, async () => {
  const h=readerHost({layout});await h.ready();await h.click('Listen and practise');
  let sheet=h.nodes(n=>n.type==='ReaderPracticeSheet')[0];
  sheet.props.onListeningWord('1:1:1');await h.settle();
  sheet=h.nodes(n=>n.type==='ReaderPracticeSheet')[0];sheet.props.onListeningWord(null);await h.settle();
  const word=h.currentWords().find(n=>n.props['data-word-key']==='1:1:1');
  assert.doesNotMatch(word.props.className,/hidden-(?:flow-)?word/);
  assert.equal(word.props['data-recitation-evidence'],'listening');assert.equal(h.count(),'0 words');
  h.nodes(n=>n.type==='ReaderPracticeSheet')[0].props.onClose();await h.settle();
  assert.doesNotMatch(h.currentWords().find(n=>n.props['data-word-key']==='1:1:1').props.className,/hidden-(?:flow-)?word/);
  await h.click('Start recitation');
  assert.match(h.currentWords().find(n=>n.props['data-word-key']==='1:1:1').props.className,/hidden-(?:flow-)?word/,'A memory attempt resets the listening preview');
  await h.emit('بسم الله الرحمن الرحيم');await h.click('Stop recitation');
  assert.equal(h.count(),'4 words');
  assert.doesNotMatch(h.currentWords().find(n=>n.props['data-word-key']==='1:1:1').props.className,/hidden-(?:flow-)?word/);
  await h.unmount();
});

test('word playback releases the microphone before sound and cannot resume after leaving', async () => {
  const h=readerHost();await h.ready();await h.click('Start recitation');await h.emit('بسم الرحمن الرحيم');
  h.holdWordAudio();h.currentWords().find(n=>n.props['data-word-key']==='1:1:2').props.onClick();await h.settle();
  assert.equal(h.wordAudioCalls.length,1);assert.equal(h.wordAudioLiveStates[0],'ready');
  await h.active(false);h.releaseWordAudio();await h.settle();assert.equal(h.voiceStatus(),'ready');
  await h.active(true);assert.equal(h.voiceStatus(),'ready');await h.unmount();
});

test('a completed word clip resumes the same recitation only while its request remains current', async () => {
  const h=readerHost();await h.ready();await h.click('Start recitation');await h.emit('بسم الرحمن الرحيم');
  const id=h.current().id;h.holdWordAudio();h.currentWords().find(n=>n.props['data-word-key']==='1:1:2').props.onClick();await h.settle();
  h.releaseWordAudio();await h.settle();assert.equal(h.voiceStatus(),'listening');assert.equal(h.current().id,id);await h.unmount();
});

test('untimed listening reveals the verse without a false current-word marker or reading credit', async () => {
  const h=readerHost();await h.ready();await h.click('Listen and practise');
  const sheet=h.nodes(n=>n.type==='ReaderPracticeSheet')[0];sheet.props.onListeningVerse('1:1');await h.settle();
  const words=h.currentWords().filter(n=>n.props['data-word-key']?.startsWith('1:1:'));
  assert.equal(words.length,4);assert.ok(words.every(n=>!n.props.className.includes('hidden-word')));
  assert.ok(words.every(n=>!n.props['data-listening-word']));assert.equal(h.count(),'0 words');
  await h.unmount();
});
