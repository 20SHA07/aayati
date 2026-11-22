// Word-audio playback windows: segment lookup, clip padding, whole-ayah
// fallback for reciters without segments, and "play from this word". Runs the
// real hook module in a VM with a fake Audio element; no real sound is played.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as practiceTools from '../app/practice-tools.ts';

const source = (name) => ts.transpileModule(readFileSync(new URL(name, import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

const pack = {
  audioBase: 'https://audio.example/',
  ayahs: { '1:1': { url: '001001.mp3', segments: [[1, 0, 900], [2, 1000, 1600], [3, 1700, 2500], [4, 2600, 3100]] } },
};

function fakeAudio(events) {
  const audio = {
    src: '', currentTime: 0, playbackRate: 1, readyState: 1, muted: false,
    onloadedmetadata: null, ontimeupdate: null, onended: null, onerror: null,
    async play() { events.push(['play', this.src]); },
    pause() { events.push(['pause']); },
    removeAttribute(name) { if (name === 'src') this.src = ''; },
    load() {},
  };
  return audio;
}

function loadModule() {
  const events = [];
  const audios = [];
  const slots = [];
  let fetchOverride = null;
  const frames = new Map(); let frame = 0;
  const controller = {};
  let cursor = 0;
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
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
    useEffect() {},
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useState(value) { const index = cursor++; if (!slots[index]) slots[index] = { value }; return [slots[index].value, () => {}]; },
  };
  const sandbox = {
    exports: {},
    require(name) {
      if (name === './audio-playback') return controller;
      if (name === 'react') return react;
      if (name === './practice-tools') return practiceTools;
      throw new Error(`Unexpected dependency: ${name}`);
    },
    fetch: async (path) => fetchOverride ? fetchOverride(path) : path === '/recitation-segments/alafasy.json'
      ? { ok: true, json: async () => pack }
      : { ok: false, json: async () => ({}) },
    URL,
    requestAnimationFrame: callback => {frames.set(++frame, callback);return frame;},
    cancelAnimationFrame: id => frames.delete(id),
  };
  vm.runInNewContext(source('../app/audio-playback.ts'), { ...sandbox, exports: controller });
  vm.runInNewContext(source('../app/use-word-audio.ts'), sandbox);
  const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  // Simulates one component instance re-rendering with different args.
  const render = (...args) => { cursor = 0; return sandbox.exports.useWordAudio(...args); };
  return { api: sandbox.exports, events, flush, render, createAudio: () => { const audio = fakeAudio(events); audios.push(audio); return audio; }, audios, controller, frames, setFetch: value => {fetchOverride = value;} };
}

test('wordWindow pads the segment by 100 ms on both sides', () => {
  const { api } = loadModule();
  const ayah = pack.ayahs['1:1'];
  const window = api.wordWindow(ayah, 2); // vm-realm object: compare fields, not identity
  assert.equal(window.startSeconds, 0.9);
  assert.equal(window.endSeconds, 1.7);
  assert.equal(api.wordWindow(ayah, 99), null);
  assert.equal(api.wordWindow(undefined, 1), null);
});

test('wordPositionAt reports the segment containing the playback position', () => {
  const { api } = loadModule();
  const ayah = pack.ayahs['1:1'];
  assert.equal(api.wordPositionAt(ayah, 0), 1);
  assert.equal(api.wordPositionAt(ayah, 1050), 2);
  assert.equal(api.wordPositionAt(ayah, 1699), null);
  assert.equal(api.wordPositionAt(ayah, 9999), null);
});

test('a word clip seeks to the padded start and stops at the padded end', async () => {
  const { api, events, flush, createAudio, audios } = loadModule();
  const audio = api.useWordAudio('Mishari Al-Afasy', createAudio);
  assert.equal(audio.hasSegments, true);
  const done = audio.play({ chapterId: 1, verseId: 1, position: 2 });
  await flush();
  const element = audios[0];
  assert.equal(element.src, 'https://audio.example/001001.mp3');
  element.onloadedmetadata?.();
  assert.equal(element.currentTime, 0.9, 'playback starts 100 ms before the segment');
  element.currentTime = 1.69; element.ontimeupdate?.();
  element.currentTime = 1.71; element.ontimeupdate?.();
  await done;
  assert.deepEqual(events.at(-1), ['pause'], 'playback stops at the padded end');
});

test('a reciter without segments falls back to the whole-ayah recording', async () => {
  const { api, flush, createAudio, audios } = loadModule();
  const audio = api.useWordAudio('Mahmoud Husary (Mujawwad)', createAudio);
  assert.equal(audio.hasSegments, false);
  const done = audio.play({ chapterId: 2, verseId: 255, position: 3 });
  await flush();
  const element = audios[0];
  assert.equal(element.src, 'https://everyayah.com/data/Husary_128kbps_Mujawwad/002255.mp3');
  element.onended?.();
  await done;
});

test('useWordAudio returns a stable object across renders of the same reciter', () => {
  const { render, createAudio } = loadModule();
  const first = render('Mishari Al-Afasy', createAudio);
  const second = render('Mishari Al-Afasy', createAudio);
  assert.ok(Object.is(first, second), 'same reciter reuses the memoized object');
  const other = render('Mahmoud Husary (Murattal)', createAudio);
  assert.ok(!Object.is(second, other), 'a different reciter yields a new object');
});

test('play-from-word starts at the segment and plays to the end of the ayah', async () => {
  const { api, flush, createAudio, audios } = loadModule();
  const audio = api.useWordAudio('Mishari Al-Afasy', createAudio);
  const done = audio.play({ chapterId: 1, verseId: 1, position: 2, from: true });
  await flush();
  const element = audios[0];
  element.onloadedmetadata?.();
  assert.equal(element.currentTime, 0.9);
  element.currentTime = 5.0; element.ontimeupdate?.(); // no early clip stop in `from` mode
  element.onended?.();
  await done;
});

test('reciter lists merge catalog entries that re-serve a built-in reciter', () => {
  const { api } = loadModule();
  const catalog = {
    version: 1,
    reciters: [
      { slug: 'husary', name: 'Mahmoud Khalil Al-Husary', style: null, audioKind: 'ayah', hasSegments: true, source: '' },
      { slug: 'alafasy', name: 'Mishari Rashid Alafasy', style: null, audioKind: 'ayah', hasSegments: true, source: '' },
      { slug: 'alafasy-tarteel', name: 'Mishari Rashid Alafasy (Tarteel)', style: 'murattal', audioKind: 'surah', hasSegments: true, source: '' },
      { slug: 'sudais', name: 'Abdur-Rahman as-Sudais', style: 'murattal', audioKind: 'ayah', hasSegments: true, source: '102' },
    ],
  };
  const names = api.reciterNames(catalog);
  assert.ok(!names.includes('Mahmoud Khalil Al-Husary'), 'catalog alias merges into the built-in reciter');
  assert.ok(!names.includes('Mishari Rashid Alafasy'), 'catalog alias merges into the built-in reciter');
  assert.ok(names.includes('Mahmoud Husary (Murattal)'), 'built-in name remains the picker label');
  assert.ok(names.includes('Mishari Al-Afasy'), 'built-in name remains the picker label');
  assert.ok(names.includes('Mishari Rashid Alafasy (Tarteel)'), 'a different recording keeps its own entry');
  assert.ok(names.includes('Abdur-Rahman as-Sudais'), 'new catalog reciters still appear');
  const resolved = api.resolveSegmentReciter('Mishari Al-Afasy', catalog); // vm-realm object: compare fields
  assert.equal(resolved.slug, 'alafasy', 'stored preference still resolves to its pack');
  assert.equal(api.isKnownReciter('Mishari Al-Afasy', catalog), true);
});

test('play-from-word does not finish at the end of the individual word', async () => {
  const h=loadModule(), api=h.render('Mishari Al-Afasy',h.createAudio);
  let completed=false;const done=api.play({chapterId:1,verseId:1,position:2,from:true}).then(value=>{completed=value;});
  await h.flush();const element=h.audios[0];element.currentTime=1.8;element.ontimeupdate?.();await h.flush();
  assert.equal(completed,false);assert.ok(element.onended,'The rest of the verse must still be playable');
  element.onended();await done;assert.equal(completed,true);
});

test('stop settles active playback and cancels a segment request that resolves late', async () => {
  const h=loadModule();let release;
  h.setFetch(()=>new Promise(resolve=>{release=resolve;}));
  const api=h.render('Mishari Al-Afasy',h.createAudio);
  const pending=api.play({chapterId:1,verseId:1,position:2});api.stop();
  release({ok:true,json:async()=>pack});assert.equal(await pending,false);assert.equal(h.audios.length,0);
  const active=api.play({chapterId:1,verseId:1,position:2});await h.flush();api.stop();
  assert.equal(await active,false);assert.equal(h.frames.size,0);
});

test('late callbacks from a cancelled clip cannot stop or seek the replacement', async () => {
  const h=loadModule(),api=h.render('Mishari Al-Afasy',h.createAudio);
  const old=api.play({chapterId:1,verseId:1,position:1});await h.flush();
  const staleEnd=h.audios[0].onended,staleMetadata=h.audios[0].onloadedmetadata;
  const current=api.play({chapterId:1,verseId:1,position:2});await h.flush();assert.equal(await old,false);
  staleEnd();staleMetadata();assert.equal(h.audios[1].currentTime,.9);assert.ok(h.audios[1].onended);
  h.audios[1].onended();assert.equal(await current,true);
});

test('surah clip ignores old media time until metadata and seek complete, then stops on a frame', async () => {
  const h=loadModule(),audio=h.createAudio();audio.readyState=0;audio.currentTime=200;audio.seeking=true;
  let times=[];const clip=h.controller.startAudioPlayback(audio,{url:'surah.mp3',startSeconds:10,endSeconds:12,rate:.75,onTime:value=>times.push(value)});
  audio.ontimeupdate();assert.equal(audio.muted,true);assert.deepEqual(times,[]);
  audio.onloadedmetadata();audio.ontimeupdate();assert.ok(audio.onended);assert.deepEqual(times,[]);
  audio.seeking=false;audio.onseeked();assert.equal(audio.muted,false);assert.deepEqual(times,[10]);
  audio.currentTime=12;const frame=h.frames.values().next().value;frame();
  assert.equal(await clip.completion,true);assert.equal(audio.onloadedmetadata,null);
});

test('word padding stays inside surah ayah bounds and missing from-word timings use the ayah start', async () => {
  const h=loadModule();const ayah={url:'surah.mp3',startMs:10000,endMs:12000,segments:[[1,10000,11000],[2,11000,12000]]};
  assert.equal(h.api.wordWindow(ayah,1).startSeconds,10);assert.equal(h.api.wordWindow(ayah,2).endSeconds,12);
  h.setFetch(async()=>({ok:true,json:async()=>({audioBase:'https://audio.example/',ayahs:{'1:1':ayah}})}));
  const api=h.render('Mishari Al-Afasy',h.createAudio);const done=api.play({chapterId:1,verseId:1,position:99,from:true});await h.flush();
  assert.equal(h.audios[0].currentTime,10);api.stop();assert.equal(await done,false);
});

test('protocol-relative pack urls resolve to their own host, plain ones join the audio base', async () => {
  const h = loadModule();
  h.setFetch(async () => ({ ok: true, json: async () => ({ audioBase: 'https://verses.quran.com/', ayahs: {
    '1:1': { url: '//mirrors.quranicaudio.com/everyayah/Husary_64kbps/001001.mp3', segments: [[1, 0, 500]] },
    '1:2': { url: 'Alafasy/mp3/001002.mp3', segments: [[1, 0, 500]] },
  } }) }));
  assert.equal((await h.api.resolveAyahAudio('Mishari Al-Afasy', 1, 1, null)).url, 'https://mirrors.quranicaudio.com/everyayah/Husary_64kbps/001001.mp3');
  assert.equal((await h.api.resolveAyahAudio('Mishari Al-Afasy', 1, 2, null)).url, 'https://verses.quran.com/Alafasy/mp3/001002.mp3');
});
