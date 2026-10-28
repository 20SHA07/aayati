// Prepare local-only replay cases. No audio is downloaded or uploaded.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { VERSE_WORD_COUNTS } from '../../packages/recitation-core/src/quran-word-index.js';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = process.argv.slice(2);
const at = args.indexOf('--recording');
if (at < 0 || !args[at + 1]) throw new Error('Use --recording <16 kHz mono PCM16 WAV>');
const out = path.join(here, '2026-10-26-word-following');
fs.mkdirSync(path.join(out, 'audio'), { recursive: true });
const selected = (chapter, verses) => verses.flatMap(verse => Array.from({length: VERSE_WORD_COUNTS[chapter - 1][verse - 1]}, (_,i) => `${chapter}:${verse}:${i + 1}`));
function pcm(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Expected WAV: ' + file);
  let data, format;
  for (let pos = 12; pos + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(pos + 4), tag = bytes.toString('ascii', pos, pos + 4);
    if (tag === 'fmt ') format = bytes.subarray(pos + 8, pos + 8 + size);
    if (tag === 'data') data = bytes.subarray(pos + 8, pos + 8 + size);
    pos += size + 8 + size % 2;
  }
  if (!data || !format || format.readUInt16LE(0) !== 1 || format.readUInt16LE(2) !== 1 || format.readUInt32LE(4) !== 16000 || format.readUInt16LE(14) !== 16) throw new Error('Expected mono 16 kHz PCM16: ' + file);
  return data;
}
function wav(data) {
  const head = Buffer.alloc(44);head.write('RIFF');head.writeUInt32LE(36 + data.length, 4);head.write('WAVEfmt ', 8);head.writeUInt32LE(16, 16);head.writeUInt16LE(1, 20);head.writeUInt16LE(1, 22);head.writeUInt32LE(16000, 24);head.writeUInt32LE(32000, 28);head.writeUInt16LE(2, 32);head.writeUInt16LE(16, 34);head.write('data', 36);head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const fixtures = [];
function add(id, chapterId, verseIds, spokenWordKeys, samples, note) {
  const bytes = wav(samples), name = `audio/${id}.wav`;fs.writeFileSync(path.join(out, name), bytes);
  fixtures.push({ id, path: name, chapterId, verseIds, expectedWordKeys: selected(chapterId, verseIds), spokenWordKeys, durationSeconds: samples.length / 32000, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), note });
}
add('tarteel-recording', 14, [19,20,21], selected(14,[19,20,21]), pcm(path.resolve(args[at + 1])), 'User-provided screen recording; reference inferred from visible passage, not manually verified acoustic labels.');
const verses = [1,2,3,4].map(verse => pcm(path.join(here, `fixtures/Alafasy_128kbps-11200${verse}.wav`)));
const join = indices => Buffer.concat(indices.flatMap(index => [verses[index - 1], Buffer.alloc(8000)]));
add('ikhlas-control',112,[1,2,3,4], selected(112,[1,2,3,4]), join([1,2,3,4]), 'Existing Alafasy fixtures joined with 250 ms gaps.');
add('ikhlas-skip-verse2',112,[1,2,3,4], selected(112,[1,3,4]), join([1,3,4]), 'Verse 2 deliberately absent; its words must not earn credit.');
add('ikhlas-repeat-verse2',112,[1,2,3,4], selected(112,[1,2,3,4]), join([1,2,2,3,4]), 'Verse 2 repeats; canonical credit must stay unique.');
add('unrelated-fatiha',112,[1,2,3,4],[], pcm(path.join(root,'apps/web/public/offline-recitation/sample.wav')), 'Al-Fatihah audio with Al-Ikhlas selected: no canonical word may earn credit.');
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ version:1, description:'Local canonical-following and omission controls; no pronunciation labels.', fixtures }, null, 2) + '\n');
console.log(`Prepared ${fixtures.length} local-only cases in ${out}`);
