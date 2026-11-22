import { readFileSync } from 'node:fs';
import { compareMelodies } from '../../../apps/web/app/melody.ts';
const wav = (p) => { const b = readFileSync(p); const n = (b.length - 44) / 2; const s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = b.readInt16LE(44 + 2 * i) / 32768; return s; };
const seg = (r) => JSON.parse(readFileSync(`packages/quran-data/assets/recitation-segments/${r}.json`, 'utf8')).ayahs;
const F = 'C:/Users/shaha/Quran-app-build/research/voice-improvement/fixtures/';
const clip = (rec, verse, pos) => { const s = wav(`${F}${rec === 'alafasy' ? 'Alafasy' : 'Husary'}_128kbps-1120${String(verse).padStart(2, '0')}.wav`); const [, a, b] = seg(rec)[`112:${verse}`].segments.find(([p]) => p === pos); return { samples: s.subarray(Math.floor(a * 16), Math.ceil(b * 16)), sampleRate: 16000 }; };
const pairs = [
  ['same word, two qaris: 112:1:3 الله', ['alafasy', 1, 3], ['husary', 1, 3]],
  ['same word, two qaris: 112:2:2 الصمد', ['alafasy', 2, 2], ['husary', 2, 2]],
  ['same word, two qaris: 112:4:5 أحد', ['alafasy', 4, 5], ['husary', 4, 5]],
  ['same word, same qari (control): 112:2:2', ['alafasy', 2, 2], ['alafasy', 2, 2]],
  ['different words: 112:2:2 vs 112:4:3', ['alafasy', 2, 2], ['husary', 4, 3]],
  ['different words: 112:1:1 vs 112:4:5', ['alafasy', 1, 1], ['husary', 4, 5]],
];
for (const [label, a, b] of pairs) { const r = compareMelodies(clip(...a), clip(...b)); console.log(label.padEnd(44), r ? `${r.meanDifference.toFixed(2)} st -> ${r.verdict}` : 'no clear pitch'); }
