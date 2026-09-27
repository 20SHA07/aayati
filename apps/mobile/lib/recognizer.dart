// Wraps sherpa_onnx.OfflineRecognizer with the same config the web worker
// uses (apps/web/public/offline-recitation/recognizer-worker.js): NeMo
// transducer 3-file model, greedy search, 80-dim features at 16 kHz.
import 'dart:typed_data';

import 'package:sherpa_onnx/sherpa_onnx.dart' as sherpa_onnx;

class QuranRecognizer {
  QuranRecognizer._(this._recognizer);

  final sherpa_onnx.OfflineRecognizer _recognizer;

  static QuranRecognizer create({
    required String encoder,
    required String decoder,
    required String joiner,
    required String tokens,
  }) {
    sherpa_onnx.initBindings();
    final config = sherpa_onnx.OfflineRecognizerConfig(
      model: sherpa_onnx.OfflineModelConfig(
        transducer: sherpa_onnx.OfflineTransducerModelConfig(
          encoder: encoder,
          decoder: decoder,
          joiner: joiner,
        ),
        tokens: tokens,
        numThreads: 2,
        provider: 'cpu',
        debug: false,
        modelType: 'nemo_transducer',
      ),
      feat: const sherpa_onnx.FeatureConfig(sampleRate: 16000, featureDim: 80),
      decodingMethod: 'greedy_search',
    );
    return QuranRecognizer._(sherpa_onnx.OfflineRecognizer(config));
  }

  String transcribe(Float32List pcm16k) {
    final stream = _recognizer.createStream();
    try {
      stream.acceptWaveform(samples: pcm16k, sampleRate: 16000);
      _recognizer.decode(stream);
      return _recognizer.getResult(stream).text.trim();
    } finally {
      stream.free();
    }
  }

  void free() => _recognizer.free();
}
