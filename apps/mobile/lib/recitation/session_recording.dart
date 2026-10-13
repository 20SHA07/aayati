// Per-session microphone recordings — the mobile counterpart of the web's
// session-recordings.ts. PCM is buffered only while the "Save recitation
// audio" preference is on; finished takes are written under
// <documents>/recordings/<sessionId>/<segmentId>.wav with a JSON sidecar for
// the flag marks, and removed with their session. Nothing leaves the device.
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

import '../diagnostics/diagnostics.dart' show encodeWav;

/// One recording per microphone activation — mirrors the web's 10-minute cap.
const sessionRecordingMaxSeconds = 600;
const _maxSamples = sessionRecordingMaxSeconds * 16000;

/// PCM collector for one capture run. [noteFlag] stamps the current audio
/// position so a flagged word can be replayed from that moment.
class SessionRecordingBuffer {
  final List<Int16List> _chunks = [];
  final List<Json> _flags = [];
  int _length = 0;
  bool _active = false;

  void begin() {
    _chunks.clear();
    _flags.clear();
    _length = 0;
    _active = true;
  }

  void addPcm(Float32List samples) {
    if (!_active) return;
    final remaining = _maxSamples - _length;
    if (remaining <= 0) return;
    final kept = remaining < samples.length ? remaining : samples.length;
    final chunk = Int16List(kept);
    for (var i = 0; i < kept; i++) {
      final value = samples[i];
      chunk[i] =
          value >= 1 ? 32767 : value <= -1 ? -32768 : (value * 32768).round();
    }
    _chunks.add(chunk);
    _length += kept;
  }

  void noteFlag(String wordKey) {
    if (!_active) return;
    _flags.add({'wordKey': wordKey, 'atSeconds': _length / 16000});
  }

  /// Ends the take; null when nothing was captured.
  SessionRecordingTake? take() {
    _active = false;
    if (_length == 0) {
      _chunks.clear();
      _flags.clear();
      return null;
    }
    final pcm = Int16List(_length);
    var offset = 0;
    for (final chunk in _chunks) {
      pcm.setRange(offset, offset + chunk.length, chunk);
      offset += chunk.length;
    }
    final result = SessionRecordingTake(
        encodeWav(pcm, 16000), _length / 16000, List.of(_flags));
    _chunks.clear();
    _flags.clear();
    _length = 0;
    return result;
  }
}

class SessionRecordingTake {
  const SessionRecordingTake(this.wav, this.seconds, this.flags);
  final Uint8List wav;
  final double seconds;
  final List<Json> flags;
}

/// Metadata for one saved clip; the WAV itself stays on disk.
class SessionRecordingInfo {
  const SessionRecordingInfo({
    required this.sessionId,
    required this.segmentId,
    required this.path,
    required this.startedAt,
    required this.seconds,
    required this.flags,
  });
  final String sessionId;
  final String segmentId;
  final String path;
  final String startedAt;
  final double seconds;
  final List<Json> flags;
}

class SessionRecordingStore {
  SessionRecordingStore._(this._root);

  final Directory _root;
  static SessionRecordingStore? _shared;

  static Future<SessionRecordingStore> open() async {
    final existing = _shared;
    if (existing != null) return existing;
    final documents = await getApplicationDocumentsDirectory();
    return _shared =
        SessionRecordingStore._(Directory('${documents.path}/recordings'));
  }

  /// Test seam: a store over an arbitrary directory.
  @visibleForTesting
  factory SessionRecordingStore.at(Directory directory) =>
      SessionRecordingStore._(directory);

  Directory _sessionDir(String sessionId) =>
      Directory('${_root.path}/$sessionId');

  /// Writes the WAV and its flag sidecar. Returns false when storage fails —
  /// recording is best-effort and never blocks recognition.
  Future<bool> save({
    required String sessionId,
    required String segmentId,
    required String startedAt,
    required SessionRecordingTake take,
  }) async {
    try {
      final dir = _sessionDir(sessionId);
      await dir.create(recursive: true);
      await File('${dir.path}/$segmentId.wav')
          .writeAsBytes(take.wav, flush: true);
      await File('${dir.path}/$segmentId.json').writeAsString(jsonEncode({
        'sessionId': sessionId,
        'segmentId': segmentId,
        'startedAt': startedAt,
        'seconds': take.seconds,
        'flags': take.flags,
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<List<SessionRecordingInfo>> forSession(String sessionId) async {
    final dir = _sessionDir(sessionId);
    final out = <SessionRecordingInfo>[];
    try {
      await for (final entry in dir.list()) {
        if (entry is! File || !entry.path.endsWith('.json')) continue;
        final decoded = jsonDecode(await entry.readAsString());
        if (decoded is! Map) continue;
        final segmentId = decoded['segmentId'];
        if (segmentId is! String) continue;
        final wav = File('${dir.path}/$segmentId.wav');
        if (!wav.existsSync()) continue;
        out.add(SessionRecordingInfo(
          sessionId: sessionId,
          segmentId: segmentId,
          path: wav.path,
          startedAt: decoded['startedAt'] as String? ?? '',
          seconds: (decoded['seconds'] as num?)?.toDouble() ?? 0,
          flags: (decoded['flags'] as List? ?? const [])
              .whereType<Map>()
              .map((flag) => flag.cast<String, dynamic>())
              .toList(),
        ));
      }
    } catch (_) {
      return const [];
    }
    out.sort((a, b) => a.startedAt.compareTo(b.startedAt));
    return out;
  }

  /// Removes every clip belonging to [sessionId] (called when the session is
  /// deleted; undoing a session restore cannot bring audio back).
  Future<void> deleteSession(String sessionId) async {
    try {
      final dir = _sessionDir(sessionId);
      if (dir.existsSync()) await dir.delete(recursive: true);
    } catch (_) {}
  }

  /// Removes all saved recitation audio ("Delete All Audio Data").
  Future<void> deleteAll() async {
    try {
      if (_root.existsSync()) await _root.delete(recursive: true);
    } catch (_) {}
  }
}
