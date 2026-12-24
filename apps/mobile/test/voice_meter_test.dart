import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/audio/voice_meter.dart';

Float32List tone(double hz, double volume) => Float32List.fromList([
  for (var i = 0; i < 1440; i++)
    volume * math.sin(2 * math.pi * hz * i / 16000),
]);

void main() {
  test('finds the pitch of a steady tone', () {
    expect(pitchOf(tone(160, 0.5)), closeTo(160, 3));
  });

  test('follows loudness, rising pitch, pauses and closing', () {
    final meter = VoiceMeter()..push(tone(160, 0.3));
    meter.push(tone(220, 0.3));
    expect(meter.value.last.loud, greaterThan(0.5));
    expect(meter.value.last.tone, greaterThan(0.3));
    meter.push(Float32List(1440));
    expect(meter.value.last.loud, 0);
    meter.reset();
    expect(meter.value, isEmpty);
  });
}
