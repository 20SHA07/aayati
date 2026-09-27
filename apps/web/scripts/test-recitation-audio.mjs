import assert from 'node:assert/strict';
import { PcmResampler } from '../public/audio/pcm-resampler.js';

for (const inputRate of [16000, 44100, 48000, 96000]) {
  const convert = new PcmResampler(inputRate);
  const output = [];
  const seconds = 17;
  for (let offset = 0; offset < inputRate * seconds; offset += 128) {
    const block = new Float32Array(Math.min(128, inputRate * seconds - offset)).fill(.25);
    convert.push(block, (samples) => output.push(...samples));
  }
  convert.flush((samples) => output.push(...samples));
  assert.equal(output.length, 16000 * seconds, `${inputRate}: no sample drift across render quanta`);
  assert(output.every((sample) => Math.abs(sample - .25) < 1e-6), `${inputRate}: preserve input level`);
}
const silence = new PcmResampler(48000);
const silenceOut = [];
silence.push(new Float32Array(48000), (samples) => silenceOut.push(...samples));
silence.flush((samples) => silenceOut.push(...samples));
assert.equal(silenceOut.length, 16000);
assert(silenceOut.every((value) => value === 0));
const invalid = new PcmResampler(16000);
invalid.push(Float32Array.from([NaN, Infinity, -.5]), () => {});
invalid.flush((samples) => assert.deepEqual([...samples], [0, 0, -.5]));
assert.throws(() => new PcmResampler(8000), /Unsupported/);
const transferred = new PcmResampler(48000);
const transfers = [];
const transfer = (samples) => transfers.push(structuredClone(samples, { transfer: [samples.buffer] }));
transferred.push(new Float32Array(48000 * 3).fill(.5), transfer);
transferred.flush(transfer);
assert.equal(transfers.reduce((sum, samples) => sum + samples.length, 0), 16000 * 3, 'Keep emitting after AudioWorklet transfers and detaches each PCM buffer');
assert(transfers.every((samples) => samples.every((value) => value === .5)));

console.log('Audio conversion passed: 16/44.1/48/96 kHz, long-session continuity, silence, finite samples.');

