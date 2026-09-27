// Phrase segmentation ported from apps/web/public/offline-recitation/
// recognizer-worker.js. Pure Dart, no platform dependencies — the mic plugin
// feeds Float32 PCM chunks and a caller-supplied decoder turns phrases into
// text. Identical tuning constants and control flow.
import 'dart:math';
import 'dart:typed_data';

class SegmentTuning {
  const SegmentTuning({
    this.partialMinSeconds = 0.8,
    this.partialMaxSeconds = 8,
    this.maxPhraseSeconds = 30,
    this.silenceEndpointSeconds = 0.64,
    this.longPhraseSeconds = 4,
    this.longPhraseSilenceEndpointSeconds = 0.28,
  });
  final double partialMinSeconds;
  final double partialMaxSeconds;
  final double maxPhraseSeconds;
  final double silenceEndpointSeconds;
  final double longPhraseSeconds;
  final double longPhraseSilenceEndpointSeconds;
}

class SegmentResult {
  const SegmentResult(
      {required this.text,
      required this.isFinal,
      required this.pcm,
      required this.utteranceId});
  final String text;
  final bool isFinal;
  final Float32List pcm;

  /// Stable id shared by an utterance's partials and its single final —
  /// required by QuranTranscriptAligner/QuranRecitationLocator.
  final String utteranceId;
}

typedef PhraseDecoder = String Function(Float32List pcm);

class PhraseSegmenter {
  PhraseSegmenter({required this.decode, this.tuning = const SegmentTuning(), this.now});

  /// Decodes a full phrase; returns its transcript. Called for partials and finals.
  final PhraseDecoder decode;
  final SegmentTuning tuning;

  /// Injectable clock in milliseconds (tests). Defaults to Stopwatch wall time.
  final double Function()? now;

  static const int sampleRate = 16000;
  static const int blockSamples = 320; // 20 ms energy blocks

  late final Float32List _phrase =
      Float32List((sampleRate * tuning.maxPhraseSeconds).round());
  int _phraseLength = 0;
  int _lastDecodeLength = 0;
  int _trailingSilence = 0;
  bool _hasSpeech = false;
  int _speechSamples = 0;
  int _candidateSpeech = 0;
  bool _partialPending = false;
  int _decodeInterval = (sampleRate * 0.8).round();
  double _lastInferenceMs = 0;
  final List<double> _energyHistory = [];
  double _noiseFloor = 0.00006;
  double _voiceLevel = 0;
  int _energyFrames = 0;
  String _lastText = '';
  int _utteranceCounter = 0;
  double _lastGain = 1;
  bool _active = false;

  final _results = <SegmentResult>[];

  /// Results since the last [drainResults] call — tests inspect this buffer;
  /// the UI layer wraps it with a broadcast Stream.
  List<SegmentResult> drainResults() {
    final out = List<SegmentResult>.of(_results);
    _results.clear();
    return out;
  }

  int get phraseLength => _phraseLength;

  void begin() {
    _active = true;
    _energyHistory.clear();
    _noiseFloor = 0.00006;
    _decodeInterval = (sampleRate * tuning.partialMinSeconds).round();
    _lastInferenceMs = 0;
    _resetPhrase();
  }

  void end() => _active = false;

  void _resetPhrase() {
    _phraseLength = 0;
    _lastDecodeLength = 0;
    _trailingSilence = 0;
    _hasSpeech = false;
    _speechSamples = 0;
    _candidateSpeech = 0;
    _partialPending = false;
    _energyHistory.clear();
    _voiceLevel = 0;
    _energyFrames = 0;
    _decodeInterval = (sampleRate * tuning.partialMinSeconds).round();
    _lastText = '';
    _utteranceCounter++; // next phrase is a new utterance
  }

  bool _frameHasSpeech(Float32List block) {
    double sum = 0, square = 0;
    for (final s in block) {
      sum += s;
      square += s * s;
    }
    final mean = sum / block.length;
    final rms = sqrt(max(0.0, square / block.length - mean * mean));
    _energyHistory.add(rms);
    _energyFrames += 1;
    if (_energyHistory.length > 150) _energyHistory.removeAt(0);
    if (_energyHistory.length >= 25 && _energyFrames % 5 == 0) {
      final sorted = List<double>.of(_energyHistory)..sort();
      final quiet = max(0.00004, sorted[(sorted.length * 0.15).floor()]);
      _noiseFloor =
          _hasSpeech ? min(_noiseFloor, quiet) : _noiseFloor * 0.7 + quiet * 0.3;
      _voiceLevel = sorted[(sorted.length * 0.9).floor()];
    }
    return rms >=
        max(
            0.0002,
            max(_noiseFloor * (_hasSpeech ? 2.2 : 3.2),
                _hasSpeech ? _voiceLevel * 0.18 : 0.0));
  }

  Float32List _recognitionPcm() {
    final samples = _phrase.sublist(0, _phraseLength);
    double peak = 0;
    for (final s in samples) {
      peak = max(peak, s.abs());
    }
    _lastGain = peak > 0 ? min(32.0, max(1.0, 0.5 / peak)) : 1;
    if (_lastGain == 1) return Float32List.fromList(samples);
    return Float32List.fromList(samples.map((s) => s * _lastGain).toList());
  }

  double _now() => now?.call() ?? DateTime.now().millisecondsSinceEpoch.toDouble();

  void decodePhrase({required bool isFinal}) {
    _partialPending = false;
    if (!_active || _phraseLength == 0) return;
    if (!_hasSpeech && _lastText.isEmpty) {
      if (isFinal) _resetPhrase();
      return;
    }
    var text = '';
    // Silence-only audio never reaches the recognizer.
    Float32List pcm = Float32List(0);
    if (_hasSpeech && _phraseLength >= sampleRate * 0.35) {
      final began = _now();
      pcm = _recognitionPcm();
      text = decode(pcm).trim();
      _lastInferenceMs = _now() - began;
      // Leave headroom for capture and final decoding; never repeatedly decode
      // obsolete prefixes faster than the CPU can consume them.
      _decodeInterval = max(
          sampleRate * tuning.partialMinSeconds,
          min(sampleRate * tuning.partialMaxSeconds,
                  (_lastInferenceMs * sampleRate / 1000 * 2.5).ceil().toDouble()))
          .round();
    }
    if (isFinal || text != _lastText) {
      _results.add(SegmentResult(
          text: text,
          isFinal: isFinal,
          pcm: pcm,
          utteranceId: 'u$_utteranceCounter'));
      _lastText = text;
    }
    _lastDecodeLength = _phraseLength;
    if (isFinal) _resetPhrase();
  }

  /// The UI calls this after queued PCM has been appended — the equivalent of
  /// the worker's coalesced setTimeout partial.
  void flushPartial() {
    if (_partialPending && _active) decodePhrase(isFinal: false);
  }

  void acceptAudio(Float32List samples) {
    var offset = 0;
    while (offset < samples.length) {
      final end = min(offset + blockSamples, samples.length);
      final block = samples.sublist(offset, end);
      if (_phraseLength + block.length > _phrase.length) {
        decodePhrase(isFinal: true);
      }
      _phrase.setRange(_phraseLength, _phraseLength + block.length, block);
      _phraseLength += block.length;
      final speech = _frameHasSpeech(block);
      if (speech) {
        _candidateSpeech += block.length;
        if (!_hasSpeech && _candidateSpeech >= sampleRate * 0.06) {
          _hasSpeech = true;
        }
        _trailingSilence = 0;
        _speechSamples += block.length;
      } else {
        _trailingSilence += block.length;
        _candidateSpeech = 0;
      }
      // Normal pauses settle at 640 ms; long phrases can settle at a 280 ms
      // valley once enough context exists.
      final pauseLength = _phraseLength >= sampleRate * tuning.longPhraseSeconds
          ? sampleRate * tuning.longPhraseSilenceEndpointSeconds
          : sampleRate * tuning.silenceEndpointSeconds;
      if (_hasSpeech &&
          _speechSamples >= sampleRate * 0.12 &&
          _trailingSilence >= pauseLength &&
          _phraseLength >= sampleRate * 0.8) {
        final count = max(1, (_trailingSilence / blockSamples).floor());
        final quietFrames =
            List<double>.of(_energyHistory.sublist(max(0, _energyHistory.length - count)))
              ..sort();
        if (quietFrames.isNotEmpty && _voiceLevel > 0) {
          _noiseFloor = max(0.00004,
              min(_voiceLevel * 0.08, quietFrames[(quietFrames.length / 2).floor()]));
        }
        decodePhrase(isFinal: true);
      } else if (!_hasSpeech && _phraseLength > sampleRate) {
        // Retain a brief lead-in; do not grow a buffer while the room is quiet.
        _phrase.setRange(0, blockSamples * 10,
            _phrase.sublist(_phraseLength - 3200, _phraseLength));
        _phraseLength = 3200;
        _lastDecodeLength = 0;
      }
      offset = end;
    }
    if (!_partialPending &&
        _hasSpeech &&
        _phraseLength - _lastDecodeLength >= _decodeInterval) {
      _partialPending = true;
    }
  }
}
