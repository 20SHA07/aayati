// Opt-in in-memory diagnostic capture for one recitation session — a Dart
// port of apps/web/app/recitation-diagnostics.ts. Nothing touches storage or
// the network; files are produced only by an explicit export so a failing
// session can be handed over for offline replay.
import 'dart:convert';
import 'dart:typed_data';

const diagnosticMaxSeconds = 600;
const _maxSamples = diagnosticMaxSeconds * 16000;

class RecitationDiagnosticsRecorder {
  Stopwatch _clock = Stopwatch();
  bool _running = false;
  bool _finished = false;
  Map<String, dynamic> _meta = {};
  final List<Int16List> _chunks = [];
  int _length = 0;
  int _dropped = 0;
  final List<Map<String, dynamic>> _events = [];
  int _endedAt = 0;

  void begin(Map<String, dynamic> meta) {
    _clock = Stopwatch()..start();
    _running = true;
    _finished = false;
    _meta = Map.of(meta);
    _chunks.clear();
    _length = 0;
    _dropped = 0;
    _events.clear();
    _endedAt = 0;
  }

  void setMeta(Map<String, dynamic> partial) {
    if (_running) _meta.addAll(partial);
  }

  void addPcm(Float32List samples) {
    if (!_running || _finished) return;
    _endedAt = _clock.elapsedMilliseconds;
    final remaining = _maxSamples - _length;
    if (remaining <= 0) {
      _dropped += samples.length;
      return;
    }
    final kept =
        remaining < samples.length ? remaining : samples.length;
    _dropped += samples.length - kept;
    final chunk = Int16List(kept);
    for (var i = 0; i < kept; i++) {
      final value = samples[i];
      chunk[i] =
          value >= 1 ? 32767 : value <= -1 ? -32768 : (value * 32768).round();
    }
    _chunks.add(chunk);
    _length += kept;
  }

  void event(String kind, [Map<String, dynamic>? data]) {
    if (!_running) return;
    _events.add({
      't': _clock.elapsedMilliseconds.toDouble(),
      'kind': kind,
      ...?data,
    });
  }

  bool get active => _running && !_finished;
  bool get hasData => _running && (_length > 0 || _events.isNotEmpty);
  double get seconds => _length / 16000;
  int get eventCount => _events.length;

  void finish() {
    if (!_running || _finished) return;
    _finished = true;
    _endedAt = _clock.elapsedMilliseconds;
  }

  Int16List _pcm() {
    final pcm = Int16List(_length);
    var offset = 0;
    for (final chunk in _chunks) {
      pcm.setRange(offset, offset + chunk.length, chunk);
      offset += chunk.length;
    }
    return pcm;
  }

  String exportJson() {
    final baseName = _meta['baseName'] ?? 'diagnostic';
    return jsonEncode({
      'version': 1,
      'meta': {..._meta, 'recordedMs': _endedAt},
      'audio': {
        'sampleRate': 16000,
        'samples': _length,
        'seconds': seconds,
        'droppedSamples': _dropped,
        'wavFileName': '$baseName.wav',
      },
      'events': _events,
    });
  }

  Uint8List? exportWav() {
    if (_length == 0) return null;
    return encodeWav(_pcm(), 16000);
  }
}

/// PCM16 mono WAV encoder — identical layout to the web's `encodeWav`.
Uint8List encodeWav(Int16List pcm, int sampleRate) {
  final dataBytes = pcm.length * 2;
  final wav = Uint8List(44 + dataBytes);
  final view = ByteData.sublistView(wav);
  void ascii(int offset, String text) {
    for (var i = 0; i < text.length; i++) {
      wav[offset + i] = text.codeUnitAt(i);
    }
  }

  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, Endian.little);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, Endian.little);
  view.setUint16(20, 1, Endian.little);
  view.setUint16(22, 1, Endian.little);
  view.setUint32(24, sampleRate, Endian.little);
  view.setUint32(28, sampleRate * 2, Endian.little);
  view.setUint16(32, 2, Endian.little);
  view.setUint16(34, 16, Endian.little);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, Endian.little);
  for (var i = 0; i < pcm.length; i++) {
    view.setInt16(44 + i * 2, pcm[i], Endian.little);
  }
  return wav;
}
