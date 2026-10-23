import 'dart:ui';

import 'package:flutter/material.dart';

/// Liquid-glass surface: a frosted, translucent pane mirroring the web app's
/// `--glass-*` tokens (theme.css). Use for chrome that floats over content —
/// reader header, status pills, sheets — never for the mushaf page itself.
class GlassContainer extends StatelessWidget {
  const GlassContainer({
    super.key,
    required this.child,
    this.padding,
    this.borderRadius,
    this.strong = false,
  });

  final Widget child;
  final EdgeInsetsGeometry? padding;
  final BorderRadius? borderRadius;

  /// Strong variant: higher opacity for sheets that need readability.
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final bg = dark
        ? (strong ? const Color(0xD11C1916) : const Color(0x9E1C1916))
        : (strong ? const Color(0xE0FFFCF5) : const Color(0xB8FFFCF5));
    final edge = dark
        ? const Color(0x14FFFFFF)
        : const Color(0x1A3C280A);
    final radius = borderRadius ?? BorderRadius.circular(20);
    return ClipRRect(
      borderRadius: radius,
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            color: bg,
            borderRadius: radius,
            border: Border.all(color: edge),
            boxShadow: [
              BoxShadow(
                color: dark ? const Color(0x73000000) : const Color(0x1F3C280A),
                blurRadius: 40,
                offset: const Offset(0, 12),
              ),
            ],
          ),
          child: child,
        ),
      ),
    );
  }
}
