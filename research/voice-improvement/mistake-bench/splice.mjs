import { readFileSync, writeFileSync } from 'node:fs';
import { normalizeArabic } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-alignment.ts';
import { referenceOrdinal } from 'file:///C:/Users/shaha/Quran-app-build/packages/recitation-core/src/recitation-reference.ts';
const root = 'C:/Users/shaha/Quran-app-build/'; const out = process.argv[2];
const reference = JSON.parse(readFileSync(root + 'packages/quran-data/assets/quran-reference-v1.json', 'utf8')).words;
const manifest = JSON.parse(readFileSync(root + 'packages/voice-pack/build/follow-eval/manifest.json', 'utf8')).filter((c) => c.speed === 1);
const SR = 16000;
function wav(path) { const b = readFileSync(path); const d = b.indexOf('data', 12) + 8; return Float32Array.from(new Int16Array(b.buffer, b.byteOffset + d, (b.length - d) >> 1), (v) => v / 32768); }
function save(path, x) { const n = x.length, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2); writeFileSync(path, b); }
const audio = new Map(); const get = (name) => { if (!audio.has(name)) audio.set(name, wav(root + 'packages/voice-pack/build/follow-eval/' + name + '.wav')); return audio.get(name); };
const slots = []; // every word with a usable span
for (const clip of manifest) { const o = referenceOrdinal(clip.start); clip.words.forEach((w, i) => { const raw = reference[o + i].replace(/ـ/g, ''); const start = i === 0 ? 0 : clip.words[i - 1].end; if (w.end - start >= 0.25 && w.end - start <= 2.5 && i >= 4 && i < clip.words.length - 4) slots.push({ clip: clip.name, i, raw, bare: normalizeArabic(raw), start, end: w.end, key: w.key, o }); }); }
const byBare = new Map(); for (const s of slots) { const l = byBare.get(s.bare) ?? []; l.push(s); byBare.set(s.bare, l); }
const cases = []; let id = 0; const usedClips = new Set();
for (const [bare, list] of byBare) {
  if (bare.length < 3) continue;
  for (const a of list) {
    const donor = list.find((d) => d.raw !== a.raw && d.clip !== a.clip);
    if (!donor) continue;
    const key = a.clip + ':' + a.i; if (usedClips.has(a.clip + ':' + Math.floor(a.i / 8))) continue; usedClips.add(a.clip + ':' + Math.floor(a.i / 8));
    const cm = manifest.find((c) => c.name === a.clip); const first = a.i - 4, last = a.i + 3;
    const s0 = Math.round((first === 0 ? 0 : cm.words[first - 1].end) * SR), s1 = Math.round(cm.words[last].end * SR);
    const A = get(a.clip), B = get(donor.clip);
    const seg = Array.from(A.subarray(s0, s1)); const slotAt = Math.round(a.start * SR) - s0, slotLen = Math.round(a.end * SR) - Math.round(a.start * SR);
    const dn = B.subarray(Math.round(donor.start * SR), Math.round(donor.end * SR));
    const head = seg.slice(0, slotAt), tail = seg.slice(slotAt + slotLen);
    const fade = 320; const spliced = Float32Array.from([...head, ...dn, ...tail]);
    for (let k = 0; k < fade; k++) { const r = k / fade; if (head.length - fade + k >= 0) spliced[head.length - fade + k] = head[head.length - fade + k] * (1 - r) + dn[0] * r * 0 + spliced[head.length - fade + k] * 0 + head[head.length - fade + k] * 0 + (1 - r) * head[head.length - fade + k] * 0 + head[head.length - fade + k] * r * 0 + spliced[head.length - fade + k] * r; }
    const startKey = cm.words[first].key; const spokenWord = a.i - first + 1;
    const name = 'v' + String(id++).padStart(3, '0');
    save(out + '/' + name + '.wav', spliced); save(out + '/' + name + '-ok.wav', Float32Array.from(seg));
    cases.push({ name, start: startKey, slot: a.i - first, expected: a.raw, said: donor.raw, bare, reciter: cm.reciter, seconds: +(spliced.length / SR).toFixed(1) });
    if (cases.length >= 70) break;
  }
  if (cases.length >= 70) break;
}
writeFileSync(out + '/cases.json', JSON.stringify(cases, null, 1));
console.log(cases.length, 'cases'); for (const c of cases.slice(0, 6)) console.log(c.name, c.start, 'slot', c.slot, c.expected, '<-', c.said);
