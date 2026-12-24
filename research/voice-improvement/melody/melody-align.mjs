import { readFileSync } from 'node:fs';
import { pitchTrack, semitoneContour } from '../../../apps/web/app/melody.ts';
const wav = (p) => { const b = readFileSync(p); const n = (b.length - 44) / 2; const s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = b.readInt16LE(44 + 2 * i) / 32768; return s; };
const F = 'C:/Users/shaha/Quran-app-build/research/voice-improvement/fixtures/';
const c = (r, v) => semitoneContour(pitchTrack(wav(`${F}${r}_128kbps-11200${v}.wav`), 16000)).filter((x) => x != null);
const lin = (a, b) => { const N = 100, at = (x, i) => x[Math.round(i * (x.length - 1) / (N - 1))]; let s = 0; for (let i = 0; i < N; i++) s += Math.abs(at(a, i) - at(b, i)); return s / N; };
const corr = (a, b) => { const N = 100, at = (x, i) => x[Math.round(i * (x.length - 1) / (N - 1))]; const A = [...Array(N)].map((_, i) => at(a, i)), B = [...Array(N)].map((_, i) => at(b, i)); const ma = A.reduce((p, q) => p + q) / N, mb = B.reduce((p, q) => p + q) / N; let n = 0, da = 0, db = 0; for (let i = 0; i < N; i++) { n += (A[i] - ma) * (B[i] - mb); da += (A[i] - ma) ** 2; db += (B[i] - mb) ** 2; } return n / Math.sqrt(da * db); };
const C = {}; for (const r of ['Alafasy', 'Husary']) for (let v = 1; v <= 4; v++) C[r[0] + v] = c(r, v);
for (const [name, f] of [['linear mean gap (st)', lin], ['shape correlation', corr]]) {
  const same = [], diff = [];
  for (let v = 1; v <= 4; v++) for (let w = 1; w <= 4; w++) (v === w ? same : diff).push(f(C['A' + v], C['H' + w]).toFixed(2));
  console.log(name.padEnd(22), 'same ayah:', same.join(' '), '| different:', diff.join(' '));
}
