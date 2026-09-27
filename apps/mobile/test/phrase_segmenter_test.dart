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

  test('a 300 ms pause containing a single loud 20 ms blip still ends a long phrase', () {
    final h = Harness();
    h.audio(tone(4.5));
    final gap = silence(0.3);
    gap.setRange((16000 * 0.14).round(), (16000 * 0.16).round(), tone(0.02, 0.6));
    h.audio(gap);
    expect(h.results.where((r) => r.isFinal).length, 1);
  });

  test('a long phrase does not commit before the forced-commit bound', () {
    final h = Harness(diagnostics: true);
    // 8 s of voiced bursts with 250 ms gaps: no pause reaches the endpoint
    // and the phrase stays under ten seconds, so nothing may commit.
    for (var i = 0; i < 10; i++) {
      h.audio(tone(0.55));
      h.audio(silence(0.25));
    }
    expect(h.diagnostics.where((d) => d['event'] == 'commit').length, 0);
    expect(h.results.where((r) => r.isFinal).length, 0);
  });

  test('a seven-second phrase with 250 ms gaps does not commit; its final comes from an endpoint', () {
    final h = Harness(diagnostics: true);
    for (var i = 0; i < 9; i++) {
      h.audio(tone(0.5));
      h.audio(silence(0.25));
    }
    expect(h.diagnostics.where((d) => d['event'] == 'commit').length, 0);
    expect(h.results.where((r) => r.isFinal).length, 0);
    h.audio(silence(1));
    expect(h.results.where((r) => r.isFinal).length, 1);
    expect(h.diagnostics.where((d) => d['event'] == 'commit').length, 0);
  });

  test('a phrase past forcedCommitSeconds commits at its quietest window', () {
    final h = Harness(
        diagnostics: true,
        results: (count) => count == 1
            ? const RecognitionResult(text: 'prefix')
            : const RecognitionResult(text: 'tail'));
    // 11 s of unbroken tone with a 200 ms dip at 40% amplitude centered on
    // 6.1 s; the commit must cut there.
    final audio = tone(11);
    for (var i = (16000 * 6.0).round(); i < (16000 * 6.2).round(); i++) {
      audio[i] *= 0.4;
    }
    h.audio(audio);
    final commits =
        h.diagnostics.where((d) => d['event'] == 'commit').toList();
    expect(commits.length, 1);
    expect(commits[0]['forced'], isTrue);
    expect(commits[0]['cutSeconds'] as double, inInclusiveRange(5.95, 6.25));
    expect(commits[0]['committedText'], 'prefix');
    expect(h.results[0].isFinal, isTrue);
    expect(h.results[0].text, 'prefix');
    expect(h.results[1].isFinal, isFalse);
    expect(h.results[1].text, 'tail');
    expect(h.results[1].utteranceId, isNot(h.results[0].utteranceId));
    expect(h.decodes[1].length, lessThan(16000 * 6));
  });

  test('a prefix that decodes to empty text is dropped without a final', () {
    final h = Harness(
        diagnostics: true,
        results: (count) => count == 1
            ? const RecognitionResult(text: '')
            : const RecognitionResult(text: 'tail'));
    h.audio(tone(10.5));
    final commits =
        h.diagnostics.where((d) => d['event'] == 'commit').toList();
    expect(commits.length, 1);
    expect(h.results.where((r) => r.isFinal).length, 0);
    expect(h.results.last.isFinal, isFalse);
    expect(h.results.last.utteranceId, h.results.first.utteranceId);
    expect(h.decodes[0].length + h.decodes[1].length,
        lessThanOrEqualTo((16000 * 10.5).round()));
    expect(h.decodes[1].length, lessThan(16000 * 10.5));
  });

  test('an endpoint on a phrase longer than forcedCommitSeconds emits two finals', () {
    final h = Harness(
        diagnostics: true,
        results: (count) => count == 1
            ? const RecognitionResult(text: 'first')
            : const RecognitionResult(text: 'rest'));
    // Amplitude ramps down so the quietest window is deterministic at the end.
    final audio = tone(11);
    for (var i = 0; i < audio.length; i++) {
      audio[i] *= 1 - 0.6 * (i / audio.length);
    }
    h.audio(audio);
    h.audio(silence(0.7));
    final finals = h.results.where((r) => r.isFinal).toList();
    expect(finals.length, 2);
    expect(finals[0].text, 'first');
    expect(finals[1].text, 'rest');
    expect(finals[1].utteranceId, isNot(finals[0].utteranceId));
    expect(h.diagnostics.where((d) => d['event'] == 'commit').length, 1);
    for (final pcm in h.decodes) {
      expect(pcm.length, lessThan(16000 * 10.2));
    }
  });

  test('the forced commit fires within one chunk of crossing forcedCommitSeconds despite a long decode interval', () {
    final h = Harness(diagnostics: true, inferenceMs: 4000);
    h.audio(tone(9));
    expect(h.decodes.length, 1);
    // 4 s inference stretches the interval to its 8 s cap; the next decode
    // would not be due until 17 s, but crossing ten seconds must commit.
    h.audio(tone(1.5));
    expect(h.decodes.length, 3);
    expect(h.diagnostics.where((d) => d['event'] == 'commit').length, 1);
    // After the shift the phrase is below the bound again: no commit storm.
    h.audio(tone(0.5));
    expect(h.diagnostics.where((d) => d['event'] == 'commit').length, 1);
  });
}
