// Ports the segmentation cases from apps/web/scripts/test-recitation-segmentation.cjs
// against the pure-Dart PhraseSegmenter, using a fake decoder.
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

class Harness {
  Harness({double inferenceMs = 0}) {
    segmenter = PhraseSegmenter(
      decode: (pcm) {
        clock += inferenceMs;
        decodes.add(Float32List.fromList(pcm));
        return 'recognized';
      },
      now: () => clock,
    )..begin();
  }
  late PhraseSegmenter segmenter;
  double clock = 0;
  final decodes = <Float32List>[];
  final results = <SegmentResult>[];

  void audio(Float32List samples) {
    segmenter.acceptAudio(samples);
    segmenter.flushPartial();
    results.addAll(segmenter.drainResults());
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
}
