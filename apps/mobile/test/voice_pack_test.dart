import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/voice_pack.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

const _base = 'http://pack.test/';
const _names = ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt', 'silero_vad.onnx'];

Map<String, List<int>> _contents(String seed) =>
    {for (final name in _names) 'models/$name': utf8.encode('$seed:$name')};

String _manifest(String version, Map<String, List<int>> files) => jsonEncode({
      'packVersion': version,
      'files': [
        for (final entry in files.entries)
          {'path': entry.key, 'size': entry.value.length, 'sha256': sha256.convert(entry.value).toString()},
      ],
    });

void main() {
  late Directory dir;
  setUp(() => dir = Directory.systemTemp.createTempSync('voice-pack-test'));
  tearDown(() => dir.deleteSync(recursive: true));

  test('ensureReady downloads a missing pack once, then loads it without downloading', () async {
    final files = _contents('v1');
    final requests = <String>[];
    final client = MockClient((request) async {
      final path = request.url.toString().substring(_base.length);
      requests.add(path);
      if (path == 'model-manifest.json') return http.Response(_manifest('pack-1', files), 200);
      return http.Response.bytes(files[path]!, 200);
    });
    final pack = VoicePackManager(client: client, directory: dir);

    final progress = <int>[];
    final first = await pack.ensureReady(baseUrl: _base, onProgress: (received, total) => progress.add(received));
    expect(first.packVersion, 'pack-1');
    expect(requests.where((path) => path.startsWith('models/')).length, 5);
    expect(progress, isNotEmpty);
    expect(await pack.isReady(first), isTrue);
    expect((await pack.savedManifest())?.packVersion, 'pack-1');

    requests.clear();
    progress.clear();
    final second = await pack.ensureReady(baseUrl: _base, onProgress: (received, total) => progress.add(received));
    expect(second.packVersion, 'pack-1');
    expect(requests, ['model-manifest.json'], reason: 'a verified pack is not downloaded again');
    expect(progress, isEmpty);
  });

  test('ensureReady loads the saved pack when the server cannot be reached', () async {
    final files = _contents('v1');
    var online = true;
    final client = MockClient((request) async {
      if (!online) throw const SocketException('offline');
      final path = request.url.toString().substring(_base.length);
      if (path == 'model-manifest.json') return http.Response(_manifest('pack-1', files), 200);
      return http.Response.bytes(files[path]!, 200);
    });
    final pack = VoicePackManager(client: client, directory: dir);
    await pack.ensureReady(baseUrl: _base);

    online = false;
    expect((await pack.ensureReady(baseUrl: _base)).packVersion, 'pack-1');
  });

  test('ensureReady reports the failure when offline with no usable saved pack', () async {
    final client = MockClient((request) async => throw const SocketException('offline'));
    final pack = VoicePackManager(client: client, directory: dir);
    await expectLater(pack.ensureReady(baseUrl: _base), throwsA(isA<SocketException>()));

    // A saved manifest whose files are damaged is not trusted either.
    final files = _contents('v1');
    File('${dir.path}/model-manifest.json').writeAsStringSync(_manifest('pack-1', files));
    Directory('${dir.path}/models').createSync();
    File('${dir.path}/models/encoder.onnx').writeAsStringSync('damaged');
    await expectLater(pack.ensureReady(baseUrl: _base), throwsA(isA<SocketException>()));
  });

  test('ensureReady replaces the pack when the server publishes new model files', () async {
    var files = _contents('v1');
    var version = 'pack-1';
    final client = MockClient((request) async {
      final path = request.url.toString().substring(_base.length);
      if (path == 'model-manifest.json') return http.Response(_manifest(version, files), 200);
      return http.Response.bytes(files[path]!, 200);
    });
    final pack = VoicePackManager(client: client, directory: dir);
    await pack.ensureReady(baseUrl: _base);

    files = _contents('v2');
    version = 'pack-2';
    final updated = await pack.ensureReady(baseUrl: _base);
    expect(updated.packVersion, 'pack-2');
    expect(await pack.isReady(updated), isTrue);
    expect(File('${dir.path}/models/tokens.txt').readAsStringSync(), 'v2:tokens.txt');
  });
}
