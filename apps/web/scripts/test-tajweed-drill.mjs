// Tests the guided tajweed drill: the store's drill section (old blobs
// without it load empty; drill bag draw/refill/"Again" append), and a render
// smoke of TajweedDrillSheet with MediaRecorder absent — record controls
// hidden and "Got it" scoring every rule on the word. Same controlled
// browser-boundary style as test-tajweed-quiz.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as core from '@hifz/recitation-core';
import * as tajweedQuiz from '../app/tajweed-quiz.ts';
import * as tajweedStore from '../app/tajweed-quiz-store.ts';
import { defaultPreferences } from '../app/app-model.ts';

const code = ts.transpileModule(readFileSync(new URL('../app/reader-tajweed-drill.tsx', import.meta.url), 'utf8'), {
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

test('an older blob without a drill section loads as empty', () => {
  const storage = memoryStorage({
    [tajweedStore.TAJWEED_QUIZ_KEY]: JSON.stringify({
      version: 1, scores: { qalaqah: { asked: 1, correct: 1, updatedAt: 'x' } },
      bags: { 'all:1': ['identify:1:1:1:0'] }, last: { family: 'all', chapterId: 1 },
    }),
  });
  const loaded = tajweedStore.loadTajweedQuizState(storage);
  assert.deepEqual(loaded.drill, { scores: {}, bags: {} });
  assert.equal(loaded.scores.qalaqah.asked, 1, 'quiz state is untouched');
});

test('drill bags validate word keys, draw consumes, refill tops up and Again re-queues at the end', () => {
  const storage = memoryStorage();
  const scope = { family: 'all', chapterId: 1 };
  const candidates = core.tajweedDrillCandidates(WORDS, scope);
  assert.equal(candidates.length, 3);
  let state = tajweedStore.loadTajweedQuizState(storage);
  const first = tajweedStore.drawTajweedDrillId(storage, state, scope, candidates, () => 0.01);
  const second = tajweedStore.drawTajweedDrillId(storage, first.state, scope, candidates, () => 0.01);
  assert.ok(first && second);
  assert.notEqual(first.id, second.id, 'consecutive draws advance the bag');
  // "Again" re-appends the drawn key at the END of the persisted bag.
  state = tajweedStore.appendTajweedDrillId(storage, second.state, scope, first.id);
  const bag = JSON.parse(storage.map.get(tajweedStore.TAJWEED_QUIZ_KEY)).drill.bags['all:1'];
  assert.equal(bag.at(-1), first.id, 'the repeated word goes to the back of the queue');
  // A cancelled draw restores to the front.
  state = tajweedStore.restoreTajweedDrillId(storage, state, scope, second.id);
  const restored = JSON.parse(storage.map.get(tajweedStore.TAJWEED_QUIZ_KEY)).drill.bags['all:1'];
  assert.equal(restored[0], second.id);
  // A malformed bag invalidates on the next draw and refills.
  state = { ...state, drill: { ...state.drill, bags: { 'all:1': ['not-a-key'] } } };
  const redrawn = tajweedStore.drawTajweedDrillId(storage, state, scope, candidates, () => 0.5);
  assert.ok(candidates.includes(redrawn.id));
});

const OVERLAY = { qari: Array.from({ length: 100 }, (_, i) => Math.sin(i / 16)), learner: Array.from({ length: 100 }, (_, i) => (i < 10 ? null : Math.sin(i / 15))) };
const AYAH_AUDIO = { url: 'https://verses.quran.com/Alafasy/mp3/001001.mp3', ayah: { url: 'Alafasy/mp3/001001.mp3', segments: [[1, 0, 500], [2, 500, 1000], [3, 1000, 1500], [4, 1500, 2000]] } };

function drillHost({ words = WORDS, storageData = new Map(), preferences = {}, seedWordKeys, media = false, melodyResult = OVERLAY, melodyAudio = AYAH_AUDIO } = {}) {
  const melodyRequests = [];
  let cursor = 0; let effects = []; let dirty = true; let tree;
  const slots = [];
  const stored = storageData;
  const storage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)) };
  const counts = { loadWords: 0, audioStop: 0, trackStop: 0, recorderStop: 0, revokeUrl: 0, resolveAyah: 0 };
  const listeners = {};
  const document = {
    visibilityState: 'visible',
    addEventListener(name, fn) { listeners[name] = fn; },
    removeEventListener(name) { delete listeners[name]; },
  };
  // Stable `stop` shared across renders; the object itself may be fresh —
  // this proves the drill's stopAudio dep is what keeps the recorder alive.
  const audioStop = () => { counts.audioStop++; };
  const mediaFakes = media ? (() => {
    const track = { stop: () => { counts.trackStop++; } };
    const recorders = [];
    const audios = [];
    const events = [];
    class FakeMediaRecorder {
      constructor(stream) { this.stream = stream; this.state = 'inactive'; this.mimeType = 'audio/webm'; recorders.push(this); }
      start() { this.state = 'recording'; }
      stop() { counts.recorderStop++; if (this.state === 'inactive') return; this.state = 'inactive'; this.ondataavailable?.({ data: { size: 3 } }); this.onstop?.(); }
    }
    return {
      MediaRecorder: FakeMediaRecorder,
      recorders,
      audios,
      events,
      navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track] }) } },
      URL: { createObjectURL: () => 'blob:fake', revokeObjectURL: () => { counts.revokeUrl++; events.push('revoke'); } },
      Blob: class { constructor(parts, options) { this.parts = parts; this.type = options?.type; } },
      Audio: class {
        constructor(src) { this.src = src; audios.push(this); }
        play() { return Promise.resolve(); }
        pause() {}
        removeAttribute(name) { if (name === 'src') { this.src = ''; events.push('clear-src'); } }
        load() { events.push('load'); }
      },
    };
  })() : { navigator: {} };
  const react = {
    useState(initial) {
      const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (update) => { const value = typeof update === 'function' ? update(slots[index].value) : update; if (!Object.is(value, slots[index].value)) { slots[index].value = value; dirty = true; } }];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useCallback(callback, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { callback, deps };
      return slots[index].callback;
    },
    useMemo(factory, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || !sameDeps(previous.deps, deps)) slots[index] = { value: factory(), deps };
      return slots[index].value;
    },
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
    './tajweed': { ...core, loadTajweedWords: async () => { counts.loadWords++; return words; } },
    './tajweed-quiz': tajweedQuiz,
    './tajweed-quiz-store': tajweedStore,
    './use-word-audio': {
      fetchSegmentCatalog: async () => ({ version: 1, reciters: [] }),
      resolveSegmentReciter: (name) => (name === 'Mishari Al-Afasy' ? { slug: 'alafasy' } : null),
      useWordAudio: () => ({ play: async () => {}, stop: audioStop, hasSegments: true }),
      resolveAyahAudio: async () => { counts.resolveAyah++; return melodyAudio; },
      wordWindow: (ayah, position) => (ayah?.segments.some(([word]) => word === position) ? { startSeconds: 0, endSeconds: 0.5 } : null),
    },
    './melody': { wordMelodyOverlay: async (request) => { melodyRequests.push(request); return melodyResult; } },
    './app-model': { defaultPreferences },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; },
    console, localStorage: storage, ...mediaFakes,
    document,
  });
  let closed = 0;
  const props = { reference: { chapterId: 1 }, preferences: { ...defaultPreferences, reciter: 'Unknown Reciter', ...preferences }, seedWordKeys, onClose() { closed++; } };
  function render() { cursor = 0; effects = []; dirty = false; tree = exports.TajweedDrillSheet(props); for (const effect of effects) effect(); }
  async function settle() { for (let round = 0; round < 20; round++) { await Promise.resolve(); if (dirty) render(); } }
  function nodes(predicate, root = tree) {
    if (!root || typeof root !== 'object') return [];
    if (Array.isArray(root)) return root.flatMap((child) => nodes(predicate, child));
    return [...(predicate(root) ? [root] : []), ...nodes(predicate, root.props?.children ?? null)];
  }
  const text = (root) => root == null || typeof root === 'boolean' ? '' : typeof root !== 'object' ? String(root) : Array.isArray(root) ? root.map(text).join('') : text(root.props?.children);
  return {
    nodes, stored, counts, mediaFakes, document, listeners, render, melodyRequests,
    async ready() { render(); await settle(); },
    text: () => text(tree),
    textOf: (root) => text(root),
    async click(node) { assert.ok(node, 'Expected a node to click'); await node.props.onClick(); await settle(); },
    button(label) { const found = nodes((node) => node.type === 'button' && text(node) === label); assert.equal(found.length, 1, `button ${label}`); return found[0]; },
    closes: () => closed,
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('the drill shows the coloured word, hides record controls without MediaRecorder and scores every rule', async () => {
  const stored = new Map();
  const host = drillHost({ storageData: stored });
  await host.ready();
  assert.match(host.text(), /Say it with the rules/);
  assert.match(host.text(), /Recording isn't available in this browser|No practice recorded yet/);
  await host.click(host.button('Start'));
  assert.match(host.text(), /colouring every marked rule/);
  assert.match(host.text(), /Recording isn't available in this browser/);
  assert.equal(host.nodes((node) => node.type === 'button' && /Record my attempt|Play mine|Compare/.test(host.textOf(node))).length, 0, 'no record controls without MediaRecorder');
  const savedBefore = JSON.parse(stored.get(tajweedStore.TAJWEED_QUIZ_KEY));
  assert.ok(Array.isArray(savedBefore.drill.bags['all:1']));
  await host.click(host.button('Got it'));
  const saved = JSON.parse(stored.get(tajweedStore.TAJWEED_QUIZ_KEY));
  assert.ok(Object.keys(saved.drill.scores).length >= 1, 'every rule on the word is scored');
  for (const score of Object.values(saved.drill.scores)) {
    assert.deepEqual({ asked: score.asked, correct: score.correct }, { asked: 1, correct: 1 });
  }
  assert.match(host.text(), /This session: 1\/1 got it/);
});

test('"Again" scores the rules as incorrect and re-queues the word', async () => {
  const stored = new Map();
  const host = drillHost({ storageData: stored });
  await host.ready();
  await host.click(host.button('Start'));
  await host.click(host.button('Again'));
  const saved = JSON.parse(stored.get(tajweedStore.TAJWEED_QUIZ_KEY));
  for (const score of Object.values(saved.drill.scores)) {
    assert.equal(score.correct, 0);
    assert.equal(score.asked, 1);
  }
  // Bag was [B, C] after the draw; "Again" made it [B, C, A] and the next
  // draw consumed B — so two keys remain and the re-queued word is at the end.
  const bag = saved.drill.bags['all:1'];
  assert.equal(bag.length, 2);
  assert.equal(new Set(bag).size, 2);
});

test('a seeded drill runs the given words without touching the persisted bag', async () => {
  const stored = new Map();
  const host = drillHost({ storageData: stored, seedWordKeys: ['1:1:4'] });
  await host.ready();
  // Seeded mode goes straight to the first word — no scope controls.
  assert.match(host.text(), /colouring every marked rule/);
  assert.equal(host.nodes((node) => node.type === 'button' && host.textOf(node) === 'Start').length, 0);
  await host.click(host.button('Got it'));
  const saved = JSON.parse(stored.get(tajweedStore.TAJWEED_QUIZ_KEY));
  assert.ok(Object.keys(saved.drill.scores).length >= 1);
  assert.deepEqual(saved.drill.bags, {}, 'seed mode never writes a drill bag');
  assert.match(host.text(), /No more practice words here/);
});

test('recording survives re-renders and is released on unmount', async () => {
  const stored = new Map();
  const host = drillHost({ storageData: stored, media: true });
  await host.ready();
  await host.click(host.button('Start'));
  assert.equal(host.counts.loadWords, 1, 'tajweed words load once');
  await host.click(host.button('Record my attempt'));
  // The setRecordingState re-render used to re-run the lifecycle effect and
  // kill the recorder + mic tracks.
  const recorder = host.mediaFakes.recorders[0];
  assert.equal(recorder.state, 'recording');
  assert.equal(host.counts.trackStop, 0);
  assert.equal(host.counts.loadWords, 1, 'no refetch on re-render');
  host.button('Stop');
  // An unrelated re-render must not disturb the recorder either.
  host.render();
  assert.equal(recorder.state, 'recording');
  assert.equal(host.counts.trackStop, 0);
  await host.click(host.button('Stop'));
  assert.equal(recorder.state, 'inactive');
  assert.equal(host.counts.trackStop, 1);
  host.button('Play mine');
  host.button('Compare');
  host.unmount();
  assert.equal(host.counts.revokeUrl, 1, 'object URL revoked on unmount');
});

test('discarding clears the learner audio src before revoking its blob URL', async () => {
  const host = drillHost({ media: true });
  await host.ready();
  await host.click(host.button('Start'));
  await host.click(host.button('Record my attempt'));
  await host.click(host.button('Stop'));
  await host.click(host.button('Play mine'));
  const mine = host.mediaFakes.audios[0];
  assert.equal(mine.src, 'blob:fake');
  await host.click(host.button('Got it'));
  const events = host.mediaFakes.events;
  assert.ok(events.indexOf('clear-src') > -1, 'audio src cleared');
  assert.ok(events.indexOf('revoke') > -1, 'blob revoked');
  assert.ok(events.indexOf('clear-src') < events.indexOf('revoke'), 'src cleared before revoke so no blob fetch error');
  assert.equal(mine.src, '');
  assert.ok(host.nodes((node) => node.type === 'button' && host.textOf(node) === 'Play mine').length === 0);
});

test('a hidden tab discards the recording and releases the mic', async () => {
  const host = drillHost({ media: true });
  await host.ready();
  await host.click(host.button('Start'));
  await host.click(host.button('Record my attempt'));
  const recorder = host.mediaFakes.recorders[0];
  assert.equal(recorder.state, 'recording');
  host.document.visibilityState = 'hidden';
  host.listeners.visibilitychange();
  assert.equal(recorder.state, 'inactive', 'recorder stopped on hide');
  assert.equal(host.counts.trackStop, 1, 'mic released on hide');
  assert.equal(host.counts.audioStop, 1, 'playback stopped on hide');
});

test('the melody draws both pitch lines for the current recording with no score', async () => {
  const host = drillHost({ media: true, seedWordKeys: ['1:1:2'] });
  await host.ready();
  await host.click(host.button('Record my attempt'));
  await host.click(host.button('Stop'));
  await host.click(host.button('See the melody'));
  assert.equal(host.melodyRequests.length, 1);
  assert.equal(JSON.stringify(host.melodyRequests[0]), JSON.stringify({ learnerUrl: 'blob:fake', qariUrl: AYAH_AUDIO.url, window: { startSeconds: 0, endSeconds: 0.5 } }));
  const paths = host.nodes((node) => node.type === 'path');
  assert.equal(paths.length, 2, 'qari and learner lines');
  assert.ok(paths.every((path) => /^M/.test(path.props.d)), 'both lines drawn');
  assert.equal((paths[1].props.d.match(/M/g) ?? []).length, 1, 'leading silence is a gap, not a line from zero');
  assert.match(host.text(), /Pitch shape only, not a grade/);
  assert.doesNotMatch(host.text(), /\d+\s*%|semitone|score/i, 'no score is shown');
  // Moving on discards the recording, and the melody goes with it.
  await host.click(host.button('Got it'));
  assert.equal(host.nodes((node) => node.type === 'path').length, 0);
});

test('the melody explains when no pitch was heard or the reciter has no word timings', async () => {
  const quiet = drillHost({ media: true, seedWordKeys: ['1:1:2'], melodyResult: null });
  await quiet.ready();
  await quiet.click(quiet.button('Record my attempt'));
  await quiet.click(quiet.button('Stop'));
  await quiet.click(quiet.button('See the melody'));
  assert.match(quiet.text(), /No clear pitch was heard/);
  const surah = drillHost({ media: true, seedWordKeys: ['1:1:2'], melodyAudio: { url: 'https://audio.example/surah.mp3', ayah: { url: 'surah.mp3', startMs: 0, endMs: 9000, segments: [[2, 0, 500]] } } });
  await surah.ready();
  await surah.click(surah.button('Record my attempt'));
  await surah.click(surah.button('Stop'));
  await surah.click(surah.button('See the melody'));
  assert.match(surah.text(), /needs word timings/);
  assert.equal(surah.melodyRequests.length, 0, 'a whole surah file is never decoded for one word');
});
