// Executes the real listening/practice component and queue helpers. Audio,
// time, storage, and parent navigation are controlled browser-boundary doubles.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import { defaultPreferences } from '../app/app-model.ts';
import * as practiceTools from '../app/practice-tools.ts';

const require = createRequire(import.meta.url);
const chapters = require('quran-json/dist/chapters/en/index.json');
const code = ts.transpileModule(readFileSync(new URL('../app/reader-practice.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
const deferred = () => { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

function practiceHost({ preferences = {}, onPractice = async () => {}, onTest = async () => {}, playResults = [], storageData = new Map() } = {}) {
  let cursor = 0; let effects = []; let dirty = true; let mounted = true; let tree; let nextTimer = 0; let afterUnmountWrites = 0;
  const slots = []; const audios = []; const plays = []; const timers = new Map(); const allTimers = new Map();
  const frames = new Map(); let nextFrame = 0;
  const requestAnimationFrame = callback => {frames.set(++nextFrame, callback); return nextFrame;};
  const cancelAnimationFrame = id => frames.delete(id);
  const playback = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../app/audio-playback.ts', import.meta.url), 'utf8'), {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText, {exports:playback,requestAnimationFrame,cancelAnimationFrame});
  const documentEvents = new Map(); const stored = storageData; const writes = []; const practiceCalls = []; const testCalls = []; const preferenceChanges = [];
  const document = { hidden: false, addEventListener: (name, callback) => documentEvents.set(name, callback), removeEventListener: (name) => documentEvents.delete(name) };
  const storage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => { writes.push([key, value]); stored.set(key, String(value)); } };
  class MockAudio {
    readyState = 1; currentTime = 0; muted = false;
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
  const listeningWords = []; const listeningVerses = [];
  const segmentPack = { audioBase: 'https://verses.test/', ayahs: { '1:1': { url: '001001.mp3', segments: [[1, 0, 900], [2, 1000, 1600]] } } };
  const segmentCatalog = { version: 1, reciters: [] };
  const wordAudio = {
    fetchSegmentCatalog: async () => segmentCatalog,
    reciterNames: (catalog) => [...new Set([...practiceTools.practiceReciters.map((reciter) => reciter.name), ...(catalog ?? segmentCatalog).reciters.map((entry) => entry.name)])],
    isKnownReciter: (name, catalog) => practiceTools.isPracticeReciter(name) || !!(catalog ?? segmentCatalog).reciters.some((entry) => entry.name === name),
    resolveAyahAudio: async (reciter, chapterId, verseId) => {
      if (reciter === 'Mishari Al-Afasy') {
        const ayah = segmentPack.ayahs[`${chapterId}:${verseId}`];
        if (ayah) return { url: `${segmentPack.audioBase}${ayah.url}`, startMs: ayah.startMs, endMs: ayah.endMs, ayah };
      }
      if (practiceTools.isPracticeReciter(reciter)) return { url: practiceTools.recitationAudioUrl(chapterId, verseId, reciter) };
      throw new Error('no audio for reciter');
    },
    wordPositionAt: (ayah, ms) => ayah?.segments.find(([, start, end]) => ms >= start && ms < end)?.[0] ?? null,
  };
  const dependencies = { react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'lucide-react': new Proxy({}, { get: (_target, name) => `Icon:${String(name)}` }), './data': { chapters }, './ui': { Sheet: 'Sheet' }, './practice-tools': practiceTools, './use-word-audio': wordAudio, './audio-playback': playback };
  const exports = {};
  const setTimeout = (callback, delay) => { const id = ++nextTimer; const timer = { callback, delay }; timers.set(id, timer); allTimers.set(id, timer); return id; };
  const clearTimeout = (id) => timers.delete(id);
  vm.runInNewContext(code, { exports, require(name) { assert.ok(name in dependencies, `Unexpected dependency: ${name}`); return dependencies[name]; }, console, document, localStorage: storage, Audio: MockAudio, AbortController, setTimeout, clearTimeout, window: { setTimeout, clearTimeout, localStorage: storage } });
  const props = {
    reference: { chapterId: 1, verseId: 1 }, preferences: { ...defaultPreferences, ...preferences },
    updatePreferences(patch) { preferenceChanges.push(patch); props.preferences = { ...props.preferences, ...patch }; dirty = true; },
    onPractice(...args) { practiceCalls.push(args); return onPractice(...args); },
    onTest(...args) { testCalls.push(args); return onTest(...args); },
    onListeningVerse(key) { listeningVerses.push(key); },
    onListeningWord(key) { listeningWords.push(key); },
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
    segmentPack, frames, audios, plays, timers, allTimers, documentEvents, stored, writes, practiceCalls, testCalls, preferenceChanges, settle, unmount, listeningWords, listeningVerses,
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

test('listening follows verse repeats then range rounds, honors voice/speed/delays, and releases audio at completion', async () => {
  const host = practiceHost(); await host.ready();
  await host.field('To verse', 2); await host.field('Each verse', 2); await host.field('Whole range', 2);
  await host.field('Reading speed', 0.75); await host.field('Time to repeat', 5); await host.field('Voice', 'Mishari Al-Afasy');
  await host.click('Listen and repeat');
  const verses = [1, 1, 2, 2, 1, 1, 2, 2];
  for (let index = 0; index < verses.length; index++) {
    // Verse 1 has generated segments (quran.com audio); verse 2 falls back to EveryAyah.
    assert.equal(host.plays[index].src, verses[index] === 1 ? 'https://verses.test/001001.mp3' : practiceTools.recitationAudioUrl(1, verses[index], 'Mishari Al-Afasy'));
    assert.equal(host.plays[index].speed, 0.75);
    await host.ended();
    if (index < verses.length - 1) {
      assert.match(host.text(), /Your turn · 5 seconds to repeat/);
      assert.equal(host.plays.length, index + 1, 'a repeat must wait for its delay');
      assert.equal(await host.fireNextTimer(), 5000);
    }
  }
  assert.equal(host.audios.length, 1);
  assert.equal(host.plays.length, 8);
  assert.equal(host.timers.size, 0);
  assert.ok(host.audios[0].pauses > 0);
  assert.equal(host.audios[0].src, '');
  assert.match(host.text(), /Listening complete/);
  assert.equal(host.button('Listen and repeat').props.disabled, false);
});

test('no-pause playback schedules only a zero-delay handoff and stopping cancels its continuation', async () => {
  const host = practiceHost(); await host.ready(); await host.field('Time to repeat', 0); await host.click('Listen and repeat');
  await host.ended(); const staleTimer = host.timers.values().next().value;
  assert.equal(staleTimer.delay, 0);
  await host.click('Stop listening'); assert.equal(host.timers.size, 0);
  staleTimer.callback(); await host.settle();
  assert.equal(host.plays.length, 1);
  assert.equal(host.audios[0].onended, null); assert.equal(host.audios[0].onerror, null);
});

for (const action of ['stop', 'close', 'hidden']) test(`${action} releases audio and delayed or stale ended/error callbacks cannot restart it`, async () => {
  const host = practiceHost(); await host.ready(); await host.click('Listen and repeat');
  const audio = host.audios[0]; const ended = audio.onended; const error = audio.onerror;
  await host.ended(); const staleTimer = host.timers.values().next().value;
  if (action === 'stop') await host.click('Stop listening'); else if (action === 'close') await host.close(); else await host.hidden();
  assert.ok(audio.pauses > 0); assert.ok(audio.loads > 0); assert.equal(audio.src, ''); assert.equal(host.timers.size, 0);
  ended(); error(); staleTimer.callback(); await host.settle();
  assert.equal(host.plays.length, 1); assert.equal(host.audios.length, 1);
  assert.doesNotMatch(host.text(), /recording could not play/);
  if (action === 'close') { assert.equal(host.documentEvents.size, 0); assert.equal(host.afterUnmountWrites(), 0); }
  if (action === 'hidden') assert.match(host.text(), /paused while you were away/);
});

test('a rejected play promise shows a retry message and a fresh Listen starts clean audio', async () => {
  const failure = deferred(); const host = practiceHost({ playResults: [failure.promise] }); await host.ready(); await host.click('Listen and repeat');
  failure.reject(new Error('network failed')); await host.settle();
  assert.match(host.text(), /tap Listen to retry/); assert.equal(host.audios[0].src, '');
  await host.click('Listen and repeat');
  assert.equal(host.audios.length, 2); assert.equal(host.plays.length, 2); assert.doesNotMatch(host.text(), /recording could not play/);
});

test('an old rejected play promise cannot stop a newer listening run', async () => {
  const oldPlay = deferred(); const host = practiceHost({ playResults: [oldPlay.promise] }); await host.ready(); await host.click('Listen and repeat');
  await host.click('Stop listening'); await host.click('Listen and repeat');
  oldPlay.reject(new Error('old request')); await host.settle();
  assert.equal(host.audios.length, 2); assert.equal(host.audios[1].pauses, 0);
  assert.equal(host.button('Stop listening').props.disabled, false); assert.doesNotMatch(host.text(), /recording could not play/);
});

test('invalid verse ranges cannot create audio or invoke practice/test navigation', async () => {
  const host = practiceHost(); await host.ready(); await host.field('From verse', 3); await host.field('To verse', 2);
  for (const label of ['Listen and repeat', 'Practise from memory', 'Test me']) {
    assert.equal(host.button(label).props.disabled, true);
    host.button(label).props.onClick(); await host.settle();
  }
  assert.equal(host.audios.length, 0); assert.equal(host.practiceCalls.length, 0); assert.equal(host.testCalls.length, 0);
  assert.match(host.text(), /start before the end/);
});

test('starting practice stops listening and prevents delayed playback from resuming', async () => {
  const navigation = deferred(); const host = practiceHost({ onPractice: () => navigation.promise }); await host.ready(); await host.click('Listen and repeat');
  await host.ended(); const staleTimer = host.timers.values().next().value;
  await host.click('Practise from memory');
  assert.equal(host.practiceCalls.length, 1); assert.equal(host.audios[0].src, ''); assert.equal(host.timers.size, 0);
  staleTimer.callback(); await host.settle(); assert.equal(host.plays.length, 1);
  assert.equal(host.button('Practise from memory').props.disabled, true);
  assert.ok(host.practiceCalls[0][1] instanceof AbortSignal);
  assert.equal(host.practiceCalls[0][1].aborted, false);
  navigation.resolve(); await host.settle();
  assert.equal(host.mounted(), false, 'successful practice closes its sheet');
  assert.equal(host.afterUnmountWrites(), 0);
});

test('successful spot tests consume each selected verse once before refilling the bag', async () => {
  const storageKey = 'hifz-spot-bag-v1:1:1:3'; const storageData = new Map([[storageKey, '[3,1,2]']]);
  for (const verse of [3, 1, 2]) {
    const host = practiceHost({ storageData }); await host.ready(); await host.field('To verse', 3);
    await host.click('Test me');
    assert.deepEqual(JSON.parse(JSON.stringify(host.testCalls.at(-1)[0])), { chapterId: 1, firstVerse: verse, lastVerse: verse });
    assert.equal(host.mounted(), false);
    assert.equal(host.writes.length, 1, 'successful question selection is saved before closing the sheet');
    assert.equal(host.afterUnmountWrites(), 0);
  }
  assert.equal(storageData.get(storageKey), '[]');
  const host = practiceHost({ storageData }); await host.ready(); await host.field('To verse', 3);
  await host.click('Test me');
  assert.ok([1, 2, 3].includes(host.testCalls.at(-1)[0].firstVerse));
  assert.equal(JSON.parse(host.stored.get(storageKey)).length, 2);
});

test('a failed spot-test navigation leaves the question available and permits retry', async () => {
  const host = practiceHost({ onTest: async () => { throw new Error('page unavailable'); } }); await host.ready(); await host.field('To verse', 3);
  const storageKey = 'hifz-spot-bag-v1:1:1:3'; host.stored.set(storageKey, '[2,1,3]');
  await host.click('Test me');
  assert.equal(host.stored.get(storageKey), '[2,1,3]'); assert.match(host.text(), /practice page could not open/);
  assert.equal(host.button('Test me').props.disabled, false);
});

for (const action of ['close', 'hidden']) test(`${action} cancels a pending spot test without consuming its question after late completion`, async () => {
  const navigation = deferred(); const host = practiceHost({ onTest: () => navigation.promise }); await host.ready(); await host.field('To verse', 3);
  const storageKey = 'hifz-spot-bag-v1:1:1:3'; host.stored.set(storageKey, '[2,1,3]');
  await host.click('Test me');
  const signal = host.testCalls[0][1]; assert.ok(signal instanceof AbortSignal); assert.equal(signal.aborted, false);
  if (action === 'close') await host.close(); else await host.hidden();
  assert.equal(signal.aborted, true, 'the parent callback must receive cancellation');
  navigation.resolve(); await host.settle();
  assert.equal(host.stored.get(storageKey), '[2,1,3]', 'a cancelled test must not consume a question');
  assert.equal(host.writes.length, 0);
  if (action === 'close') assert.equal(host.afterUnmountWrites(), 0);
});

test('hiding during practice cancels a late failure and allows a new attempt', async () => {
  const navigation = deferred(); const host = practiceHost({ onPractice: () => navigation.promise }); await host.ready();
  await host.click('Practise from memory'); await host.hidden();
  assert.equal(host.practiceCalls[0][1].aborted, true);
  assert.equal(host.button('Practise from memory').props.disabled, false, 'a cancelled request must not leave practice locked');
  navigation.reject(new Error('late page failure')); await host.settle();
  assert.doesNotMatch(host.text(), /practice page could not open/);
});

test('unmounting an inactive practice sheet aborts its parent request and ignores a late error', async () => {
  const navigation = deferred(); const host = practiceHost({ onPractice: () => navigation.promise }); await host.ready();
  await host.click('Practise from memory'); host.unmount();
  assert.equal(host.practiceCalls[0][1].aborted, true);
  assert.equal(host.documentEvents.size, 0);
  navigation.reject(new Error('inactive page')); await host.settle();
  assert.equal(host.afterUnmountWrites(), 0);
});

test('an old cancelled test cannot close, unlock or consume the question of a newer pending attempt', async () => {
  const old = deferred(); const current = deferred(); let attempt = 0;
  const host = practiceHost({ onTest: () => ++attempt === 1 ? old.promise : current.promise }); await host.ready(); await host.field('To verse', 3);
  const storageKey = 'hifz-spot-bag-v1:1:1:3'; host.stored.set(storageKey, '[2,1,3]');
  await host.click('Test me'); await host.hidden(); await host.hidden(false); await host.click('Test me');
  old.resolve(); await host.settle();
  assert.equal(host.mounted(), true);
  assert.equal(host.button('Test me').props.disabled, true);
  assert.equal(host.writes.length, 0);
  assert.equal(host.testCalls[0][1].aborted, true);
  assert.equal(host.testCalls[1][1].aborted, false);
  current.resolve(); await host.settle();
  assert.equal(host.mounted(), false);
  assert.equal(host.stored.get(storageKey), '[1,3]');
  assert.equal(host.writes.length, 1);
  assert.equal(host.afterUnmountWrites(), 0);
});

test('a saved unsupported voice stays visible and cannot silently play a replacement', async () => {
  const host = practiceHost({ preferences: { reciter: 'Yasser Al-Dosari', speed: 1.75 } });
  await host.ready();
  assert.match(host.text(), /Yasser Al-Dosari — unavailable/);
  assert.match(host.text(), /Choose an available voice to listen/);
  assert.equal(host.button('Listen and repeat').props.disabled, true);
  host.button('Listen and repeat').props.onClick(); await host.settle();
  assert.equal(host.audios.length, 0);
  assert.deepEqual(host.preferenceChanges, [], 'opening the sheet must preserve the saved preference');
  assert.equal(host.button('Practise from memory').props.disabled, false, 'voice choice must not block independent memory practice');
  await host.field('Voice', 'Mishari Al-Afasy');
  await host.click('Listen and repeat');
  assert.equal(host.plays.length, 1);
  assert.equal(host.plays[0].src, 'https://verses.test/001001.mp3', 'reciters with word segments play the matching recording');
  assert.equal(host.plays[0].speed, 1.75, 'the speed already offered in Settings must be honored');
});

test('every catalog voice and speed can be played unchanged from saved settings', async () => {
  for (const reciter of practiceTools.practiceReciters) {
    for (const speed of practiceTools.practiceSpeeds) {
      const host = practiceHost({ preferences: { reciter: reciter.name, speed } }); await host.ready();
      await host.click('Listen and repeat');
      assert.equal(host.plays[0].src, reciter.name === 'Mishari Al-Afasy' ? 'https://verses.test/001001.mp3' : practiceTools.recitationAudioUrl(1, 1, reciter.name));
      assert.equal(host.plays[0].speed, speed);
      assert.deepEqual(host.preferenceChanges, []);
      host.unmount();
    }
  }
});

test('an unsupported saved speed requires a choice instead of silently playing at 1x', async () => {
  const host = practiceHost({ preferences: { speed: 2 } }); await host.ready();
  assert.equal(host.button('Listen and repeat').props.disabled, true);
  assert.match(host.text(), /2× — unavailable/);
  host.button('Listen and repeat').props.onClick(); await host.settle();
  assert.equal(host.audios.length, 0);
  await host.field('Reading speed', 1.25); await host.click('Listen and repeat');
  assert.equal(host.plays[0].speed, 1.25);
});

test('a reciter with word segments reports the spoken word for highlighting', async () => {
  const host = practiceHost({ preferences: { reciter: 'Mishari Al-Afasy' } });
  await host.ready();
  await host.click('Listen and repeat');
  const audio = host.audios.at(-1);
  assert.equal(audio.src, 'https://verses.test/001001.mp3');
  audio.currentTime = 1.2;
  audio.ontimeupdate?.();
  assert.equal(host.listeningWords.at(-1), '1:1:2');
  audio.currentTime = 0.4;
  audio.ontimeupdate?.();
  assert.deepEqual(host.listeningWords.at(-1), '1:1:1');
  await host.click('Stop listening');
  assert.equal(host.listeningWords.at(-1), null, 'stopping clears the highlight');
});

test('listening holds the last word through a segment gap and uses frame updates between timeupdate events', async () => {
  const h=practiceHost({preferences:{reciter:'Mishari Al-Afasy'}});await h.ready();await h.click('Listen and repeat');
  const audio=h.audios[0];audio.currentTime=.5;audio.ontimeupdate();assert.equal(h.listeningWords.at(-1),'1:1:1');
  audio.currentTime=.95;audio.ontimeupdate();assert.equal(h.listeningWords.at(-1),'1:1:1');
  audio.currentTime=1.2;
  for(const [id,callback] of [...h.frames]){h.frames.delete(id);callback();}
  assert.equal(h.listeningWords.at(-1),'1:1:2');await h.close();assert.equal(h.frames.size,0);
});

test('surah playback seeks each verse and a duplicate ended callback advances the queue only once', async () => {
  const h=practiceHost({preferences:{reciter:'Mishari Al-Afasy'}});h.segmentPack.ayahs['1:1']={url:'surah.mp3',startMs:10000,endMs:12000,segments:[[1,10000,11000],[2,11000,12000]]};
  h.segmentPack.ayahs['1:2']={url:'surah.mp3',startMs:12000,endMs:15000,segments:[]};
  await h.ready();await h.field('To verse',2);await h.field('Each verse',1);await h.click('Listen and repeat');
  const audio=h.audios[0];assert.equal(audio.currentTime,10);const ended=audio.onended;
  audio.currentTime=12;audio.ontimeupdate();ended();await h.settle();assert.equal(h.timers.size,1);
  await h.fireNextTimer();assert.equal(audio.currentTime,12);assert.equal(h.plays.length,2);
  audio.currentTime=15;audio.ontimeupdate();await h.settle();assert.equal(h.timers.size,0);assert.match(h.text(),/Listening complete/);
});

test('untimed recordings reveal a whole verse preview instead of inventing word positions', async () => {
  const h=practiceHost({preferences:{reciter:'Mahmoud Husary (Mujawwad)'}});await h.ready();await h.click('Listen and repeat');
  assert.match(h.text(),/Word highlighting is unavailable/);
  assert.equal(h.listeningVerses.at(-1),'1:1');assert.equal(h.listeningWords.at(-1),null);
  await h.close();
});
