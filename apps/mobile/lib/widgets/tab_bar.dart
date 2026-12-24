import 'package:flutter/material.dart';

import '../ui/glass_rim.dart';

/// Bottom bar: Home · Plan · [raised Quran disc] · Memorize · Activity.
/// The centre disc is an action (opens the reader), not a tab.
class HifzTabBar extends StatelessWidget {
  const HifzTabBar({
    super.key,
    required this.tab,
    required this.onTab,
    required this.onOpenReader,
  });

  final int tab;
  final ValueChanged<int> onTab;
  final VoidCallback onOpenReader;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    Widget item(int index, IconData icon, String label) {
      final active = tab == index;
      final color = active ? scheme.primary : scheme.onSurfaceVariant;
      return Expanded(
        child: InkWell(
          borderRadius: BorderRadius.circular(999),
          onTap: () => onTab(index),
          child: Container(
            height: 52,
            decoration: BoxDecoration(
              color: active ? scheme.primaryContainer : null,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, size: 21, color: color),
                const SizedBox(height: 3),
                Text(label,
                    maxLines: 1,
                    style: TextStyle(
                        fontSize: 11,
                        fontWeight:
                            active ? FontWeight.w600 : FontWeight.w400,
                        color: color)),
              ],
            ),
          ),
        ),
      );
    }

    final bottom = MediaQuery.paddingOf(context).bottom;
    // A floating capsule, as on the web app.
    return Padding(
      padding: EdgeInsets.fromLTRB(12, 14, 12, bottom > 0 ? bottom : 10),
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: [
          GlassRim(radius: 999, child: Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              color: scheme.surfaceContainerLow,
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: scheme.outline),
              boxShadow: const [
                BoxShadow(
                    blurRadius: 18,
                    offset: Offset(0, 6),
                    color: Color(0x1A000000)),
              ],
            ),
            child: Row(
              children: [
                item(0, Icons.home_outlined, 'Home'),
                item(1, Icons.event_available_outlined, 'Plan'),
                const SizedBox(width: 68),
                item(2, Icons.psychology_outlined, 'Memorize'),
                item(3, Icons.bar_chart_rounded, 'Activity'),
              ],
            ),
          )),
          Positioned(
            top: -14,
            child: Semantics(
              button: true,
              label: 'Open Quran',
              child: GestureDetector(
                onTap: onOpenReader,
                child: Container(
                  width: 62,
                  height: 62,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: scheme.primary,
                    border: Border.all(
                        color: scheme.surfaceContainerLow, width: 5),
                    boxShadow: const [
                      BoxShadow(
                          blurRadius: 10,
                          offset: Offset(0, 4),
                          color: Color(0x26000000)),
                    ],
                  ),
                  child: Icon(Icons.menu_book_outlined,
                      color: scheme.onPrimary, size: 24),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
