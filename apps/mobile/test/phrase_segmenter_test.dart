// Ports the segmentation cases from apps/web/scripts/test-recitation-segmentation.cjs
// against the pure-Dart PhraseSegmenter, using a fake decoder and a fake
// SpeechDetector standing in for Silero VAD.
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/phrase_segmenter.dart';

Float32List tone(double seconds, [double amplitude = 0.015]) =>
    Float32List.fromList(List<double>.generate(
      (16000 * seconds).round(),
      (i) => amplitude * sin(i * 2 * pi * 180 / 16000),
    ));

Float32List silence(double seconds) =>
    Float32List((16000 * seconds).round());

// speechProbability(block) -> 0..1 turns the double into the VAD path:
// every fed block reports speech/silence instantly and never queues a
// finished segment, so phrase endpoints still come from the shared state
// machine — same contract as the web test's fakeVad.
class FakeDetector implements SpeechDetector {
  FakeDetector(this.speechProbability);
  final double Function(Float32List block) speechProbability;
  bool detected = false;

  @override
  void accept(Float32List block) {
    detected = speechProbability(block) >= 0.5;
  }

  @override
  bool get isDetected => detected;

  @override
  bool drainEnded() => false;

  @override
  void reset() {}

  @override
  void free() {}
}

class Harness {
  Harness(
      {double inferenceMs = 0,
      SpeechDetector? detector,
      RecognitionResult Function(int decodeCount)? results,
      bool diagnostics = false}) {
    var count = 0;
    segmenter = PhraseSegmenter(
      decode: (pcm) {
        count += 1;
        clock += inferenceMs;
        decodes.add(Float32List.fromList(pcm));
        return results?.call(count) ??
            const RecognitionResult(text: 'recognized');
      },
      detector: detector,
      now: () => clock,
    )..begin(diagnostics: diagnostics);
  }
  late PhraseSegmenter segmenter;
  double clock = 0;
  final decodes = <Float32List>[];
  final results = <SegmentResult>[];
  final diagnostics = <Map<String, Object?>>[];

  void audio(Float32List samples) {
    segmenter.acceptAudio(samples);
    segmenter.flushPartial();
    results.addAll(segmenter.drainResults());
    diagnostics.addAll(segmenter.drainDiagnostics());
  }

  void stop() {
    segmenter.decodePhrase(isFinal: true);
    segmenter.end();
    results.addAll(segmenter.drainResults());
    diagnostics.addAll(segmenter.drainDiagnostics());
  }
}

void main() {
  test('quiet voiced PCM is retained and eligible for a provisional decode by 800 ms', () {
    final h = Harness();
    h.audio(tone(0.8, 0.0008));
    expect(h.decodes.length, 1);
    final peak = h.decodes.first.fold<double>(0, (a, v) => max(a, v.abs()));
    expect(peak, closeTo(0.0008 * 32, 0.001));
    expect(h.results.first.isFinal, isFalse);
  });

  test('a normal pause settles within 640 ms and preserves the complete voiced phrase', () {
    final h = Harness();
    final voice = tone(1.2, 0.6);
    h.audio(voice);
    h.audio(silence(0.62));
    expect(h.results.where((r) => r.isFinal).length, 0);
    h.audio(Float32List(320));
    expect(h.results.where((r) => r.isFinal).length, 1);
    expect(h.decodes.last.length, greaterThanOrEqualTo(voice.length));
    for (var i = 0; i < voice.length; i++) {
      expect(h.decodes.last[i], closeTo(voice[i], 1e-6));
    }
  });

  test('a 200 ms word gap does not split a phrase', () {
    final h = Harness();
    h.audio(tone(4));
    h.audio(Float32List(3200));
    h.audio(tone(4.2));
    expect(h.results.where((r) => r.isFinal).length, 0);
  });

  test('a long phrase settles at a 280 ms valley after 4 s', () {
    final h = Harness();
    h.audio(tone(4));
    h.audio(Float32List(3200));
    h.audio(tone(4.2));
    h.audio(Float32List(5760));
    expect(h.results.where((r) => r.isFinal).length, 1);
  });

  test('expensive inference reduces partial frequency instead of building obsolete decode work', () {
    final h = Harness(inferenceMs: 1500);
    h.audio(tone(0.8));
    h.audio(tone(0.8));
    expect(h.decodes.length, 1);
    h.audio(tone(3));
    expect(h.decodes.length, 2);
  });

  test('a VAD speech decision decodes a quiet tone the energy rule would reject', () {
    final h = Harness(
        detector: FakeDetector(
            (block) => block.any((s) => s != 0) ? 1 : 0));
    h.audio(tone(0.8, 0.0008));
    expect(h.decodes.length, 1);
    expect(h.results.first.isFinal, isFalse);
  });

  test('a VAD-only onset far below the session voice level is rejected as noise', () {
    final h = Harness(
        diagnostics: true,
        detector: FakeDetector(
            (block) => block.any((s) => s != 0) ? 1 : 0));
    // Establish a loud session voice reference, then let the stale VAD flag a
    // faint post-phrase tone — a ~50x-below-voice-level phrase must not reach
    // the decoder.
    h.audio(tone(1.2, 0.6));
    h.audio(silence(0.66));
    h.audio(Float32List(320));
    expect(h.results.where((r) => r.isFinal).length, 1);
    final decodesBefore = h.decodes.length;
    h.audio(tone(0.8, 0.0002));
    expect(h.decodes.length, decodesBefore);
    expect(h.diagnostics.any((d) => d['event'] == 'vad-rescue-rejected'), isTrue);
  });

  test('a long voiced phrase commits at the last word gap and keeps a one-second tail', () {
    final h = Harness(
      detector: FakeDetector((block) => block.any((s) => s != 0) ? 1 : 0),
      results: (count) => count == 1
          ? const RecognitionResult(
              text: 'الف باء جيم دال',
              tokens: ['الف', ' باء', ' جيم', ' دال'],
              timestamps: [0.5, 1.5, 2.5, 3.7],
              durations: [0.4, 0.4, 0.4, 0.5],
            )
          : const RecognitionResult(text: 'tail'),
    );
    // A 200 ms acoustic gap at 3.5-3.7 s is too short to endpoint the phrase
    // but is a provable word-gap commit point for the timestamped decode.
    final audio8 = Float32List(16000 * 8);
    audio8.setRange(0, (16000 * 3.5).round(), tone(3.5));
    audio8.setRange((16000 * 3.7).round(), 16000 * 8, tone(4.3));
    h.audio(audio8);
    expect(h.results[0].isFinal, isFalse);
    expect(h.results[1].isFinal, isTrue);
    expect(h.results[1].text, 'الف باء جيم');
    expect(h.results[1].utteranceId, h.results[0].utteranceId);
    expect(h.results[2].isFinal, isFalse);
    expect(h.results[2].utteranceId, isNot(h.results[1].utteranceId));
    expect(h.results[2].text, 'tail');
    expect(h.decodes[1].length, lessThan(16000 * 8));
    expect(h.decodes[1].length, greaterThanOrEqualTo((16000 * 0.9).round()));
  });

  test('no token gap means no mid-phrase commit before the thirty-second bound', () {
    final h = Harness(
      detector: FakeDetector((block) => block.any((s) => s != 0) ? 1 : 0),
      results: (count) => const RecognitionResult(
          text: 'x', tokens: ['x', ' y'], timestamps: [1, 5], durations: [4, 4]),
    );
    for (var i = 0; i < 12; i++) {
      h.audio(tone(1));
    }
    expect(h.results.where((r) => r.isFinal).length, 0);
    for (var i = 0; i < 20; i++) {
      h.audio(tone(1));
    }
    expect(h.results.where((r) => r.isFinal).length, greaterThanOrEqualTo(1));
  });
}
