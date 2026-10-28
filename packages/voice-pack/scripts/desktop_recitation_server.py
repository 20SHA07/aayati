"""Loopback-only recitation inference. Audio is processed in memory, never saved."""
import argparse
from array import array
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import sys
import threading
import time

SAMPLE_RATE = 16000
MAX_BYTES = SAMPLE_RATE * 30 * 4
PACK = Path(__file__).resolve().parents[1] / 'offline-recitation'
DEFAULT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']

class Engine:
    def __init__(self, pack=PACK, threads=2):
        import numpy as np
        import sherpa_onnx
        self.np = np
        manifest = json.loads((pack / 'model-manifest.json').read_text(encoding='utf-8'))
        for name in ('encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt'):
            entry = next(file for file in manifest['files'] if file['path'] == 'models/' + name)
            data = (pack / entry['path']).read_bytes()
            if len(data) != entry['size'] or hashlib.sha256(data).hexdigest() != entry['sha256']:
                raise RuntimeError(f'Invalid {name}; run git lfs pull and prepare the voice pack.')
        models = pack / 'models'
        self.recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=str(models / 'encoder.onnx'), decoder=str(models / 'decoder.onnx'),
            joiner=str(models / 'joiner.onnx'), tokens=str(models / 'tokens.txt'),
            num_threads=threads, model_type='nemo_transducer', decoding_method='greedy_search')
        self.pack_version = manifest['packVersion']
        self.lock = threading.Lock()

    def transcribe(self, samples):
        with self.lock:
            stream = self.recognizer.create_stream()
            stream.accept_waveform(SAMPLE_RATE, self.np.asarray(samples, dtype=self.np.float32))
            self.recognizer.decode_stream(stream)
            return stream.result.text.strip()

class VoiceServer(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, address, engine, origins):
        self.engine = engine
        self.origins = set(origins)
        super().__init__(address, Handler)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def allowed(self):
        origin = self.headers.get('Origin')
        return origin is None or origin in self.server.origins

    def reply(self, status, value):
        data = json.dumps(value, ensure_ascii=True).encode()
        self.send_response(status)
        origin = self.headers.get('Origin')
        if origin in self.server.origins:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_OPTIONS(self):
        self.reply(200 if self.allowed() else 403, {})

    def reject_audio(self, status, message):
        # Consume a bounded rejected body before closing HTTP/1.0. Otherwise
        # Windows can reset the socket and discard the error response.
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if 0 < size <= MAX_BYTES:
                self.connection.settimeout(1)
                self.rfile.read(size)
        except (ValueError, OSError):
            self.close_connection = True
        self.reply(status, {'error': message})

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, {'error': 'Origin is not allowed'})
        if self.path != '/health':
            return self.reply(404, {'error': 'Not found'})
        self.reply(200, {'ready': True, 'sampleRate': SAMPLE_RATE, 'backend': 'native-sherpa',
                         'packVersion': self.server.engine.pack_version})

    def do_POST(self):
        if not self.allowed():
            return self.reply(403, {'error': 'Origin is not allowed'})
        if self.path != '/recognize':
            return self.reply(404, {'error': 'Not found'})
        if self.headers.get('Content-Type', '').split(';')[0] != 'application/octet-stream':
            return self.reject_audio(415, 'Expected raw mono 16 kHz float32 PCM')
        try:
            size = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return self.reply(400, {'error': 'Invalid content length'})
        if size <= 0 or size > MAX_BYTES or size % 4:
            return self.reject_audio(400, 'Audio must contain at most 30 seconds of float32 PCM')
        self.connection.settimeout(30)
        try:
            data = self.rfile.read(size)
            if len(data) != size:
                return self.reply(400, {'error': 'Incomplete audio'})
            samples = array('f')
            samples.frombytes(data)
            if sys.byteorder != 'little':
                samples.byteswap()
            if not all(math.isfinite(value) for value in samples):
                return self.reply(400, {'error': 'Audio contains invalid samples'})
            started = time.perf_counter()
            text = self.server.engine.transcribe(samples)
            self.reply(200, {'text': text, 'inferenceMs': round((time.perf_counter()-started)*1000, 2)})
        except (TimeoutError, ConnectionResetError):
            self.close_connection = True
        except Exception as error:
            print(f'Inference failed: {type(error).__name__}', file=sys.stderr, flush=True)
            self.reply(503, {'error': 'The desktop engine could not finish this phrase'})

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--threads', type=int, default=2)
    parser.add_argument('--origin', action='append', default=DEFAULT_ORIGINS.copy())
    args = parser.parse_args()
    if not 1 <= args.threads <= 12:
        parser.error('--threads must be between 1 and 12')
    print('Loading desktop voice engine...', flush=True)
    engine = Engine(threads=args.threads)
    server = VoiceServer(('127.0.0.1', args.port), engine, args.origin)
    print(f'Desktop voice engine ready at http://127.0.0.1:{server.server_port}', flush=True)
    print('Audio stays in memory on this computer. Press Ctrl+C to stop.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == '__main__':
    main()
