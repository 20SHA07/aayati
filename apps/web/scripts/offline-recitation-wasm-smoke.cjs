/* Executes the exact vendored WASM in Node; the browser is tested separately. */
/* eslint-disable @typescript-eslint/no-require-imports -- Emscripten's Node runtime requires CommonJS. */
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const root = path.resolve(__dirname, '../public/offline-recitation');
const runtimePath = path.join(root, 'runtime');

async function main() {
  const start = performance.now();
  const runtime = await new Promise((resolve, reject) => {
    const moduleConfig = {
      wasmBinary: fs.readFileSync(path.join(runtimePath, 'sherpa-onnx-wasm-main-asr.wasm')),
      noInitialRun: true,
      print: console.log,
      printErr: console.error,
      onAbort: reject,
      onRuntimeInitialized: () => resolve(moduleConfig),
    };
    const source = fs.readFileSync(path.join(runtimePath, 'sherpa-onnx-wasm-main-asr.js'), 'utf8');
    new Function('Module', 'require', '__dirname', 'module', 'exports', source)(moduleConfig, require, runtimePath, { exports: {} }, {});
  });
  console.log('Runtime initialized', Object.keys(runtime).filter(key => key.startsWith('FS')));
  for (const name of ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt']) {
    runtime.FS_createDataFile('/', name, fs.readFileSync(path.join(root, 'models', name)), true, false, true);
  }
  const wrapperModule = { exports: {} };
  new Function('module', fs.readFileSync(path.join(runtimePath, 'sherpa-onnx-asr.js'), 'utf8'))(wrapperModule);
  const { OfflineRecognizer } = wrapperModule.exports;
  let recognizer;
  try { recognizer = new OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: '/encoder.onnx', decoder: '/decoder.onnx', joiner: '/joiner.onnx' },
      tokens: '/tokens.txt', numThreads: 1, provider: 'cpu', debug: 0,
      modelType: 'nemo_transducer', modelingUnit: '', bpeVocab: '',
    },
    decodingMethod: 'greedy_search',
  }, runtime); } catch (error) {
    if (typeof error === 'number') {
      for (let offset = 0; offset < 32; offset += 4) {
        const address = runtime.HEAPU32[(error + offset) / 4];
        if (address > 0 && address < runtime.HEAPU8.length) console.error('WASM exception detail', offset, runtime.UTF8ToString(address).slice(0, 2000));
      }
    }
    throw error;
  }
  if (!recognizer.handle) throw new Error('No recognizer handle');
  const loaded = performance.now();
  const wav = fs.readFileSync(path.join(root, 'sample.wav'));
  let offset = 12;
  let pcm;
  while (offset + 8 < wav.length) {
    const length = wav.readUInt32LE(offset + 4);
    if (wav.toString('ascii', offset, offset + 4) === 'data') { pcm = wav.subarray(offset + 8, offset + 8 + length); break; }
    offset += 8 + length + (length % 2);
  }
  if (!pcm) throw new Error('Sample has no PCM data');
  const audio = new Float32Array(pcm.length / 2);
  for (let i = 0; i < pcm.length / 2; i++) audio[i] = pcm.readInt16LE(i * 2) / 32768;
  const partials = [];
  for (const seconds of [2, 4, 6, 8, 10, 12, 14, audio.length / 16000]) {
    const stream = recognizer.createStream();
    const begin = performance.now();
    stream.acceptWaveform(16000, audio.subarray(0, Math.round(seconds * 16000)));
    recognizer.decode(stream);
    const text = recognizer.getResult(stream).text;
    partials.push({ atSeconds: seconds, inferenceSeconds: (performance.now()-begin)/1000, text });
    stream.free();
  }
  const silenceResults = [];
  for (const seconds of [2, 8]) {
    const stream = recognizer.createStream();
    stream.acceptWaveform(16000, new Float32Array(16000 * seconds));
    recognizer.decode(stream);
    const text = recognizer.getResult(stream).text;
    silenceResults.push({ seconds, text });
    stream.free();
    if (text.trim()) throw new Error('Silence was incorrectly transcribed');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'model-manifest.json'), 'utf8'));
  const runtimeSource = manifest.runtimeSource ? `local build ${manifest.runtimeSource.repo}@${manifest.runtimeSource.tag} (emsdk ${manifest.runtimeSource.emsdk})` : 'vendored runtime';
  const report = { runtime: `sherpa-onnx offline WASM ${runtimeSource} in Node`, loadSeconds: (loaded-start)/1000,
    inferenceSeconds: (performance.now()-loaded)/1000, audioSeconds: audio.length/16000,
    text: partials.at(-1).text, partials, silenceResults };
  const reportPath = process.argv.includes('--output') ? process.argv[process.argv.indexOf('--output') + 1] : path.join(require('node:os').tmpdir(), 'wasm-smoke-result.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(report);
  recognizer.free();
  if (report.text.normalize('NFKC').replace(/[\u064b-\u065f\u0670]/g, '').trim() !== 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم') throw new Error('Sample transcription changed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
