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
    this.speechDetector = 'silero',
    this.commitAfterSeconds = 6,
  });
  final double partialMinSeconds;
  final double partialMaxSeconds;
  final double maxPhraseSeconds;
  final double silenceEndpointSeconds;
  final double longPhraseSeconds;
  final double longPhraseSilenceEndpointSeconds;
  final String speechDetector;
  final double commitAfterSeconds;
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

/// What a decoder returns for one phrase window. The sherpa Dart binding
/// exposes text/tokens/timestamps but no token durations (1.13.8), so
/// [durations] may be null; the commit cut then treats a token's end as its
/// start, matching the worker's missing-durations fallback.
class RecognitionResult {
  const RecognitionResult(
      {required this.text, this.tokens, this.timestamps, this.durations});
  final String text;
  final List<String>? tokens;
  final List<double>? timestamps;
  final List<double>? durations;
}

typedef PhraseDecoder = RecognitionResult Function(Float32List pcm);

/// Optional VAD plugged into the segmenter — the same shape the web worker's
/// sherpa segment-level VAD exposes (no per-window probabilities).
abstract class SpeechDetector {
  /// Feed one 20 ms block; partial windows are buffered internally.
  void accept(Float32List block);

  /// True while a speech segment is in progress.
  bool get isDetected;

  /// Drains finished segments; returns true if any were queued.
  bool drainEnded();

  void reset();
  void free();
}

class PhraseSegmenter {
  PhraseSegmenter(
      {required this.decode,
      this.tuning = const SegmentTuning(),
      this.detector,
      this.now});

  /// Decodes a full phrase; returns its transcript. Called for partials and finals.
  final PhraseDecoder decode;
  final SegmentTuning tuning;

  /// Silero VAD when available; null keeps the adaptive-energy path.
  final SpeechDetector? detector;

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
  // Set when the energy rule fired at least once during the current phrase; a
  // phrase voiced only by the VAD must prove its level before it is decoded —
  // a stale VAD segment can otherwise onset on the silence after a reset.
  bool _energySeen = false;
  double _phrasePeakRms = 0;
  // Loudest voice level observed this session; survives phrase resets so a
  // noise-only phrase can be measured against real speech, not the
  // recalibrated floor of its own quiet tail.
  double _sessionVoiceLevel = 0;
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
  bool _diagnostics = false;

  final _results = <SegmentResult>[];
  final _diagnosticsBuffer = <Map<String, Object?>>[];

  /// Results since the last [drainResults] call — tests inspect this buffer;
  /// the UI layer wraps it with a broadcast Stream.
  List<SegmentResult> drainResults() {
    final out = List<SegmentResult>.of(_results);
    _results.clear();
    return out;
  }

  /// Diagnostics since the last call; event names match the worker's
  /// diagnostic messages (speech-onset, endpoint, decode, vad-segment,
  /// vad-fallback, vad-rescue-rejected, commit, skip-decode).
  List<Map<String, Object?>> drainDiagnostics() {
    final out = List<Map<String, Object?>>.of(_diagnosticsBuffer);
    _diagnosticsBuffer.clear();
    return out;
  }

  int get phraseLength => _phraseLength;

  void _diag(String event, [Map<String, Object?> data = const {}]) {
    if (_diagnostics) {
      _diagnosticsBuffer.add({'event': event, ...data});
    }
  }

  void begin({bool diagnostics = false}) {
    _active = true;
    _diagnostics = diagnostics;
    _energyHistory.clear();
    _noiseFloor = 0.00006;
    _sessionVoiceLevel = 0;
    _decodeInterval = (sampleRate * tuning.partialMinSeconds).round();
    _lastInferenceMs = 0;
    detector?.reset();
    if (detector == null) _diag('vad-fallback');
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
    _energySeen = false;
    _phrasePeakRms = 0;
    _partialPending = false;
    _energyHistory.clear();
    _voiceLevel = 0;
    _energyFrames = 0;
    _decodeInterval = (sampleRate * tuning.partialMinSeconds).round();
    _lastText = '';
    _utteranceCounter++; // next phrase is a new utterance
  }

  // Silero VAD augments the adaptive-energy detector when present. Energy
  // still drives the pause clock so endpoints keep their measured timing; the
  // VAD can only rescue speech the energy rule misses (onset) and veto a
  // short-phrase pause endpoint while it still considers the audio voiced.
  ({bool speech, bool energySpeech, bool detected}) _detectSpeech(
      Float32List block) {
    final energySpeech = _frameHasSpeech(block);
    final detector = this.detector;
    if (detector == null) {
      return (speech: energySpeech, energySpeech: energySpeech, detected: false);
    }
    detector.accept(block);
    final detected = detector.isDetected;
    if (detector.drainEnded()) {
      _diag('vad-segment', {'phraseSeconds': _phraseLength / sampleRate});
    }
    return (
      speech: energySpeech || detected,
      energySpeech: energySpeech,
      detected: detected,
    );
  }

  bool _frameHasSpeech(Float32List block) {
    double sum = 0, square = 0;
    for (final s in block) {
      sum += s;
      square += s * s;
    }
    final mean = sum / block.length;
    final rms = sqrt(max(0.0, square / block.length - mean * mean));
    _phrasePeakRms = max(_phrasePeakRms, rms);
    _energyHistory.add(rms);
    _energyFrames += 1;
    if (_energyHistory.length > 150) _energyHistory.removeAt(0);
    if (_energyHistory.length >= 25 && _energyFrames % 5 == 0) {
      final sorted = List<double>.of(_energyHistory)..sort();
      final quiet = max(0.00004, sorted[(sorted.length * 0.15).floor()]);
      _noiseFloor =
          _hasSpeech ? min(_noiseFloor, quiet) : _noiseFloor * 0.7 + quiet * 0.3;
      _voiceLevel = sorted[(sorted.length * 0.9).floor()];
      // hasSpeech without energySeen means a VAD-only onset; its frames are
      // not proven voice yet, so they may not raise the session reference.
      if (_energySeen || !_hasSpeech) {
        _sessionVoiceLevel = max(_sessionVoiceLevel, _voiceLevel);
      }
    }
    return rms >=
        max(
            0.0002,
            max(_noiseFloor * (_hasSpeech ? 2.2 : 3.2),
                _hasSpeech ? _voiceLevel * 0.18 : 0.0));
  }

  // A token-timing gap is only a safe commit point when the audio just before
  // the next token is quiet by the same adaptive in-speech rule used for pause
  // endpoints.
  bool _isQuietAt(double positionSeconds) {
    final to =
        min(_phraseLength, (positionSeconds * sampleRate).round() - 160);
    final from = max(0, to - 1760);
    if (to - from < 160) return false;
    double sum = 0, square = 0;
    for (var i = from; i < to; i++) {
      final s = _phrase[i];
      sum += s;
      square += s * s;
    }
    final count = to - from;
    final mean = sum / count;
    final rms = sqrt(max(0.0, square / count - mean * mean));
    return rms < max(0.0002, max(_noiseFloor * 2.2, _voiceLevel * 0.18));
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

  void _emit(String text, bool isFinal, Float32List pcm) {
    if (isFinal || text != _lastText) {
      _results.add(SegmentResult(
          text: text,
          isFinal: isFinal,
          pcm: pcm,
          utteranceId: 'u$_utteranceCounter'));
      _lastText = text;
    }
  }

  double _now() => now?.call() ?? DateTime.now().millisecondsSinceEpoch.toDouble();

  void decodePhrase({required bool isFinal}) {
    _partialPending = false;
    if (!_active || _phraseLength == 0) return;
    if (!_hasSpeech && _lastText.isEmpty) {
      if (isFinal) {
        _diag('skip-decode',
            {'phraseSeconds': _phraseLength / sampleRate});
        _resetPhrase();
      }
      return;
    }
    // A VAD-only onset that the energy rule never corroborated must still
    // prove its level against this session's voice (or the noise floor on the
    // first phrase). Otherwise a stale VAD segment can decode near-silence
    // into a hallucinated final.
    if (_hasSpeech && !_energySeen) {
      final threshold = _sessionVoiceLevel > 0
          ? _sessionVoiceLevel * 0.3
          : _noiseFloor * 4;
      if (_phrasePeakRms < threshold) {
        _diag('vad-rescue-rejected', {
          'phraseSeconds': _phraseLength / sampleRate,
          'peakRms': _phrasePeakRms,
          'threshold': threshold,
        });
        _resetPhrase();
        return;
      }
    }
    var text = '';
    List<String>? tokens;
    List<double>? timestamps;
    List<double>? durations;
    // Silence-only audio never reaches the recognizer.
    var pcm = Float32List(0);
    if (_hasSpeech && _phraseLength >= sampleRate * 0.35) {
      final began = _now();
      pcm = _recognitionPcm();
      final result = decode(pcm);
      text = result.text.trim();
      tokens = result.tokens;
      timestamps = result.timestamps;
      durations = result.durations;
      _lastInferenceMs = _now() - began;
      _diag('decode', {
        'isFinal': isFinal,
        'utteranceId': _utteranceCounter,
        'phraseSeconds': _phraseLength / sampleRate,
        'inferenceMs': _lastInferenceMs,
        'gain': _lastGain,
        'text': text,
      });
      // Leave headroom for capture and final decoding; never repeatedly decode
      // obsolete prefixes faster than the CPU can consume them.
      _decodeInterval = max(
          sampleRate * tuning.partialMinSeconds,
          min(sampleRate * tuning.partialMaxSeconds,
                  (_lastInferenceMs * sampleRate / 1000 * 2.5).ceil().toDouble()))
          .round();
    }
    _emit(text, isFinal, pcm);
    _lastDecodeLength = _phraseLength;
    if (isFinal) {
      _resetPhrase();
      return;
    }
    // Long unbroken phrases are committed mid-utterance at a proven word gap
    // so confirmations reach the reader without waiting for a breath pause.
    // The newest second always stays uncommitted: tokens need right context.
    if (_phraseLength < sampleRate * tuning.commitAfterSeconds ||
        tokens == null ||
        timestamps == null ||
        timestamps.length != tokens.length) {
      return;
    }
    final phraseSeconds = _phraseLength / sampleRate;
    var cutIndex = -1;
    var cutTime = 0.0;
    for (var i = 0; i < tokens.length - 1; i++) {
      final next = timestamps[i + 1];
      if (next > phraseSeconds - 1.0) break;
      final end =
          timestamps[i] + (durations != null ? (durations[i]) : 0.0);
      if (next - end < 0.12) continue;
      // Piece boundaries inside a word are not safe cuts, and a token-timing
      // gap alone does not prove a real pause — the audio at the cut must
      // also be quiet by the same adaptive rule that drives pause endpoints.
      if (!RegExp(r'^[▁ ]').hasMatch(tokens[i + 1])) continue;
      if (!_isQuietAt(next)) continue;
      cutIndex = i;
      cutTime = next;
    }
    if (cutIndex < 0) return;
    final committed =
        tokens.sublist(0, cutIndex + 1).join('').replaceAll('▁', ' ').trim();
    if (committed.isEmpty) return;
    final cutSamples =
        min(_phraseLength - 1, max(0, (cutTime * sampleRate).round()));
    _emit(committed, true, pcm);
    _utteranceCounter++;
    _phrase.setRange(0, _phraseLength - cutSamples, _phrase, cutSamples);
    _phraseLength -= cutSamples;
    _speechSamples = max(0, _speechSamples - cutSamples);
    _lastDecodeLength = 0;
    _lastText = '';
    _diag('commit', {
      'cutSeconds': cutTime,
      'committedTokens': cutIndex + 1,
      'remainingSeconds': _phraseLength / sampleRate,
    });
    // Decode the retained tail once so the reader sees the new utterance's
    // first partial immediately rather than after the next decode interval.
    decodePhrase(isFinal: false);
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
        _diag('endpoint', {
          'reason': 'max-phrase',
          'phraseSeconds': _phraseLength / sampleRate,
        });
        decodePhrase(isFinal: true);
      }
      _phrase.setRange(_phraseLength, _phraseLength + block.length, block);
      _phraseLength += block.length;
      final detection = _detectSpeech(block);
      if (detection.speech) {
        _candidateSpeech += block.length;
        if (!_hasSpeech && _candidateSpeech >= sampleRate * 0.06) {
          _hasSpeech = true;
          _diag('speech-onset', {
            'phraseSeconds': _phraseLength / sampleRate,
            'noiseFloor': _noiseFloor,
            'voiceLevel': _voiceLevel,
          });
        }
        _speechSamples += block.length;
      } else {
        _candidateSpeech = 0;
      }
      if (detection.energySpeech) {
        _energySeen = true;
        _trailingSilence = 0;
      } else {
        _trailingSilence += block.length;
      }
      // Normal pauses settle at 640 ms; long phrases can settle at a 280 ms
      // valley once enough context exists. The VAD vetoes only the
      // short-phrase pause endpoint: a sustained valley inside a long phrase
      // still ends it, since the energy rule's measured boundary proved more
      // reliable than the VAD's segment persistence there.
      final settled = _phraseLength >= sampleRate * tuning.longPhraseSeconds
          ? _trailingSilence >=
              sampleRate * tuning.longPhraseSilenceEndpointSeconds
          : _trailingSilence >= sampleRate * tuning.silenceEndpointSeconds &&
              !detection.detected;
      if (_hasSpeech &&
          _speechSamples >= sampleRate * 0.12 &&
          settled &&
          _phraseLength >= sampleRate * 0.8) {
        // A confirmed quiet valley is a better ambient estimate than the
        // initial hardware-independent floor; carry it into the next onset.
        final count = max(1, (_trailingSilence / blockSamples).floor());
        final quietFrames = List<double>.of(
            _energyHistory.sublist(max(0, _energyHistory.length - count)))
          ..sort();
        if (quietFrames.isNotEmpty && _voiceLevel > 0) {
          _noiseFloor = max(
              0.00004,
              min(_voiceLevel * 0.08,
                  quietFrames[(quietFrames.length / 2).floor()]));
        }
        _diag('endpoint', {
          'reason': _phraseLength >= sampleRate * tuning.longPhraseSeconds
              ? 'long-pause'
              : 'pause',
          'phraseSeconds': _phraseLength / sampleRate,
          'speechSeconds': _speechSamples / sampleRate,
          'trailingSilenceSeconds': _trailingSilence / sampleRate,
          'noiseFloor': _noiseFloor,
          'energySeen': _energySeen,
          'peakRms': _phrasePeakRms,
        });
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
