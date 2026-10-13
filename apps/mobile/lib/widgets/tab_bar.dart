import 'package:flutter/material.dart';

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
    Widget item(int index, IconData icon, IconData selected, String label) {
      final active = tab == index;
      return Expanded(
        child: InkWell(
          onTap: () => onTab(index),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(active ? selected : icon,
                    size: 22,
                    color:
                        active ? scheme.primary : scheme.onSurfaceVariant),
                const SizedBox(height: 2),
                Text(label,
                    style: TextStyle(
                      fontSize: 11,
                      color:
                          active ? scheme.primary : scheme.onSurfaceVariant,
                    )),
              ],
            ),
          ),
        ),
      );
    }

    return Container(
      height: 64 + MediaQuery.paddingOf(context).bottom,
      decoration: BoxDecoration(
        color: scheme.surfaceContainerLow,
        border: Border(top: BorderSide(color: scheme.outlineVariant)),
      ),
      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: [
          Row(
            children: [
              item(0, Icons.home_outlined, Icons.home_rounded, 'Home'),
              item(1, Icons.event_note_outlined, Icons.event_note_rounded,
                  'Plan'),
              const Expanded(child: SizedBox()),
              item(2, Icons.psychology_outlined, Icons.psychology_rounded,
                  'Memorize'),
              item(3, Icons.insights_outlined, Icons.insights_rounded,
                  'Activity'),
            ],
          ),
          Positioned(
            top: -12,
            child: Semantics(
              button: true,
              label: 'Open Quran',
              child: Material(
                shape: const CircleBorder(),
                color: scheme.primary,
                elevation: 4,
                child: InkWell(
                  customBorder: const CircleBorder(),
                  onTap: onOpenReader,
                  child: Container(
                    width: 56,
                    height: 56,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border:
                          Border.all(color: scheme.surface, width: 4),
                    ),
                    child: Icon(Icons.menu_book_outlined,
                        color: scheme.onPrimary, size: 24),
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
