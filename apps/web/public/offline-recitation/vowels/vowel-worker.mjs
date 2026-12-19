// Background worker for the closer vowel check (see vowel-check.mjs). It keeps
// the latest microphone audio in memory only, and checks one phrase at a time.
import { createVowelChecker, pauseStart, MAX_SECONDS, SAMPLE_RATE } from './vowel-check.mjs';

const BASE = new URL('./', import.meta.url);
const CAPACITY = SAMPLE_RATE * MAX_SECONDS, LEAD = SAMPLE_RATE * 1.5, MAX_WAITING = 4;
let ring = new Float32Array(CAPACITY);
let session = null, total = 0, phraseStart = 0, checker = null, waiting = 0, closing = false;
let queue = Promise.resolve();

async function read(path) {
  const response = await fetch(new URL(path, BASE));
  // A dev server may answer a missing file with a page.
  if (!response.ok || /text\/html/.test(response.headers.get('content-type') ?? '')) throw new Error(`Missing ${path}. Run: npm run download:vowels -w @hifz/voice-pack`);
  return response;
}
async function load() {
  const [ort, letters, sounds, phonetic] = await Promise.all([
    import(new URL('../follow/ort/ort.wasm.min.mjs', BASE).href),
    read('models/letters.onnx').then((r) => r.arrayBuffer()), read('models/sounds.onnx').then((r) => r.arrayBuffer()), read('phonetic.json').then((r) => r.json()),
  ]);
  ort.env.wasm.wasmPaths = new URL('../follow/ort/', BASE).href;
  // Stay light: the recogniser is working at the same time.
  ort.env.wasm.numThreads = self.crossOriginIsolated === true && (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;
  const create = () => createVowelChecker({ ort, letters: new Uint8Array(letters), sounds: new Uint8Array(sounds), phonetic });
  try { checker = await create(); }
  catch (error) { if (ort.env.wasm.numThreads === 1) throw error; ort.env.wasm.numThreads = 1; checker = await create(); }
}
function take(from, to) {
  const out = new Float32Array(to - from);
  for (let i = 0; i < out.length; i += 1) out[i] = ring[(from + i) % CAPACITY];
  return out;
}
self.onmessage = ({ data }) => {
  if (data.type === 'load') load().then(() => self.postMessage({ type: 'ready' }), (error) => self.postMessage({ type: 'unavailable', message: String(error?.message ?? error) }));
  else if (data.type === 'audio') {
    if (data.session !== session) { session = data.session; total = phraseStart = 0; }
    for (const sample of data.samples) { ring[total % CAPACITY] = sample; total += 1; }
  } else if (data.type === 'check') {
    // The recogniser can be seconds behind the microphone, so the phrase ended
    // where it has got to, not at the newest audio. Start in the pause before
    // it; any speech outside the words is allowed for.
    const end = Math.max(0, total - (data.queued ?? 0)), from = Math.max(0, total - CAPACITY, phraseStart - LEAD);
    const within = phraseStart + SAMPLE_RATE * 0.3 - from;
    phraseStart = end;
    if (end <= from) return;
    let audio = take(from, end); audio = audio.slice(pauseStart(audio, within));
    if (!checker || !data.runs.length || waiting >= MAX_WAITING) return;
    waiting += 1;
    queue = queue.then(async () => {
      const began = performance.now();
      const reports = await checker.check(audio, data.runs);
      self.postMessage({ type: 'reports', id: data.id, reports, ms: Math.round(performance.now() - began), seconds: audio.length / SAMPLE_RATE });
    }).catch((error) => self.postMessage({ type: 'failed', message: String(error?.message ?? error) })).finally(() => { waiting -= 1; if (closing && !waiting) self.close(); });
  } else if (data.type === 'close') { closing = true; if (!waiting) self.close(); }
};
