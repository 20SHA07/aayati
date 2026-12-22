// Microphone capture: 16 kHz mono PCM16 stream from `record`, converted to
// Float32 [-1, 1] and fed through PhraseSegmenter. Emits partial and final
// transcripts on `results`.
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:record/record.dart';

import 'phrase_segmenter.dart';
import 'recognition_worker.dart';

class Capture {
  Capture(this._worker);

  /// Owns the recognizer and segmenter; it outlives this capture.
  final RecognitionWorker _worker;

  final AudioRecorder _recorder = AudioRecorder();
  StreamSubscription<Uint8List>? _sub;
  StreamSubscription<SegmentResult>? _heard;
  StreamController<SegmentResult>? _results;

  /// Optional diagnostics tap: receives each Float32 PCM chunk (16 kHz mono)
  /// as it arrives. Set by the reader when recitation diagnostics are on.
  void Function(Float32List pcm)? onPcm;

  Stream<SegmentResult> get results =>
      (_results ??= StreamController<SegmentResult>.broadcast()).stream;

  bool get running => _sub != null;

  /// [rawMicrophone] mirrors the web's "Raw microphone" diagnostic toggle:
  /// when true the platform's echo cancellation / noise suppression / gain
  /// are disabled; the default applies the platform processing.
  Future<void> start({bool rawMicrophone = false}) async {
    if (running) return;
    final granted = await Permission.microphone.request();
    if (!granted.isGranted) {
      throw Exception('Microphone permission was denied.');
    }
    _worker.begin();
    _heard ??= _worker.results.listen((r) => _results?.add(r),
        onError: (Object e) => _results?.addError(e));
    final stream = await _recorder.startStream(
      RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: 16000,
        numChannels: 1,
        echoCancel: !rawMicrophone,
        noiseSuppress: !rawMicrophone,
        autoGain: !rawMicrophone,
      ),
    );
    _sub = stream.listen(
      (bytes) {
        final count = bytes.lengthInBytes ~/ 2;
        final pcm = Float32List(count);
        final view = ByteData.sublistView(bytes);
        for (var i = 0; i < count; i++) {
          pcm[i] = view.getInt16(i * 2, Endian.little) / 32768.0;
        }
        onPcm?.call(pcm);
        _worker.accept(pcm);
      },
      onError: (Object e) {
        _results?.addError(e is Exception ? e : Exception('$e'));
      },
    );
  }

  Future<void> stop() async {
    if (!running) return;
    await _sub?.cancel();
    _sub = null;
    await _recorder.stop();
    await _worker.finish();
    // Let the last result reach the listeners before the caller moves on.
    await Future<void>.delayed(Duration.zero);
  }

  Future<void> dispose() async {
    await stop();
    await _recorder.dispose();
    await _heard?.cancel();
    _heard = null;
    await _results?.close();
  }
}
