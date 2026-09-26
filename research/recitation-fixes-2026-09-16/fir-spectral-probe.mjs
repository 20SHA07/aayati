import assert from 'node:assert/strict';
import { PcmResampler } from './pcm-resampler-fir-candidate.js';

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

function convert(samples, rate, blockSize = 128) {
  const resampler = new PcmResampler(rate), chunks = [];
  const emit = data => chunks.push(data);
  for (let offset = 0; offset < samples.length; offset += blockSize) resampler.push(samples.subarray(offset, offset + blockSize), emit);
  resampler.flush(emit);
  const output = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let offset = 0; for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}
const spectral = [];
for (const rate of [44100, 48000, 96000]) {
  for (const frequency of [1000, 6000, 8500, 10000, 14000]) {
    const input = Float32Array.from({ length: rate }, (_, index) => Math.sin(2 * Math.PI * frequency * index / rate));
    const output = convert(input, rate).subarray(160, 15840); // Exclude finite-recording edge padding.
    const rms = Math.sqrt(output.reduce((sum, value) => sum + value * value, 0) / output.length);
    const attenuationDb = 20 * Math.log10(rms / Math.SQRT1_2);
    spectral.push({ rate, frequency, attenuationDb: Number(attenuationDb.toFixed(2)) });
    if (frequency <= 6000) assert.ok(Math.abs(attenuationDb) < 0.15, `${rate}/${frequency}: preserve the voice passband (${attenuationDb} dB)`);
    else assert.ok(attenuationDb < -60, `${rate}/${frequency}: reject aliased high-frequency sound (${attenuationDb} dB)`);
  }
  const input = Float32Array.from({ length: rate + 87 }, (_, index) => 0.2 * Math.sin(index * 0.21) + 0.01 * Math.cos(index * 1.27));
  const fragmented = convert(input, rate, 37), whole = convert(input, rate, input.length);
  assert.deepEqual(fragmented, whole, `${rate}: render-quantum boundaries do not change any output sample`);
  assert.equal(whole.length, Math.floor(input.length * 16000 / rate));
  const tail = new Float32Array(rate); tail[tail.length - 1] = 1;
  assert.ok(convert(tail, rate).at(-1) !== 0, `${rate}: flushing includes the final captured sample`);
}
const drained = new PcmResampler(48000);
let drainCount = 0;
drained.push(new Float32Array(4800), samples => { drainCount += samples.length; });
drained.flush(samples => { drainCount += samples.length; });
drained.flush(() => assert.fail('A second flush must not replay samples'));
assert.equal(drainCount, 1600);
assert.throws(() => drained.push(new Float32Array(1), () => {}), /already been flushed/);
console.log('Audio conversion passed: 16/44.1/48/96 kHz, continuity, tail drain, bounded buffers, silence, finite samples and spectral rejection.');
console.log(JSON.stringify(spectral));
