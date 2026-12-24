import 'package:flutter/material.dart';

import '../audio/voice_meter.dart';

/// The reciter's voice as a wave: a bar for each moment, taller when louder,
/// higher or lower with their pitch, newest at the left (the reading direction).
class VoiceWave extends StatelessWidget {
  const VoiceWave({super.key, required this.meter, required this.color});

  final VoiceMeter meter;
  final Color color;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(
      size: const Size(double.infinity, 32),
      painter: _WavePainter(meter, color),
    ),
  );
}

class _WavePainter extends CustomPainter {
  _WavePainter(this.meter, this.color) : super(repaint: meter);

  final VoiceMeter meter;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    const bar = 4.0, gap = 3.0;
    final beats = meter.value;
    final right = (size.width + voiceBeats * (bar + gap) - gap) / 2;
    for (var i = 0; i < voiceBeats; i++) {
      // The oldest bar is drawn at the right.
      final at = beats.length - voiceBeats + i;
      final beat = at >= 0 ? beats[at] : (loud: 0.0, tone: 0.0);
      final height = 4 + beat.loud * 18;
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(
            center: Offset(
              right - i * (bar + gap) - bar / 2,
              size.height / 2 - beat.tone * 5,
            ),
            width: bar,
            height: height,
          ),
          const Radius.circular(bar / 2),
        ),
        Paint()..color = color.withValues(alpha: beat.loud > 0 ? 1 : 0.35),
      );
    }
  }

  @override
  bool shouldRepaint(_WavePainter old) =>
      old.meter != meter || old.color != color;
}
