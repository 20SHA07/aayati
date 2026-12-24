import 'dart:math' as math;

import 'package:flutter/foundation.dart';

/// What the reciter's voice is doing right now, for the wave in the reader:
/// how loud it is and whether it has risen or fallen against their own usual
/// pitch. Mirrors apps/web/app/voice-shape.ts. Nothing is stored or scored.
typedef VoiceBeat = ({double loud, double tone});

const _rate = 16000;
const _beatSamples = 1440; // 90 ms
const _window = 880; // one pitch frame plus the longest period looked for
const _width = 640;
const _tauMin = 32; // 500 Hz
const _tauMax = 229; // 70 Hz
const voiceBeats = 28;

/// The YIN pitch of one window in Hz, or null when it has no clear period.
double? pitchOf(Float32List data) {
  final cmnd = Float64List(_tauMax + 1)..[0] = 1;
  var running = 0.0;
  for (var tau = 1; tau <= _tauMax; tau++) {
    var sum = 0.0;
    for (var i = 0; i < _width; i++) {
      final d = data[i] - data[i + tau];
      sum += d * d;
    }
    running += sum;
    cmnd[tau] = running > 0 ? sum * tau / running : 1;
  }
  for (var tau = _tauMin; tau < _tauMax; tau++) {
    if (cmnd[tau] < 0.15) {
      while (tau + 1 < _tauMax && cmnd[tau + 1] < cmnd[tau]) {
        tau++;
      }
      return _rate / tau;
    }
  }
  return null;
}

/// The last few seconds of the voice, oldest first.
class VoiceMeter extends ValueNotifier<List<VoiceBeat>> {
  VoiceMeter() : super(const []);

  final _tail = Float32List(_window);
  double _squares = 0, _peak = 0.05, _tone = 0;
  double? _usual;
  int _count = 0;

  void push(Float32List samples) {
    final kept = math.min(samples.length, _window);
    _tail.setRange(0, _window - kept, _tail, kept);
    _tail.setRange(_window - kept, _window, samples, samples.length - kept);
    for (final s in samples) {
      _squares += s * s;
    }
    _count += samples.length;
    if (_count < _beatSamples) return;
    final level = math.sqrt(_squares / _count);
    _squares = 0;
    _count = 0;
    if (level < 0.008) return _add((loud: 0, tone: 0));
    _peak = math.max(level, _peak * 0.995);
    final hz = pitchOf(_tail);
    if (hz != null) {
      final pitch = 12 * math.log(hz) / math.ln2;
      // Their own pitch is the middle line, and it follows them slowly.
      final usual = _usual ?? pitch;
      _usual = usual + (pitch - usual) * 0.04;
      _tone = ((pitch - _usual!) / 5).clamp(-1.0, 1.0);
    }
    _add((loud: math.min(1, math.sqrt(level / _peak)), tone: _tone));
  }

  void _add(VoiceBeat beat) =>
      value = [...value.skip(math.max(0, value.length - voiceBeats + 1)), beat];

  /// The microphone has closed.
  void reset() {
    _squares = 0;
    _count = 0;
    _peak = 0.05;
    _usual = null;
    _tone = 0;
    _tail.fillRange(0, _window, 0);
    value = const [];
  }
}
