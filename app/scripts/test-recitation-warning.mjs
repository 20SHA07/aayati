import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(readFileSync(new URL('../app/use-recitation-warning.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const tick = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };

function audioContext({ delayed = false, rejected = false } = {}) {
  const tones = [];
  const gains = [];
  let resolveResume;
  let rejectResume;
  const context = {
    state: 'suspended', currentTime: 1, destination: {}, resumeCalls: 0, closeCalls: 0,
    resume() {
      this.resumeCalls++;
      return new Promise((resolve, reject) => {
        resolveResume = () => { this.state = 'running'; resolve(); };
        rejectResume = () => reject(new Error('Autoplay rejected'));
        if (rejected) rejectResume();
        else if (!delayed) resolveResume();
      });
    },
    close() { this.closeCalls++; this.state = 'closed'; return Promise.resolve(); },
    createOscillator() {
      const tone = {
        frequency: { setValueAtTime(value, time) { tone.frequencyValue = value; tone.frequencyTime = time; } },
        onended: null, starts: [], stops: [], disconnected: false,
        connect(target) { this.target = target; },
        disconnect() { this.disconnected = true; },
        start(time) { this.starts.push(time); },
        stop(time) { this.stops.push(time); },
      };
      tones.push(tone);
      return tone;
    },
    createGain() {
      const gain = {
        events: [], disconnected: false,
        gain: {
          setValueAtTime(value, time) { gain.events.push(['set', value, time]); },
          exponentialRampToValueAtTime(value, time) { gain.events.push(['ramp', value, time]); },
          cancelScheduledValues(time) { gain.events.push(['cancel', time]); },
        },
        connect(target) { this.target = target; },
        disconnect() { this.disconnected = true; },
      };
      gains.push(gain);
      return gain;
    },
  };
  return { context, tones, gains, resolve: () => resolveResume(), reject: () => rejectResume() };
}

function moduleExports(globals = {}, react = {}) {
  const exports = {};
  vm.runInNewContext(source, { ...globals, exports, require: (name) => { assert.equal(name, 'react'); return react; } });
  return exports;
}

function playerFor(audio, readEffect = () => 'Bounce') {
  const { RecitationWarningPlayer } = moduleExports();
  return new RecitationWarningPlayer(() => audio.context, readEffect);
}

test('start prepares output synchronously; notification uses two quiet notes with bounded duration', async () => {
  const audio = audioContext();
  const player = playerFor(audio);
  player.prepare();
  assert.equal(audio.context.resumeCalls, 1, 'resume must happen inside the start gesture');
  assert.equal(audio.tones.length, 0, 'preparing must be silent');
  player.notify('2:30:18');
  await tick();
  assert.equal(audio.tones.length, 2);
  assert.deepEqual(audio.tones.map((tone) => tone.frequencyValue), [660, 510]);
  for (const [index, tone] of audio.tones.entries()) {
    assert.equal(tone.target, audio.gains[index]);
    assert.equal(audio.gains[index].target, audio.context.destination);
    assert.ok(tone.stops[0] - audio.context.currentTime <= 0.27);
    assert.ok(audio.gains[index].events.filter(([kind]) => kind === 'ramp').every(([, volume]) => volume <= 0.035));
  }
});

test('one unresolved word sounds once, including while audio resume is pending', async () => {
  const audio = audioContext({ delayed: true });
  const player = playerFor(audio);
  player.prepare();
  player.notify('2:30:18');
  player.notify('2:30:18');
  assert.equal(audio.tones.length, 0);
  audio.resolve();
  await tick();
  player.notify('2:30:18');
  await tick();
  assert.equal(audio.tones.length, 2);
  assert.equal(audio.context.resumeCalls, 1, 'a recognition result must not request autoplay activation');
});

test('correcting the word cancels a queued warning before resume and allows a later new miss', async () => {
  const audio = audioContext({ delayed: true });
  const player = playerFor(audio);
  player.prepare();
  player.notify('2:30:18');
  player.clear();
  audio.resolve();
  await tick();
  assert.equal(audio.tones.length, 0);
  player.notify('2:30:19');
  await tick();
  assert.equal(audio.tones.length, 2);
});

test('only the current unresolved key may sound after asynchronous resume', async () => {
  const audio = audioContext({ delayed: true });
  const player = playerFor(audio);
  player.prepare();
  player.notify('2:30:18');
  player.notify('2:30:19');
  audio.resolve();
  await tick();
  assert.equal(audio.tones.length, 2);
});

test('stop prevents late warnings and explicit restart resets deduplication', async () => {
  const audio = audioContext({ delayed: true });
  const restartedAudio = audioContext();
  let created = 0;
  const { RecitationWarningPlayer } = moduleExports();
  const player = new RecitationWarningPlayer(() => (++created === 1 ? audio : restartedAudio).context, () => 'Bounce');
  player.prepare();
  player.notify('2:30:18');
  player.stop();
  assert.equal(audio.context.closeCalls, 1, 'normal stop releases the output context');
  audio.resolve();
  await tick();
  player.notify('2:30:18');
  await tick();
  assert.equal(audio.tones.length, 0);
  player.prepare();
  assert.equal(created, 2, 'restart creates fresh gesture-activated output');
  assert.equal(restartedAudio.context.resumeCalls, 1);
  player.notify('2:30:18');
  await tick();
  assert.equal(audio.tones.length, 0, 'retired context must remain silent');
  assert.equal(restartedAudio.tones.length, 2);
});

test('muting or leaving the reader cancels queued sounds without opening new audio', async () => {
  for (const [enabled, active] of [[false, true], [true, false]]) {
    const audio = audioContext({ delayed: true });
    const player = playerFor(audio);
    player.prepare();
    player.notify('2:30:18');
    player.configure(enabled, active);
    audio.resolve();
    await tick();
    assert.equal(audio.tones.length, 0);
    player.prepare();
    player.notify('2:30:19');
    await tick();
    assert.equal(audio.tones.length, 0);
    assert.equal(audio.context.resumeCalls, 1);
  }
});

test('stop immediately silences and disconnects notes already scheduled', async () => {
  const audio = audioContext();
  const player = playerFor(audio);
  player.prepare();
  player.notify('2:30:18');
  await tick();
  player.stop();
  assert.equal(audio.context.closeCalls, 1);
  assert.ok(audio.tones.every((tone) => tone.disconnected && tone.stops.length === 2 && tone.onended === null));
  assert.ok(audio.gains.every((gain) => gain.disconnected && gain.events.some(([kind, value]) => kind === 'set' && value === 0)));
});

test('close retires pending audio and releases the context once', async () => {
  const audio = audioContext({ delayed: true });
  const player = playerFor(audio);
  player.prepare();
  player.notify('2:30:18');
  player.close();
  player.close();
  audio.resolve();
  await tick();
  assert.equal(audio.tones.length, 0);
  assert.equal(audio.context.closeCalls, 1);
});

test('autoplay rejection and unavailable audio remain silent without failing recitation', async () => {
  const audio = audioContext({ rejected: true });
  const player = playerFor(audio);
  player.prepare();
  player.notify('2:30:18');
  await tick();
  assert.equal(audio.tones.length, 0);
  const { RecitationWarningPlayer } = moduleExports();
  for (const make of [() => null, () => { throw new Error('No audio'); }]) {
    const unsupported = new RecitationWarningPlayer(make);
    assert.doesNotThrow(() => { unsupported.prepare(); unsupported.notify('2:30:18'); unsupported.close(); });
  }
});

test('the effect choice is read at start and changes the actual warning notes', async () => {
  const audio = audioContext();
  const restartedAudio = audioContext();
  let effect = 'Soft';
  let reads = 0;
  let created = 0;
  const { RecitationWarningPlayer } = moduleExports();
  const player = new RecitationWarningPlayer(() => (++created === 1 ? audio : restartedAudio).context, () => { reads++; return effect; });
  player.prepare();
  player.notify('2:30:18');
  await tick();
  assert.deepEqual(audio.tones.map((tone) => tone.frequencyValue), [440, 349]);
  effect = 'Chime';
  player.clear();
  player.notify('2:30:19');
  await tick();
  assert.equal(reads, 1, 'the recognition path must not read storage');
  player.prepare();
  player.notify('2:30:18');
  await tick();
  assert.deepEqual(restartedAudio.tones.map((tone) => tone.frequencyValue), [784, 1046]);
  assert.equal(audio.context.closeCalls, 1);
  assert.equal(reads, 2);
});

test('settings preview uses the same cue and releases its context on completion', async () => {
  const audio = audioContext();
  function AudioContext() { return audio.context; }
  const { previewRecitationWarning } = moduleExports({ AudioContext, window: { AudioContext } });
  previewRecitationWarning('Soft');
  assert.equal(audio.context.resumeCalls, 1);
  await tick();
  assert.deepEqual(audio.tones.map((tone) => tone.frequencyValue), [440, 349]);
  audio.tones.forEach((tone) => tone.onended());
  assert.equal(audio.context.closeCalls, 1);
});

test('hook cleanup closes prepared audio and invalidates pending notification', async () => {
  const audio = audioContext({ delayed: true });
  function AudioContext() { return audio.context; }
  const cleanup = [];
  const react = {
    useRef: (value) => ({ current: value }),
    useCallback: (callback) => callback,
    useLayoutEffect: (callback) => { const result = callback(); if (result) cleanup.push(result); },
  };
  const { useRecitationWarning } = moduleExports({ AudioContext, window: { AudioContext }, localStorage: { getItem: () => 'Bounce' } }, react);
  const warning = useRecitationWarning(true);
  warning.prepare();
  warning.notify('2:30:18');
  cleanup.forEach((run) => run());
  audio.resolve();
  await tick();
  assert.equal(audio.tones.length, 0);
  assert.equal(audio.context.closeCalls, 1);
});
