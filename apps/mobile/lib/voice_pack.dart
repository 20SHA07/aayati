// Voice-pack downloader: mirrors packages/voice-pack/offline-recitation/
// model-manifest.json rules — size + SHA-256 verification, only the model
// files and tokens.txt are fetched (the runtime/* WASM files are web-only).
// Files already on disk with a matching hash are skipped.
import 'dart:convert';
import 'dart:io';

import 'package:convert/convert.dart';
import 'package:crypto/crypto.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

class PackFile {
  const PackFile({required this.path, required this.size, required this.sha256});
  final String path;
  final int size;
  final String sha256;
}

class PackManifest {
  const PackManifest({required this.packVersion, required this.files});
  final String packVersion;
  final List<PackFile> files;
}

final _packPath = RegExp(r'^(?:models|runtime)/[a-zA-Z0-9._-]+$');
final _sha = RegExp(r'^[a-f0-9]{64}$');

PackManifest validateManifest(dynamic value) {
  if (value is! Map<String, dynamic> ||
      value['packVersion'] is! String ||
      !RegExp(r'^[a-zA-Z0-9][a-zA-Z0-9._-]{0,149}$').hasMatch(value['packVersion']) ||
      value['packVersion'] == 'bootstrap' ||
      value['files'] is! List ||
      (value['files'] as List).isEmpty ||
      (value['files'] as List).length > 32) {
    throw const FormatException('The voice pack manifest is invalid.');
  }
  final files = <PackFile>[];
  final seen = <String>{};
  for (final f in value['files'] as List) {
    if (f is! Map ||
        f['path'] is! String ||
        !_packPath.hasMatch(f['path']) ||
        !seen.add(f['path']) ||
        f['size'] is! int ||
        f['size'] < 1 ||
        f['size'] > 1024 * 1024 * 1024 ||
        f['sha256'] is! String ||
        !_sha.hasMatch(f['sha256'])) {
      throw const FormatException('The voice pack manifest is invalid.');
    }
    files.add(PackFile(path: f['path'], size: f['size'], sha256: f['sha256']));
  }
  return PackManifest(
      packVersion: value['packVersion'], files: files);
}

class VoicePackManager {
  VoicePackManager({http.Client? client, this.directory})
      : _client = client ?? http.Client();

  final http.Client _client;

  /// Test seam: where the pack lives instead of the app documents directory.
  final Directory? directory;

  /// Base URL serving the pack contents; ends with a slash.
  static const defaultBaseUrl =
      String.fromEnvironment('VOICE_PACK_URL', defaultValue: 'http://10.0.2.2:3000/offline-recitation/');

  static const _needed = {'models/encoder.onnx', 'models/decoder.onnx', 'models/joiner.onnx', 'models/tokens.txt', 'models/silero_vad.onnx'};

  Future<Directory> packDir() async {
    final dir = directory ??
        Directory('${(await getApplicationDocumentsDirectory()).path}/voice-pack');
    await dir.create(recursive: true);
    return dir;
  }

  Future<String> _fetchManifestBody(String baseUrl) async {
    final res = await _client.get(Uri.parse('${baseUrl}model-manifest.json'));
    if (res.statusCode != 200) {
      throw HttpException('Manifest fetch failed: HTTP ${res.statusCode}');
    }
    return res.body;
  }

  Future<PackManifest> fetchManifest({String baseUrl = defaultBaseUrl}) async =>
      validateManifest(jsonDecode(await _fetchManifestBody(baseUrl)));

  /// The manifest saved with the last pack that was made ready, or null.
  Future<PackManifest?> savedManifest() async {
    try {
      final file = File('${(await packDir()).path}/model-manifest.json');
      if (!await file.exists()) return null;
      return validateManifest(jsonDecode(await file.readAsString()));
    } catch (_) {
      return null;
    }
  }

  /// Makes the pack usable without asking: a verified pack is used as is, a
  /// missing or outdated one is downloaded. When the server cannot be reached
  /// a saved, verified pack still loads; otherwise the fetch error is rethrown.
  Future<PackManifest> ensureReady(
      {String baseUrl = defaultBaseUrl,
      void Function(int received, int total)? onProgress}) async {
    final String body;
    try {
      body = await _fetchManifestBody(baseUrl);
    } catch (_) {
      final saved = await savedManifest();
      if (saved != null && await isReady(saved)) return saved;
      rethrow;
    }
    final manifest = validateManifest(jsonDecode(body));
    if (!await isReady(manifest)) {
      await download(manifest, baseUrl: baseUrl, onProgress: onProgress);
    }
    await File('${(await packDir()).path}/model-manifest.json').writeAsString(body);
    return manifest;
  }

  Future<String> _sha256Of(File file) async {
    final sink = AccumulatorSink<Digest>();
    final out = sha256.startChunkedConversion(sink);
    await for (final chunk in file.openRead()) {
      out.add(chunk);
    }
    out.close();
    return sink.events.single.toString();
  }

  Future<bool> fileOk(Directory dir, PackFile f) async {
    final file = File('${dir.path}/${f.path}');
    if (!await file.exists() || await file.length() != f.size) return false;
    return await _sha256Of(file) == f.sha256;
  }

  /// Downloads and verifies every model file. [onProgress] receives
  /// (received, total) bytes across the whole pack.
  Future<void> download(PackManifest manifest,
      {String baseUrl = defaultBaseUrl,
      void Function(int received, int total)? onProgress}) async {
    final dir = await packDir();
    final wanted = manifest.files.where((f) => _needed.contains(f.path)).toList();
    final total = wanted.fold<int>(0, (s, f) => s + f.size);
    var received = 0;
    onProgress?.call(received, total);
    for (final f in wanted) {
      final dest = File('${dir.path}/${f.path}');
      if (await fileOk(dir, f)) {
        received += f.size;
        onProgress?.call(received, total);
        continue;
      }
      await dest.parent.create(recursive: true);
      final tmp = File('${dest.path}.part');
      final request = http.Request('GET', Uri.parse('$baseUrl${f.path}'));
      final response = await _client.send(request);
      if (response.statusCode != 200) {
        throw HttpException('Download failed for ${f.path}: HTTP ${response.statusCode}');
      }
      final sink = tmp.openWrite();
      var got = 0;
      await for (final chunk in response.stream) {
        sink.add(chunk);
        got += chunk.length;
        onProgress?.call(received + got, total);
      }
      await sink.close();
      if (got != f.size) {
        await tmp.delete();
        throw HttpException('Download incomplete for ${f.path}: $got/${f.size} bytes.');
      }
      if (await _sha256Of(tmp) != f.sha256) {
        await tmp.delete();
        throw const HttpException('The voice pack failed its integrity check.');
      }
      await tmp.rename(dest.path);
      received += f.size;
      onProgress?.call(received, total);
    }
  }

  /// True when every model file is present with the correct size + hash.
  Future<bool> isReady(PackManifest manifest) async {
    final dir = await packDir();
    for (final f in manifest.files.where((f) => _needed.contains(f.path))) {
      if (!await fileOk(dir, f)) return false;
    }
    return true;
  }

  /// Local paths for the recognizer config.
  Future<Map<String, String>> paths() async {
    final dir = await packDir();
    return {
      for (final name in const ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt', 'silero_vad.onnx'])
        name: '${dir.path}/models/$name',
    };
  }

  /// Deletes the downloaded pack (models + manifest) so the next download
  /// starts clean.
  Future<void> remove() async {
    final dir = directory ??
        Directory('${(await getApplicationDocumentsDirectory()).path}/voice-pack');
    if (await dir.exists()) await dir.delete(recursive: true);
  }
}
