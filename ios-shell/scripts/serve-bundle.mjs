// Serves the packed app the way the iPhone app does, to check it on a computer:
//   node ios-shell/scripts/serve-bundle.mjs
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'www-app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg' };

createServer((request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
  if (path === '/') path = '/index.html';
  const file = normalize(join(root, path));
  let size;
  try { if (!file.startsWith(root)) throw new Error(); const stat = statSync(file); if (!stat.isFile()) throw new Error(); size = stat.size; }
  catch { response.writeHead(404, { 'Content-Length': 0 }); response.end(); return; }
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': size, 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache' });
  if (request.method === 'HEAD') response.end(); else createReadStream(file).pipe(response);
}).listen(3112, '127.0.0.1', () => console.log('http://127.0.0.1:3112/'));
