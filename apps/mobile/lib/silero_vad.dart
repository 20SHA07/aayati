// Silero VAD wrapper matching the web worker's createVad configuration
// (recognizer-worker.js): threshold 0.5, minSilence 0.5 s, minSpeech 0.1 s,
// window 512, maxSpeech 30 s, 40 s circular buffer at 16 kHz.
import 'dart:typed_data';

import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa_onnx;

import 'phrase_segmenter.dart';

class SileroSpeechDetector implements SpeechDetector {
  SileroSpeechDetector(String modelPath) {
    sherpa_onnx.initBindings();
    _vad = sherpa_onnx.VoiceActivityDetector(
      config: sherpa_onnx.VadModelConfig(
        sileroVad: sherpa_onnx.SileroVadModelConfig(
          model: modelPath,
          threshold: 0.5,
          minSilenceDuration: 0.5,
          minSpeechDuration: 0.1,
          windowSize: 512,
          maxSpeechDuration: 30,
        ),
        tenVad: const sherpa_onnx.TenVadModelConfig(model: ''),
        sampleRate: 16000,
        numThreads: 1,
        provider: 'cpu',
        debug: false,
      ),
      bufferSizeInSeconds: 40,
    );
  }

  late final sherpa_onnx.VoiceActivityDetector _vad;

  @override
  void accept(Float32List block) => _vad.acceptWaveform(block);

  @override
  bool get isDetected => _vad.isDetected();

  @override
  bool drainEnded() {
    var ended = false;
    while (!_vad.isEmpty()) {
      _vad.pop();
      ended = true;
    }
    return ended;
  }

  @override
  void reset() => _vad.reset();

  @override
  void free() => _vad.free();
}
