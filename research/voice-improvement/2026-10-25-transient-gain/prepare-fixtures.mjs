// Synthetic handling-noise probes; no claim about real microphone accuracy.
// Run from the repository root with node <this file>.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const folder = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(folder, '../../../packages/voice-pack/offline-recitation/sample.wav');
const source = readFileSync(sourcePath);
let dataOffset, dataLength;
for (let offset = 12; offset + 8 <= source.length;) {
  const size = source.readUInt32LE(offset + 4);
  if (source.toString('ascii', offset, offset + 4) === 'data') { dataOffset = offset + 8; dataLength = size; }
  offset += 8 + size + size % 2;
}
if (!dataOffset) throw new Error('Source WAV has no data chunk');
mkdirSync(path.join(folder, 'audio'), { recursive: true });
const fixtures = [];
for (const gain of [0.04, 0.02]) {
  for (const click of [false, true]) {
    const id = `quiet${Math.round(gain * 100).toString().padStart(2, '0')}${click ? '-click' : '-control'}`;
    const wav = Buffer.from(source);
    for (let i = 0; i < dataLength; i += 2) wav.writeInt16LE(Math.round(source.readInt16LE(dataOffset + i) * gain), dataOffset + i);
    // Three 0.25 ms impulses: isolated handling noise inside voiced phrases.
    // Identical timing and PCM in every baseline/candidate replay.
    if (click) for (const seconds of [1.1, 5.1, 10.1]) {
      for (let sample = 0; sample < 4; sample++) wav.writeInt16LE(sample % 2 ? -26214 : 26214, dataOffset + (Math.round(seconds * 16000) + sample) * 2);
    }
    const filename = `audio/${id}.wav`;
    writeFileSync(path.join(folder, filename), wav);
    fixtures.push({ id, path: filename, chapterId: 1, verseIds: [1, 2, 3], reciter: 'synthetic gain/impulse probe',
      sha256: createHash('sha256').update(wav).digest('hex'),
      source: { path: 'packages/voice-pack/offline-recitation/sample.wav', sha256: createHash('sha256').update(source).digest('hex'), gain, impulses: click ? { seconds: [1.1, 5.1, 10.1], samplesEach: 4, amplitude: 0.8 } : null } });
  }
}
writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ version: 1, fixtures }, null, 2) + '\n');
console.log(`Prepared ${fixtures.length} reproducible synthetic fixtures.`);

