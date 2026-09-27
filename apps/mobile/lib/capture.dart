// Microphone capture: 16 kHz mono PCM16 stream from `record`, converted to
// Float32 [-1, 1] and fed through PhraseSegmenter. Emits partial and final
// transcripts on `results`.
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:record/record.dart';

import 'phrase_segmenter.dart';

class Capture {
  Capture({required PhraseDecoder decode, SpeechDetector? detector})
      : _segmenter = PhraseSegmenter(decode: decode, detector: detector) {
    _detector = detector;
    if (detector == null) {
      // Equivalent of the worker's 'vad-fallback' diagnostic: the energy
      // detector still drives the session when the VAD model is missing.
      debugPrint('[recitation] vad-fallback: energy detection only');
    }
  }

  final AudioRecorder _recorder = AudioRecorder();
  final PhraseSegmenter _segmenter;
  SpeechDetector? _detector;
  StreamSubscription<Uint8List>? _sub;
  StreamController<SegmentResult>? _results;

  Stream<SegmentResult> get results =>
      (_results ??= StreamController<SegmentResult>.broadcast()).stream;

  bool get running => _sub != null;

  Future<void> start() async {
    if (running) return;
    final granted = await Permission.microphone.request();
    if (!granted.isGranted) {
      throw Exception('Microphone permission was denied.');
    }
    _segmenter.begin();
    final stream = await _recorder.startStream(
      const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: 16000,
        numChannels: 1,
        echoCancel: false,
        noiseSuppress: false,
        autoGain: false,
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
        _segmenter.acceptAudio(pcm);
        _segmenter.flushPartial();
        for (final r in _segmenter.drainResults()) {
          _results?.add(r);
        }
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
    _segmenter.decodePhrase(isFinal: true);
    _segmenter.end();
    for (final r in _segmenter.drainResults()) {
      _results?.add(r);
    }
  }

  Future<void> dispose() async {
    await stop();
    await _recorder.dispose();
    _detector?.free();
    _detector = null;
    await _results?.close();
  }
}
