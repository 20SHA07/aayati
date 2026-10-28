"""API tests without loading model weights or requiring third-party packages."""
from array import array
import http.client
import json
import threading
import unittest
from desktop_recitation_server import DEFAULT_ORIGINS, MAX_BYTES, VoiceServer


class FakeEngine:
    pack_version = 'test-pack'
    def transcribe(self, samples):
        self.samples = list(samples)
        if samples[0] == 99:
            raise RuntimeError('test failure')
        return 'الحمد لله'


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = FakeEngine()
        cls.server = VoiceServer(('127.0.0.1', 0), cls.engine, DEFAULT_ORIGINS)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=2)
        try:
            connection.request(method, path, body, headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), json.loads(response.read())
        finally:
            connection.close()

    def test_health(self):
        for origin in DEFAULT_ORIGINS:
            status, headers, result = self.request('GET', '/health', headers={'Origin': origin})
            self.assertEqual(status, 200)
            self.assertEqual(result['sampleRate'], 16000)
            self.assertEqual(result['packVersion'], 'test-pack')
            self.assertEqual(headers['Access-Control-Allow-Origin'], origin)
            self.assertEqual(headers['Cache-Control'], 'no-store')

    def test_origins_and_preflight(self):
        for method in ('GET', 'POST', 'OPTIONS'):
            status, headers, _ = self.request(method, '/health', headers={'Origin': 'https://untrusted.example'})
            self.assertEqual(status, 403)
            self.assertNotIn('Access-Control-Allow-Origin', headers)
        self.assertEqual(self.request('OPTIONS', '/recognize', headers={'Origin': 'http://localhost:3000'})[0], 200)

    def test_audio_and_errors(self):
        headers = {'Content-Type': 'application/octet-stream'}
        status, _, result = self.request('POST', '/recognize', array('f', [0.25, -0.5]).tobytes(), headers)
        self.assertEqual(status, 200)
        self.assertEqual(result['text'], 'الحمد لله')
        self.assertEqual(self.engine.samples, [0.25, -0.5])
        self.assertEqual(self.request('POST', '/recognize', b'bad', headers)[0], 400)
        self.assertEqual(self.request('POST', '/recognize', b'', headers)[0], 400)
        self.assertEqual(self.request('POST', '/recognize', array('f', [float('nan')]).tobytes(), headers)[0], 400)
        self.assertEqual(self.request('POST', '/recognize', b'xxxx', {'Content-Type': 'text/plain'})[0], 415)
        self.assertEqual(self.request('POST', '/recognize', b'', {**headers, 'Content-Length': str(MAX_BYTES + 4)})[0], 400)
        self.assertEqual(self.request('POST', '/recognize', array('f', [99]).tobytes(), headers)[0], 503)
        self.assertEqual(self.request('GET', '/other')[0], 404)


if __name__ == '__main__':
    unittest.main()
