import { readFileSync } from 'node:fs';
import { compareMelodies } from '../../../apps/web/app/melody.ts';
const wav = (p) => { const b = readFileSync(p); const n = (b.length - 44) / 2; const s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = b.readInt16LE(44 + 2 * i) / 32768; return { samples: s, sampleRate: 16000 }; };
const F = 'C:/Users/shaha/Quran-app-build/research/voice-improvement/fixtures/';
const a = (r, v) => wav(`${F}${r}_128kbps-11200${v}.wav`);
const same = [], diff = [];
for (let v = 1; v <= 4; v++) for (let w = 1; w <= 4; w++) { const r = compareMelodies(a('Alafasy', v), a('Husary', w)); (v === w ? same : diff).push([`A${v}-H${w}`, r?.meanDifference]); }
for (let v = 1; v <= 4; v++) for (let w = v + 1; w <= 4; w++) for (const q of ['Alafasy', 'Husary']) diff.push([`${q[0]}${v}-${q[0]}${w}`, compareMelodies(a(q, v), a(q, w))?.meanDifference]);
console.log('same ayah, two qaris :', same.map(([k, x]) => `${k} ${x}`).join(' | '));
console.log('different ayahs      :', diff.map(([k, x]) => `${k} ${x}`).join(' | '));
