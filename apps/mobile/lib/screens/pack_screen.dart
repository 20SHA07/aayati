import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../capture.dart';
import '../mushaf/mushaf_script.dart';
import '../phrase_segmenter.dart';
import '../reader_prefs.dart';
import '../recognizer.dart';
import '../silero_vad.dart';
import '../tajweed/tajweed.dart';
import '../voice_pack.dart';

/// First-run / settings surface: voice-pack download, recognizer warm-up, and
/// the bundled sample.wav smoke test. Reached from the reader overflow menu.

class _Line {
  const _Line(this.text, this.isFinal);
  final String text;
  final bool isFinal;
}

class RecitationScreen extends StatefulWidget {
  const RecitationScreen(
      {super.key,
      this.script,
      this.onScriptChanged,
      this.prefs,
      this.onPrefsChanged});

  /// Currently selected mushaf script; choosing another in the selector below
  /// reports it to the reader so pages/fonts reload from the new script.
  final MushafScript? script;
  final ValueChanged<MushafScript>? onScriptChanged;

  /// Reader preferences (reading mode, tajweed colours, listening options);
  /// changes are reported so the reader persists them.
  final ReaderPrefs? prefs;
  final ValueChanged<ReaderPrefs>? onPrefsChanged;

  @override
  State<RecitationScreen> createState() => _RecitationScreenState();
}

class _RecitationScreenState extends State<RecitationScreen> {
  final _pack = VoicePackManager();
  final _lines = <_Line>[];

  QuranRecognizer? _recognizer;
  SpeechDetector? _detector;
  Map<String, String> _paths = const {};
  Capture? _capture;
  StreamSubscription<SegmentResult>? _sub;

  String _status = 'Voice pack not loaded';
  double _progress = 0;
  bool _downloading = false;
  bool _listening = false;
  bool _busy = false;
  List<MushafScript> _scripts = const [];
  late MushafScript _script = widget.script ?? fallbackScript;

  @override
  void initState() {
    super.initState();
    _refreshPackState();
    MushafManifest.load().then((manifest) {
      if (mounted) setState(() => _scripts = manifest.scripts);
    });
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
    _paths = await _pack.paths();
    setState(() => _status = 'Loading recognizer…');
    _recognizer = await Future(() => QuranRecognizer.create(
          encoder: _paths['encoder.onnx']!,
          decoder: _paths['decoder.onnx']!,
          joiner: _paths['joiner.onnx']!,
          tokens: _paths['tokens.txt']!,
        ));
    // Silero VAD is optional: a missing file or a failed construction falls
    // back to the energy-only path (the segmenter logs 'vad-fallback').
    try {
      _detector = await Future(() => SileroSpeechDetector(_paths['silero_vad.onnx']!));
    } catch (_) {
      _detector = null;
    }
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
    _capture =
        Capture(decode: (pcm) => recognizer.transcribe(pcm), detector: _detector);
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
      final result = await Future(() => _recognizer!.transcribe(pcm));
      final text = result.text;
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
            if (_scripts.isNotEmpty) ...[
              const SizedBox(height: 8),
              DropdownButtonFormField<String>(
                initialValue: _script.id,
                decoration: const InputDecoration(labelText: 'Mushaf script'),
                items: [
                  for (final script in _scripts)
                    DropdownMenuItem(
                        value: script.id,
                        child: Text(
                            '${script.name} (${script.pages} pages)')),
                ],
                onChanged: (id) {
                  final script =
                      _scripts.firstWhere((entry) => entry.id == id);
                  setState(() => _script = script);
                  widget.onScriptChanged?.call(script);
                },
              ),
            ],
            if (widget.prefs != null) ...[
              const SizedBox(height: 8),
              SwitchListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: const Text('Quran Text reading mode'),
                subtitle: const Text(
                    'Flowing Unicode text (Noto Naskh) instead of page glyphs'),
                value: widget.prefs!.readingMode == ReadingMode.text,
                onChanged: (value) {
                  widget.prefs!.readingMode =
                      value ? ReadingMode.text : ReadingMode.book;
                  widget.onPrefsChanged?.call(widget.prefs!);
                },
              ),
              SwitchListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: const Text('Tajweed colours'),
                subtitle: const Text(
                    'Colour letters by tajweed rule in Quran Text mode'),
                value: widget.prefs!.tajweedColors,
                onChanged: widget.prefs!.readingMode == ReadingMode.text
                    ? (value) {
                        widget.prefs!.tajweedColors = value;
                        widget.onPrefsChanged?.call(widget.prefs!);
                      }
                    : null,
              ),
              SwitchListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: const Text('Hidden verses (memorization)'),
                subtitle: const Text(
                    'Mask words until you recite them — tap a bar to reveal a hint'),
                value: widget.prefs!.hiddenVerses,
                onChanged: (value) {
                  widget.prefs!.hiddenVerses = value;
                  widget.onPrefsChanged?.call(widget.prefs!);
                },
              ),
              SwitchListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: const Text('Hide verse markers'),
                subtitle: const Text(
                    'Also mask ayah-end markers while hidden verses are on'),
                value: widget.prefs!.hideMarkers,
                onChanged: widget.prefs!.hiddenVerses
                    ? (value) {
                        widget.prefs!.hideMarkers = value;
                        widget.onPrefsChanged?.call(widget.prefs!);
                      }
                    : null,
              ),
              if (widget.prefs!.readingMode == ReadingMode.text)
                ExpansionTile(
                  dense: true,
                  tilePadding: EdgeInsets.zero,
                  title: const Text('Tajweed legend'),
                  children: [
                    for (final entry in tajweedLegend)
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: CircleAvatar(
                          radius: 8,
                          backgroundColor:
                              tajweedColors[entry.rule] ?? Colors.transparent,
                        ),
                        title: Text(entry.name),
                        subtitle: Text(entry.note),
                      ),
                  ],
                ),
            ],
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
