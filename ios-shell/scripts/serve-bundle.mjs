// Serves the packed app the way the iPhone app does, to check it on a computer:
//   node ios-shell/scripts/serve-bundle.mjs [--native]
// --native also stands in for the app's own model runner (VoiceModel.mm), using
// the same packed files, so the web app takes the path it takes on the iPhone.
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'www-app');
const PORT = Number(process.env.PORT ?? 3112);
const native = process.argv.includes('--native');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg' };
const ISOLATED = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' };

let model = null;
const loadModel = () => (model ??= (async () => {
  const began = performance.now();
  const ort = createRequire(import.meta.url)('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 4;
  const settings = JSON.parse(readFileSync(join(root, 'native-voice/native-voice.json'), 'utf8'));
  const encoder = new Uint8Array(readFileSync(join(root, 'offline-recitation/models/encoder.onnx')));
  for (const [at, value] of settings.encoderEdits) encoder[at] = value;
  const options = { executionProviders: ['wasm'] };
  const session = await ort.InferenceSession.create(encoder, options);
  const head = await ort.InferenceSession.create(new Uint8Array(readFileSync(join(root, 'native-voice/head.onnx'))), options);
  const run = async (features) => {
    const frames = features.length / 80;
    const { outputs } = await session.run({ audio_signal: new ort.Tensor('float32', features, [1, 80, frames]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]) });
    return (await head.run({ encoded: outputs })).logProbs.data;
  };
  return { run, report: { ready: true, packVersion: settings.packVersion, threads: 4, runMs: 0, loadMs: Math.round(performance.now() - began) } };
})());
let queue = Promise.resolve();     // one window at a time, as in the app

createServer(async (request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (native && path === '/native/voice') {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    queue = queue.then(async () => {
      const { run, report } = await loadModel();
      const answer = request.method === 'POST' ? await run(new Float32Array(new Uint8Array(body).buffer)) : null;
      const bytes = answer ? Buffer.from(answer.buffer, answer.byteOffset, answer.byteLength) : Buffer.from(JSON.stringify(report));
      response.writeHead(200, { 'Content-Type': answer ? 'application/octet-stream' : 'application/json', 'Content-Length': bytes.length, 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-store' });
      response.end(bytes);
    }).catch((error) => { console.error(error); response.writeHead(503, { 'Content-Length': 0 }); response.end(); });
    return;
  }
  if (path === '/') path = '/index.html';
  const file = normalize(join(root, path));
  let size;
  try { if (!file.startsWith(root)) throw new Error(); const stat = statSync(file); if (!stat.isFile()) throw new Error(); size = stat.size; }
  catch { response.writeHead(404, { 'Content-Length': 0 }); response.end(); return; }
  if (native && path === '/index.html') {
    // The app sets this from a user script before the page starts.
    const page = Buffer.from(readFileSync(file, 'utf8').replace(/<head[^>]*>/, '$&<script>window.aayatiApp = { voice: true };</script>'));
    response.writeHead(200, { 'Content-Type': TYPES['.html'], 'Content-Length': page.length, ...ISOLATED, 'Cache-Control': 'no-cache' });
    response.end(page);
    return;
  }
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': size, ...ISOLATED, 'Cache-Control': 'no-cache' });
  if (request.method === 'HEAD') response.end(); else createReadStream(file).pipe(response);
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}/`));
