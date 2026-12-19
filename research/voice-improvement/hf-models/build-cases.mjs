// Builds spliced mistake clips: one word of an 8-word window is replaced by the SAME reciter saying
// another vowelling (kind "vowel") or a near-miss word (kind "word"). Kind "same" splices in the same
// word with the same vowels: a control for the splice itself. Usage: node build-cases.mjs <repo root> <out dir> [kinds] [cases file]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [root, out, kinds = 'vowel,word', casesFile = 'cases.json'] = process.argv.slice(2);
const { normalizeArabic } = await import(pathToFileURL(root + '/packages/recitation-core/src/recitation-alignment.ts'));
const { referenceOrdinal } = await import(pathToFileURL(root + '/packages/recitation-core/src/recitation-reference.ts'));
const reference = JSON.parse(readFileSync(root + '/packages/quran-data/assets/quran-reference-v1.json', 'utf8')).words;
const evalDir = root + '/packages/voice-pack/build/follow-eval/';
const manifest = JSON.parse(readFileSync(evalDir + 'manifest.json', 'utf8')).filter((c) => c.speed === 1);
const SR = 16000;
const wav = (p) => { const b = readFileSync(p); const d = b.indexOf('data', 12) + 8; return Float32Array.from(new Int16Array(b.buffer.slice(b.byteOffset + d, b.byteOffset + b.length - ((b.length - d) % 2))), (v) => v / 32768); };
function save(p, x) { const n = x.length, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2); writeFileSync(p, b); }
// What is audible: letters plus short vowels, tanween and shadda. Pause signs, sukun spelling, madd signs dropped.
const audible = (w) => w.replace(/(?<=^.)ّ/, '').replace(/ىٰ/g, 'ى').replace(/ٰ/g, 'ا').replace(/ٖ/g, 'ٍ').replace(/ٗ/g, 'ً').replace(/ٞ/g, 'ٌ').replace(/[أإٱآ]/g, 'ا').replace(/ى/g, 'ي').replace(/[^ء-ِّي]/g, '').replace(/ي?ا(?=$)/, 'ا').replace(/ـ/g, '');
const audio = new Map(manifest.map((c) => [c.name, wav(evalDir + c.name + '.wav')]));
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
// Trailing silence means the reciter paused there, which drops the final vowel legitimately.
function pauses(x, end) { const e = Math.round(end * SR); const level = rms(x, 0, x.length); for (let t = e - 0.35 * SR; t <= e + 0.1 * SR; t += 320) { const a = Math.round(t), b = a + 1920; if (a >= 0 && b <= x.length && rms(x, a, b) < level * 0.08) return true; } return e > x.length - 0.4 * SR; }
const slots = [];
for (const clip of manifest) { const o = referenceOrdinal(clip.start); const x = audio.get(clip.name);
  clip.words.forEach((w, i) => { const raw = reference[o + i].replace(/ـ/g, ''); const start = i ? clip.words[i - 1].end : 0; const next = clip.words[i + 1];
    const ayahEnd = !next || next.key.split(':')[1] !== w.key.split(':')[1];
    slots.push({ clip, i, raw, aud: audible(raw), bare: normalizeArabic(raw), start, end: w.end, key: w.key, dur: w.end - start, paused: ayahEnd || pauses(x, w.end) }); }); }
const dist = (x, y) => { let p = Array.from({ length: y.length + 1 }, (_, j) => j); for (let i = 1; i <= x.length; i++) { const r = [i]; for (let j = 1; j <= y.length; j++) r.push(Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))); p = r; } return p[y.length]; };
const ok = (s) => !s.paused && s.dur >= 0.25 && s.dur <= 2.5 && s.bare.length >= 3;
const cases = [];
function make(kind, a, d) {
  const cm = a.clip, x = audio.get(cm.name), y = audio.get(d.clip.name); const first = a.i - 4, last = a.i + 3;
  const s0 = Math.round((first ? cm.words[first - 1].end : 0) * SR), s1 = Math.round(cm.words[last].end * SR);
  const sa = Math.round(a.start * SR), ea = Math.round(a.end * SR), sb = Math.round(d.start * SR), eb = Math.round(d.end * SR);
  const gain = Math.min(3, Math.max(0.33, rms(x, sa, ea) / (rms(y, sb, eb) || 1))); const fade = 240;
  const body = [...x.subarray(s0, s1)]; const at = sa - s0, len = ea - sa;
  const head = body.slice(0, at), tail = body.slice(at + len), mid = Array.from(y.subarray(sb, eb), (v) => v * gain);
  for (let k = 0; k < fade; k++) { const r = k / fade; // crossfade each seam against the original audio
    if (at + k < body.length) mid[k] = mid[k] * r + body[at + k] * (1 - r); const j = mid.length - fade + k; const src = at + len - fade + k; if (src >= 0) mid[j] = mid[j] * (1 - r) + body[src] * r; }
  const name = ({ vowel: 'v', word: 'w', same: 's' })[kind] + String(cases.filter((c) => c.kind === kind).length).padStart(3, '0');
  save(`${out}/${name}.wav`, Float32Array.from([...head, ...mid, ...tail])); save(`${out}/${name}-ok.wav`, Float32Array.from(body));
  const idx = Array.from({ length: 8 }, (_, k) => slots.indexOf(a) - 4 + k);
  cases.push({ name, kind, reciter: cm.reciter, start: cm.words[first].key, slot: 4, expected: a.raw, said: d.raw, words: idx.map((k) => slots[k].raw), paused: idx.map((k) => slots[k].paused) });
}
const usable = slots.filter((s) => ok(s) && s.i >= 4 && s.i < s.clip.words.length - 4);
const donors = slots.filter(ok); const seen = new Map();
for (const kind of kinds.split(',')) for (const a of usable) {
  const list = donors.filter((d) => d.clip.reciter === a.clip.reciter && d !== a && (kind === 'same' ? d.raw === a.raw : kind === 'vowel' ? d.bare === a.bare && d.aud !== a.aud : a.bare.length >= 4 && d.bare !== a.bare && dist(d.bare, a.bare) <= 1));
  for (const d of list) { const id = kind + a.clip.reciter + a.aud + d.aud; const n = seen.get(id) ?? 0; if (n >= (kind === 'vowel' ? 2 : 1)) continue; seen.set(id, n + 1); make(kind, a, d); break; }
}
writeFileSync(out + '/' + casesFile, JSON.stringify(cases, null, 1));
for (const k of kinds.split(',')) { const l = cases.filter((c) => c.kind === k); console.log(k, l.length); console.log([...new Set(l.map((c) => c.expected + '<-' + c.said))].join(' | ')); }
