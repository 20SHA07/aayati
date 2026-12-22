// The surah heading banner, the same drawing as the web reader's
// `.surah-cartouche`: a double frame with a scrollwork ornament either side.
import 'package:flutter/material.dart';

/// Web: the path in `SurahOrnament` (viewBox 0 0 120 40).
const _ornament = 'M2 2h116v36H2zM7 5c13 0 17 8 10 14S8 33 20 35c8 0 14-7 9-12S12 21 12 29M7 35c14-2 23-12 16-22S9 9 13 13s17-7 22 0-5 10-8 8M4 20c10-10 22-10 32 0S23 39 15 30M29 3c12 2 11 11 4 13s-6-9 1-8 3 16 15 18c7 0 9-9 3-11s-8 7-3 7M29 37c14-1 16-11 9-13s-5 8 1 7 6-15 18-17M43 3c6 11 23 1 23 10s-9 5-8 1 9-5 11 5M43 37c7-11 23-1 23-10s-9-5-8-1 9 5 11-5M3 6c10 2 8 11 0 14M3 34c10-2 8-11 0-14M77 5c-12 4-12 26 0 30M77 5h19c13 0 22 8 22 15s-9 15-22 15H77';

/// Reads the absolute and relative M, L, H, V, C, S and Z commands.
Path _parse(String data) {
  final path = Path();
  final tokens = RegExp(r'[A-Za-z]|-?\d*\.?\d+')
      .allMatches(data)
      .map((m) => m[0]!)
      .toList();
  var i = 0;
  var command = '';
  var at = Offset.zero;
  var start = Offset.zero;
  Offset? control;
  double number() => double.parse(tokens[i++]);
  while (i < tokens.length) {
    if (RegExp('[A-Za-z]').hasMatch(tokens[i])) command = tokens[i++];
    final relative = command == command.toLowerCase();
    Offset point() {
      final p = Offset(number(), number());
      return relative ? at + p : p;
    }

    switch (command.toUpperCase()) {
      case 'M':
        at = point();
        start = at;
        path.moveTo(at.dx, at.dy);
        // Further pairs after a move are lines.
        command = relative ? 'l' : 'L';
        control = null;
      case 'L':
        at = point();
        path.lineTo(at.dx, at.dy);
        control = null;
      case 'H':
        final x = number();
        at = Offset(relative ? at.dx + x : x, at.dy);
        path.lineTo(at.dx, at.dy);
        control = null;
      case 'V':
        final y = number();
        at = Offset(at.dx, relative ? at.dy + y : y);
        path.lineTo(at.dx, at.dy);
        control = null;
      case 'C' || 'S':
        final first = command.toUpperCase() == 'C'
            ? point()
            : (control == null ? at : at * 2 - control);
        final second = point();
        final end = point();
        path.cubicTo(
            first.dx, first.dy, second.dx, second.dy, end.dx, end.dy);
        control = second;
        at = end;
      case 'Z':
        path.close();
        at = start;
        control = null;
      default:
        return path;
    }
  }
  return path;
}

final Path _scroll = _parse(_ornament)
  ..addOval(Rect.fromCenter(center: const Offset(89, 20), width: 34, height: 28));

class _OrnamentPainter extends CustomPainter {
  const _OrnamentPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    // Stretched to the box, as the web's preserveAspectRatio="none" does.
    final matrix = Matrix4.diagonal3Values(size.width / 120, size.height / 40, 1);
    canvas.drawPath(
        _scroll.transform(matrix.storage),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.9
          ..color = color);
  }

  @override
  bool shouldRepaint(_OrnamentPainter old) => old.color != color;
}

/// The frame around a surah name.
class SurahBanner extends StatelessWidget {
  const SurahBanner({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    Widget side({required bool mirrored}) => Expanded(
          flex: 100,
          child: Transform.flip(
            flipX: mirrored,
            child: CustomPaint(
                size: Size.infinite,
                painter: _OrnamentPainter(scheme.onSurface)),
          ),
        );
    return ConstrainedBox(
      constraints: const BoxConstraints(maxHeight: 42),
      child: Container(
        decoration: BoxDecoration(
            border: Border.all(color: scheme.onSurface, width: 1.5)),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            side(mirrored: false),
            Expanded(
              flex: 155,
              child: Container(
                margin: const EdgeInsets.all(1),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  border: Border.all(color: scheme.outline),
                  borderRadius:
                      const BorderRadius.all(Radius.elliptical(30, 22)),
                ),
                child: FittedBox(fit: BoxFit.scaleDown, child: child),
              ),
            ),
            side(mirrored: true),
          ],
        ),
      ),
    );
  }
}
