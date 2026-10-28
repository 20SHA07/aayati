/* eslint-disable @typescript-eslint/no-require-imports -- Local Node/WASM replay, no microphone or network. */
// A separate worker thread receives PCM at recording speed, allowing real
// queued messages and deferred partial coalescing. This is not a browser test.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Worker, isMainThread, parentPort } = require('node:worker_threads');
const { performance } = require('node:perf_hooks');
const { createHarness, readWav } = require('./benchmark-recitation-worker.cjs');
const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;

if (!isMainThread) {
  const run = { name: 'paced-replay', results: [], errors: [], decodes: [], acknowledgements: 0, maxSimulatedBacklogMs: 0 };
  const harness = createHarness({ drainPartials: false, onMessage: message => parentPort.postMessage(message) });
  parentPort.on('message', async data => {
    try {
      if (data.type === 'start') harness.startRun(run);
      await harness.send(data, data.audioSeconds || 0);
      if (data.type === 'stop') {
        harness.endRun(); parentPort.postMessage({ type: 'complete', decodes: run.decodes });
      }
    } catch (error) { parentPort.postMessage({ type: 'fatal', message: error.message }); }
  });
  harness.load().then(() => parentPort.postMessage({ type: 'loaded' })).catch(error => parentPort.postMessage({ type: 'fatal', message: error.message }));
} else {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}

async function main() {
  if (!option('--wav') || !option('--expected')) throw new Error('Use --wav <mono16k.wav> --expected <chapter>:<first>-<last> [--worker <file>] [--pack <dir>] [--output <report.json>]');
  const match = /^(\d+):(\d+)-(\d+)$/.exec(option('--expected'));
  if (!match) throw new Error('Invalid expected range');
  const root = path.resolve(__dirname, '../../..');
  const { QuranTranscriptAligner, orthographicForms } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/recitation-alignment.ts')));
  const { RecitationReferenceWindow, referenceOrdinal } = await import(pathToFileURL(path.join(root, 'packages/recitation-core/src/recitation-reference.ts')));
  const text = JSON.parse(fs.readFileSync(path.join(root, 'packages/quran-data/assets/quran-reference-v1.json'), 'utf8')).words;
  const startKey = `${match[1]}:${match[2]}:1`;
  const reference = new RecitationReferenceWindow(text, startKey);
  const aligner = new QuranTranscriptAligner(reference.take(null), { continuePastIssues: true, knownWords: new Set(text.flatMap(word => [...orthographicForms(word)])) });
  const audio = readWav(path.resolve(option('--wav')));
  const samples = new Float32Array(audio.length + 32000); samples.set(audio);
  const sessionId = 'paced-replay', hop = 3200;
  const pending = new Map(), results = [], events = [];
  let offset = 0, sequence = 0, timer, deadline, began, stopped = false, maxQueuedSeconds = 0, maxAcknowledgementMs = 0;
  const bias = option('--bias', '0') === '40';
  const worker = new Worker(__filename, { argv: args });
  function sendBias(nextKey) {
    const index = referenceOrdinal(nextKey);
    worker.postMessage({ type: 'bias', sessionId, words: [...new Set(text.slice(index, index + 40))] });
  }
  function stopWhenDrained() {
    if (offset >= samples.length && pending.size === 0 && !stopped) { stopped = true; worker.postMessage({ type: 'stop', sessionId }); }
  }
  try {
    const report = await new Promise((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('Replay exceeded its deadline')), samples.length / 16 + 120000);
      worker.on('error', reject);
      worker.on('message', message => {
        if (message.type === 'fatal' || message.type === 'error') { reject(new Error(message.message)); return; }
        if (message.type === 'loaded') {
          began = performance.now(); worker.postMessage({ type: 'start', sessionId, diagnostics: true });
          if (bias) sendBias(startKey);
          timer = setInterval(() => {
            if (offset >= samples.length) { clearInterval(timer); stopWhenDrained(); return; }
            const chunk = samples.slice(offset, offset + hop); offset += chunk.length;
            const packet = ++sequence; pending.set(packet, { at: performance.now(), samples: chunk.length });
            const queued = [...pending.values()].reduce((sum, item) => sum + item.samples, 0) / 16000;
            maxQueuedSeconds = Math.max(maxQueuedSeconds, queued);
            if (queued > 12) { clearInterval(timer); reject(new Error('Recognition fell more than 12 seconds behind capture')); return; }
            worker.postMessage({ type: 'audio', sessionId, sequence: packet, sampleRate: 16000, samples: chunk, audioSeconds: offset / 16000 }, [chunk.buffer]);
          }, 200);
        } else if (message.type === 'consumed') {
          const packet = pending.get(message.sequence);
          if (packet) maxAcknowledgementMs = Math.max(maxAcknowledgementMs, performance.now() - packet.at);
          pending.delete(message.sequence); stopWhenDrained();
        } else if (message.type === 'result') {
          results.push({ ...message, receivedMs: Math.round(performance.now() - began) });
          const snapshot = aligner.update({ utteranceId: `${sessionId}:${message.utteranceId}`, text: message.text, isFinal: message.isFinal });
          if (bias && message.isFinal && snapshot.nextWordKey) sendBias(snapshot.nextWordKey);
        } else if (message.type === 'diagnostic') events.push({ ...message, receivedMs: Math.round(performance.now() - began) });
        else if (message.type === 'complete') resolve({ backend: option('--server') ? 'desktop-native' : 'browser-wasm', workerSha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(path.resolve(option('--worker', path.join(__dirname, '../public/offline-recitation/recognizer-worker.js'))))).digest('hex'), method: 'Real-clock 200 ms PCM delivery to a separate Node worker thread; deferred partials coalesce naturally. Excludes browser capture/rendering and microphone acoustics. Desktop mode includes a test-only Node process startup per request.', audioSeconds: audio.length / 16000, elapsedMs: Math.round(performance.now() - began), firstTextReceivedMs: results.find(result => result.text)?.receivedMs ?? null, firstFinalReceivedMs: results.find(result => result.isFinal && result.text)?.receivedMs ?? null, maxQueuedSeconds, maxAcknowledgementMs: Math.round(maxAcknowledgementMs), confirmedWordKeys: aligner.getSnapshot().confirmedWordKeys, results, events, decodes: message.decodes });
      });
    });
    const output = path.resolve(option('--output', 'tmp-shots/paced-recitation-replay.json'));
    fs.mkdirSync(path.dirname(output), { recursive: true });fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ output, confirmedWords: report.confirmedWordKeys.length, elapsedMs: report.elapsedMs, firstTextReceivedMs: report.firstTextReceivedMs, firstFinalReceivedMs: report.firstFinalReceivedMs, maxQueuedSeconds: report.maxQueuedSeconds, maxAcknowledgementMs: report.maxAcknowledgementMs }));
  } finally { clearInterval(timer);clearTimeout(deadline);await worker.terminate(); }
}
