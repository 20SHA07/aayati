// Controlled rate-conversion fixtures from existing attributed recordings.
// This does not simulate a physical microphone or establish population accuracy.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PcmResampler } from './pcm-resampler-fir-candidate.js';
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../app');
const output = path.resolve(process.argv[2] || path.join(app, '../research/recitation-fixes-2026-09-16/resampler-fixtures'));
mkdirSync(output, { recursive: true });
function readWav(filename) {
  const bytes = readFileSync(filename);
  assert.equal(bytes.readUInt32LE(24), 16000); assert.equal(bytes.readUInt16LE(22), 1); assert.equal(bytes.readUInt16LE(34), 16);
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const length = bytes.readUInt32LE(offset + 4);
    if (bytes.toString('ascii', offset, offset + 4) === 'data') return Float32Array.from({ length: length / 2 }, (_, i) => bytes.readInt16LE(offset + 8 + i * 2) / 32768);
    offset += 8 + length + length % 2;
  }
  throw new Error('Missing PCM data');
}
function wav(samples) {
  const data = Buffer.alloc(44 + samples.length * 2);
  data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(16000, 24); data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((value, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2));
  return data;
}
const scenarios = [
  { id: 'fatihah-48k', rate: 48000, gain: 1, source: 'public/offline-recitation/sample.wav', chapterId: 1, verseIds: [1, 2, 3], reciter: 'Alafasy' },
  { id: 'fatihah-quiet-44k', rate: 44100, gain: 0.02, source: 'public/offline-recitation/sample.wav', chapterId: 1, verseIds: [1, 2, 3], reciter: 'Alafasy' },
  { id: 'husary-96k', rate: 96000, gain: 1, source: '../research/voice-improvement/fixtures/Husary_128kbps-112-complete.wav', chapterId: 112, verseIds: [1, 2, 3, 4], reciter: 'Husary' },
  { id: 'fatihah-48k-high-tone', rate: 48000, gain: 1, noise: 0.15, source: 'public/offline-recitation/sample.wav', chapterId: 1, verseIds: [1, 2, 3], reciter: 'Alafasy' },
];
const fixtures = scenarios.map(item => {
  const filename = path.resolve(app, item.source), original = readWav(filename);
  const input = Float32Array.from({ length: Math.ceil(original.length * item.rate / 16000) }, (_, index) => {
    const position = index * 16000 / item.rate, left = Math.floor(position), fraction = position - left;
    return ((original[left] ?? original.at(-1)) * (1 - fraction) + (original[left + 1] ?? original.at(-1)) * fraction) * item.gain + (item.noise || 0) * Math.sin(2 * Math.PI * 10000 * index / item.rate);
  });
  const resampler = new PcmResampler(item.rate), blocks = [];
  const began = performance.now();
  for (let offset = 0; offset < input.length; offset += 128) resampler.push(input.subarray(offset, offset + 128), chunk => blocks.push(chunk));
  resampler.flush(chunk => blocks.push(chunk));
  const conversionMs = performance.now() - began;
  const result = new Float32Array(blocks.reduce((sum, block) => sum + block.length, 0));
  let offset = 0; for (const block of blocks) { result.set(block, offset); offset += block.length; }
  const bytes = wav(result), name = item.id + '.wav'; writeFileSync(path.join(output, name), bytes);
  return { ...item, path: name, sourceSha256: createHash('sha256').update(readFileSync(filename)).digest('hex'), sha256: createHash('sha256').update(bytes).digest('hex'), conversionMs,
    processing: 'Linear interpolation of the original 16 kHz fixture to the indicated rate, optional gain/tone, then actual shipped FIR resampler in 128-frame blocks. Synthetic conversion regression, not raw high-rate microphone capture.' };
});
writeFileSync(path.join(output, 'manifest.json'), JSON.stringify({ fixtures }, null, 2));
console.log(JSON.stringify(fixtures.map(({ id, conversionMs }) => ({ id, conversionMs })), null, 2));
