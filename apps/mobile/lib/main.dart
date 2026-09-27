import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import 'capture.dart';
import 'phrase_segmenter.dart';
import 'recognizer.dart';
import 'voice_pack.dart';

void main() => runApp(const HifzApp());

class HifzApp extends StatelessWidget {
  const HifzApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Hifz recitation',
      theme: ThemeData(colorSchemeSeed: Colors.teal, useMaterial3: true),
      home: const RecitationScreen(),
    );
  }
}

class _Line {
  const _Line(this.text, this.isFinal);
  final String text;
  final bool isFinal;
}

class RecitationScreen extends StatefulWidget {
  const RecitationScreen({super.key});

  @override
  State<RecitationScreen> createState() => _RecitationScreenState();
}

class _RecitationScreenState extends State<RecitationScreen> {
  final _pack = VoicePackManager();
  final _lines = <_Line>[];

  QuranRecognizer? _recognizer;
  Capture? _capture;
  StreamSubscription<SegmentResult>? _sub;

  String _status = 'Voice pack not loaded';
  double _progress = 0;
  bool _downloading = false;
  bool _listening = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _refreshPackState();
  }

  Future<void> _refreshPackState() async {
    try {
      final manifest = await _pack.fetchManifest();
      final ready = await _pack.isReady(manifest);
      setState(() => _status =
          ready ? 'Voice pack ready (${manifest.packVersion})' : 'Voice pack needs download');
      if (ready && _recognizer == null) await _loadRecognizer();
    } catch (e) {
      setState(() => _status = 'Pack check failed: $e');
    }
  }

  Future<void> _download() async {
    setState(() {
      _downloading = true;
      _progress = 0;
      _status = 'Downloading voice pack…';
    });
    try {
      final manifest = await _pack.fetchManifest();
      await _pack.download(manifest,
          onProgress: (r, t) =>
              setState(() => _progress = t == 0 ? 0 : r / t));
      await _loadRecognizer();
      setState(() => _status = 'Voice pack ready (${manifest.packVersion})');
    } catch (e) {
      setState(() => _status = 'Download failed: $e');
    } finally {
      setState(() => _downloading = false);
    }
  }

  Future<void> _loadRecognizer() async {
    final p = await _pack.paths();
    setState(() => _status = 'Loading recognizer…');
    _recognizer = await Future(() => QuranRecognizer.create(
          encoder: p['encoder.onnx']!,
          decoder: p['decoder.onnx']!,
          joiner: p['joiner.onnx']!,
          tokens: p['tokens.txt']!,
        ));
  }

  Future<void> _toggleMic() async {
    if (_listening) {
      await _capture?.stop();
      setState(() => _listening = false);
      return;
    }
    final recognizer = _recognizer;
    if (recognizer == null) {
      setState(() => _status = 'Download the voice pack first.');
      return;
    }
    _capture = Capture(decode: (pcm) => recognizer.transcribe(pcm));
    _sub = _capture!.results.listen((r) {
      setState(() {
        if (r.text.isEmpty) return;
        if (!r.isFinal && _lines.isNotEmpty && !_lines.last.isFinal) {
          _lines[_lines.length - 1] = _Line(r.text, false);
        } else {
          _lines.add(_Line(r.text, r.isFinal));
        }
      });
    });
    try {
      await _capture!.start();
      setState(() => _listening = true);
    } catch (e) {
      setState(() => _status = '$e');
    }
  }

  Future<void> _testSample() async {
    if (_recognizer == null || _busy) return;
    setState(() {
      _busy = true;
      _status = 'Fetching sample…';
    });
    try {
      final res = await http.get(
          Uri.parse('${VoicePackManager.defaultBaseUrl}sample.wav'));
      if (res.statusCode != 200) throw Exception('HTTP ${res.statusCode}');
      final pcm = _wavToFloat(res.bodyBytes);
      setState(() => _status = 'Recognizing sample…');
      final text = await Future(() => _recognizer!.transcribe(pcm));
      setState(() {
        _lines.add(_Line(text, true));
        _status = 'Sample done (${(pcm.length / 16000).toStringAsFixed(1)} s)';
      });
    } catch (e) {
      setState(() => _status = 'Sample failed: $e');
    } finally {
      setState(() => _busy = false);
    }
  }

  /// Minimal WAV reader: PCM16, skips the header by locating the `data` chunk.
  Float32List _wavToFloat(List<int> bytes) {
    final view = ByteData.sublistView(Uint8List.fromList(bytes));
    var offset = 12;
    while (offset + 8 <= bytes.length) {
      final id = String.fromCharCode(view.getUint8(offset)) +
          String.fromCharCode(view.getUint8(offset + 1)) +
          String.fromCharCode(view.getUint8(offset + 2)) +
          String.fromCharCode(view.getUint8(offset + 3));
      final size = view.getUint32(offset + 4, Endian.little);
      if (id == 'data') {
        final start = offset + 8;
        final count = size ~/ 2;
        final pcm = Float32List(count);
        for (var i = 0; i < count; i++) {
          pcm[i] = view.getInt16(start + i * 2, Endian.little) / 32768.0;
        }
        return pcm;
      }
      offset += 8 + size + (size.isOdd ? 1 : 0);
    }
    throw const FormatException('Not a PCM16 WAV file');
  }

  @override
  void dispose() {
    _sub?.cancel();
    _capture?.dispose();
    _recognizer?.free();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Hifz recitation')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(_status),
            const SizedBox(height: 8),
            if (_downloading) LinearProgressIndicator(value: _progress),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton(
                  onPressed: _downloading ? null : _download,
                  child: const Text('Download voice pack'),
                ),
                FilledButton.tonal(
                  onPressed: _busy ? null : _toggleMic,
                  child: Text(_listening ? 'Stop' : 'Start mic'),
                ),
                OutlinedButton(
                  onPressed: _busy ? null : _testSample,
                  child: const Text('Test with sample'),
                ),
              ],
            ),
            const Divider(height: 32),
            Expanded(
              child: Directionality(
                textDirection: TextDirection.rtl,
                child: ListView(
                  children: [
                    for (final line in _lines)
                      Text(
                        line.text,
                        textAlign: TextAlign.right,
                        style: TextStyle(
                          fontSize: 24,
                          color: line.isFinal ? Colors.black : Colors.grey,
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
