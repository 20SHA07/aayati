import 'package:flutter/material.dart';

/// The web app's curved rim (`--lq-curve` in liquid.css) for whatever floats:
/// lit corners and a soft glow just inside the edge, and on the cream theme a
/// slight shade along the bottom so the curve still reads.
class GlassRim extends StatelessWidget {
  const GlassRim({super.key, required this.radius, required this.child});

  final double radius;
  final Widget child;

  @override
  Widget build(BuildContext context) => CustomPaint(
        foregroundPainter:
            _RimPainter(radius, Theme.of(context).brightness == Brightness.dark),
        child: child,
      );
}

class _RimPainter extends CustomPainter {
  const _RimPainter(this.radius, this.dark);

  final double radius;
  final bool dark;

  @override
  void paint(Canvas canvas, Size size) {
    final box = Offset.zero & size;
    final shape = RRect.fromRectAndRadius(
        box, Radius.circular(radius.clamp(0, size.shortestSide / 2)));
    Color white(double a) => Colors.white.withValues(alpha: a);

    canvas.save();
    canvas.clipRRect(shape);
    // The glow: a blurred stroke on the edge, of which the inner half shows.
    canvas.drawRRect(
        shape,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 10
          ..color = white(dark ? .08 : .75)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 4));
    if (!dark) {
      canvas.drawRRect(
          shape.shift(const Offset(0, -4)).inflate(1),
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = 5
            ..color = const Color(0x1F344A3A)
            ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 4));
    }
    canvas.restore();

    // The lit corners: top left and bottom right catch the light.
    canvas.drawRRect(
        shape.deflate(.75),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5
          ..shader = LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [
              white(dark ? .6 : 1),
              white(dark ? .08 : .4),
              white(dark ? .08 : .4),
              white(dark ? .45 : 1),
            ],
            // Held to the ends, so a long bar lights its corners alone.
            stops: const [0, .25, .75, 1],
          ).createShader(box));
  }

  @override
  bool shouldRepaint(_RimPainter old) =>
      old.radius != radius || old.dark != dark;
}
