// Run: node --experimental-strip-types --test scripts/test-recitation-diagnostics.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { RecitationDiagnosticsRecorder, encodeWav, DIAGNOSTIC_MAX_SECONDS } from '../app/recitation-diagnostics.ts';

test('begin resets previous data and event times are relative to it', () => {
  const recorder = new RecitationDiagnosticsRecorder();
  recorder.begin({ sessionId: 'first' }, 1000);
  recorder.event('old');
  recorder.begin({ sessionId: 'second' }, 5000);
  assert.equal(recorder.eventCount, 0);
  assert.equal(recorder.seconds, 0);
  recorder.event('a', { value: 1 }, 5250);
  recorder.event('b', undefined, 5000);
  const events = JSON.parse(recorder.exportJson()).events;
  assert.equal(events.length, 2);
  assert.equal(events[0].t, 250);
  assert.equal(events[0].kind, 'a');
  assert.equal(events[0].value, 1);
  assert.equal(events[1].t, 0);
});

test('addPcm converts to clamped Int16 and seconds counts kept samples', () => {
  const recorder = new RecitationDiagnosticsRecorder();
  recorder.begin({}, 0);
  recorder.addPcm(Float32Array.from([1.5, -2, 0.5, 0, -0.25]));
  assert.equal(recorder.seconds, 5 / 16000);
  const wav = recorder.exportWav();
  const view = new DataView(wav.buffer);
  const pcm = [0, 1, 2, 3, 4].map((i) => view.getInt16(44 + i * 2, true));
  assert.deepEqual(pcm, [32767, -32768, 16384, 0, -8192]);
});

test('audio beyond the cap is dropped but counted and events continue', () => {
  const recorder = new RecitationDiagnosticsRecorder();
  recorder.begin({}, 0);
  recorder.addPcm(new Float32Array(DIAGNOSTIC_MAX_SECONDS * 16000).fill(0.1));
  recorder.addPcm(new Float32Array(3200).fill(0.2));
  assert.equal(recorder.seconds, DIAGNOSTIC_MAX_SECONDS);
  recorder.event('still-counted');
  const parsed = JSON.parse(recorder.exportJson());
  assert.equal(parsed.audio.droppedSamples, 3200);
  assert.equal(parsed.audio.samples, DIAGNOSTIC_MAX_SECONDS * 16000);
  assert.equal(parsed.events.at(-1).kind, 'still-counted');
  recorder.finish();
  recorder.addPcm(new Float32Array(160).fill(0.5));
  assert.equal(JSON.parse(recorder.exportJson()).audio.samples, DIAGNOSTIC_MAX_SECONDS * 16000);
});

test('encodeWav writes a valid 16 kHz mono PCM16 RIFF header', () => {
  const wav = encodeWav(new Int16Array(1600), 16000);
  assert.equal(wav.length, 44 + 3200);
  const ascii = (offset, length) => String.fromCharCode(...wav.subarray(offset, offset + length));
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(ascii(36, 4), 'data');
  const view = new DataView(wav.buffer);
  assert.equal(view.getUint32(4, true), 36 + 3200);
  assert.equal(view.getUint32(16, true), 16);
  assert.equal(view.getUint16(20, true), 1);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(28, true), 32000);
  assert.equal(view.getUint16(32, true), 2);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 3200);
});

test('exportJson shape, merged meta, and finish semantics', () => {
  const recorder = new RecitationDiagnosticsRecorder();
  assert.equal(recorder.active, false);
  assert.equal(recorder.exportWav(), null);
  recorder.event('ignored-before-begin');
  recorder.begin({ baseName: 'x', sessionId: 's' }, 0);
  recorder.setMeta({ packVersion: 'pack-1' });
  recorder.addPcm(new Float32Array(16000).fill(0.01));
  recorder.finish(2000);
  assert.equal(recorder.active, false);
  assert.equal(recorder.hasData, true);
  recorder.event('after-finish');
  const parsed = JSON.parse(recorder.exportJson());
  assert.equal(parsed.version, 1);
  assert.equal(parsed.meta.sessionId, 's');
  assert.equal(parsed.meta.packVersion, 'pack-1');
  assert.equal(parsed.meta.recordedMs, 2000);
  assert.equal(parsed.audio.sampleRate, 16000);
  assert.equal(parsed.audio.seconds, 1);
  assert.equal(parsed.audio.wavFileName, 'x.wav');
  assert.deepEqual(parsed.events.map((event) => event.kind), ['after-finish']);
});
