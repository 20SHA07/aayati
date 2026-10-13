// Shared Illuminated Manuscript primitives: framed cards, overlines, the
// gold-star rule, stat tiles, list rows, pill chip groups, progress bar.
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme.dart';

/// Card with the inset gold hairline. [girih] paints a faint 8-point-star
/// ornament tile that fades toward the bottom-right corner.
class FramedCard extends StatelessWidget {
  const FramedCard({super.key, required this.child, this.girih = false});

  final Widget child;
  final bool girih;

  @override
  Widget build(BuildContext context) {
    final hairline = context.hifz.hairline;
    Widget inner = Container(
      margin: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        border: Border.all(color: hairline),
        borderRadius: BorderRadius.circular(11),
      ),
      child: child,
    );
    if (girih) {
      inner = Container(
        margin: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          border: Border.all(color: hairline),
          borderRadius: BorderRadius.circular(11),
        ),
        child: CustomPaint(
          painter: _GirihPainter(context.hifz.gold),
          child: child,
        ),
      );
    }
    return Card(clipBehavior: Clip.antiAlias, child: inner);
  }
}

/// 8-point girih star tile at ~3.5% opacity, faded toward the corner.
class _GirihPainter extends CustomPainter {
  const _GirihPainter(this.color);

  final Color color;

  Path _star(Offset c, double r) {
    final path = Path();
    for (var i = 0; i < 16; i++) {
      final angle = i * math.pi / 8 - math.pi / 2;
      final radius = i.isEven ? r : r * 0.45;
      final point = c + Offset(math.cos(angle), math.sin(angle)) * radius;
      if (i == 0) {
        path.moveTo(point.dx, point.dy);
      } else {
        path.lineTo(point.dx, point.dy);
      }
    }
    return path..close();
  }

  @override
  void paint(Canvas canvas, Size size) {
    const step = 34.0;
    final paint = Paint()
      ..color = color.withValues(alpha: 0.035)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 0.8;
    final fade = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Colors.white, Colors.white.withValues(alpha: 0)],
      ).createShader(Offset.zero & size)
      ..blendMode = BlendMode.dstIn;
    canvas.saveLayer(Offset.zero & size, Paint());
    for (var y = step / 2; y < size.height + step; y += step) {
      for (var x = step / 2; x < size.width + step; x += step) {
        canvas.drawPath(_star(Offset(x, y), 11), paint);
      }
    }
    canvas.drawRect(Offset.zero & size, fade);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_GirihPainter old) => old.color != color;
}

/// Small-caps section label — caller passes already-uppercase or plain text.
class Overline extends StatelessWidget {
  const Overline(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) =>
      Text(text.toUpperCase(), style: hifzOverline(context));
}

/// 1px hairline rule with a small centred gold 8-point star.
class Rule extends StatelessWidget {
  const Rule({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      height: 15,
      child: Row(
        children: [
          Expanded(child: Divider(color: scheme.outlineVariant)),
          CustomPaint(
            size: const Size(13, 13),
            painter: _StarPainter(context.hifz.gold),
          ),
          Expanded(child: Divider(color: scheme.outlineVariant)),
        ],
      ),
    );
  }
}

class _StarPainter extends CustomPainter {
  const _StarPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.shortestSide / 2;
    final path = Path();
    for (var i = 0; i < 16; i++) {
      final angle = i * math.pi / 8 - math.pi / 2;
      final radius = i.isEven ? r : r * 0.42;
      final point = c + Offset(math.cos(angle), math.sin(angle)) * radius;
      if (i == 0) {
        path.moveTo(point.dx, point.dy);
      } else {
        path.lineTo(point.dx, point.dy);
      }
    }
    path.close();
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_StarPainter old) => old.color != color;
}

/// Stat tile: overline label over a display-sized value.
class StatTile extends StatelessWidget {
  const StatTile({
    super.key,
    required this.label,
    required this.value,
    this.sub,
    this.onTap,
  });

  final String label;
  final String value;
  final Widget? sub;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 88),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(value, style: hifzDisplay(context, 28)),
                Text(label,
                    style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant)),
                ?sub,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// List row: optional icon in a 36px primaryContainer disc, 60px min height.
class ListRow extends StatelessWidget {
  const ListRow({
    super.key,
    this.icon,
    required this.title,
    this.subtitle,
    this.trailing,
    this.onTap,
  });

  final IconData? icon;
  final Widget title;
  final Widget? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ListTile(
      minVerticalPadding: 10,
      leading: icon == null
          ? null
          : Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: scheme.primaryContainer,
              ),
              child: Icon(icon, size: 18, color: scheme.primary),
            ),
      title: title,
      subtitle: subtitle,
      trailing: trailing ?? (onTap == null ? null : const Icon(Icons.chevron_right, size: 18)),
      onTap: onTap,
    );
  }
}

/// Pill segmented control on a surfaceContainerHigh track.
class ChipGroup<T> extends StatelessWidget {
  const ChipGroup({
    super.key,
    required this.values,
    required this.selected,
    required this.onChanged,
    required this.labelOf,
  });

  final List<T> values;
  final T selected;
  final ValueChanged<T> onChanged;
  final String Function(T) labelOf;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: scheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final value in values)
            Expanded(
              child: GestureDetector(
                onTap: () => onChanged(value),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 150),
                  padding: const EdgeInsets.symmetric(vertical: 7),
                  decoration: BoxDecoration(
                    color: value == selected
                        ? scheme.surfaceContainer
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(999),
                    border: value == selected
                        ? Border.all(color: scheme.outline)
                        : null,
                    boxShadow: value == selected
                        ? const [
                            BoxShadow(
                                blurRadius: 4,
                                offset: Offset(0, 1),
                                color: Color(0x14000000)),
                          ]
                        : null,
                  ),
                  child: Text(
                    labelOf(value),
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: value == selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: value == selected
                          ? scheme.onSurface
                          : scheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// 6px rounded progress bar on the highest container tier.
class HifzProgressBar extends StatelessWidget {
  const HifzProgressBar(this.value, {super.key});

  final double value;

  @override
  Widget build(BuildContext context) => ClipRRect(
        borderRadius: BorderRadius.circular(999),
        child: LinearProgressIndicator(value: value, minHeight: 6),
      );
}

/// Gregorian date caption (no intl dep — local weekday/month tables).
class DateCaption extends StatelessWidget {
  const DateCaption(this.now, {super.key});

  final DateTime now;

  static const _weekdays = [
    'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
    'Sunday',
  ];
  static const _months = [
    'January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December',
  ];

  @override
  Widget build(BuildContext context) {
    return Text(
      '${_weekdays[now.weekday - 1]}, ${now.day} ${_months[now.month - 1]}',
      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
          color: Theme.of(context).colorScheme.onSurfaceVariant),
    );
  }
}

/// Screen header: display title + one-line muted lede. Follow with `Rule`.
class PageHead extends StatelessWidget {
  const PageHead(this.title, {super.key, this.lede});

  final String title;
  final String? lede;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: theme.textTheme.headlineMedium),
        if (lede != null)
          Text(
            lede!,
            style: theme.textTheme.bodyMedium
                ?.copyWith(color: theme.colorScheme.onSurfaceVariant),
          ),
      ],
    );
  }
}
