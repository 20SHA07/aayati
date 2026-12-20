// Mic-start chooser — mobile counterpart of
// apps/web/app/recitation-mode-sheet.tsx. Plain recitation follow-along, or
// recitation that also shows the waiting word's tajweed rules and offers a
// practice drill. Returns the chosen mode ('recitation' | 'tajweed') or null
// when dismissed. The note is honest: markup teaches the rules; nothing
// grades the learner's pronunciation.
import 'package:flutter/material.dart';

import '../prefs.dart';

Future<String?> showRecitationModeSheet(BuildContext context, AppPrefs prefs) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    builder: (_) => Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: RecitationModeSheet(prefs: prefs),
    ),
  );
}

class RecitationModeSheet extends StatefulWidget {
  const RecitationModeSheet({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  State<RecitationModeSheet> createState() => _RecitationModeSheetState();
}

class _RecitationModeSheetState extends State<RecitationModeSheet> {
  void _choose(String mode) {
    widget.prefs.recitationMode = mode;
    widget.prefs.save();
    Navigator.of(context).pop(mode);
  }

  void _setFollow(bool follow) {
    widget.prefs.followPastMistakes = follow;
    widget.prefs.save();
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final prefs = widget.prefs;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('How should I listen?',
                style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 12),
            _option(
              icon: Icons.mic,
              title: 'Recitation',
              subtitle: 'Follow my words',
              selected: prefs.recitationMode == 'recitation',
              onTap: () => _choose('recitation'),
            ),
            const SizedBox(height: 8),
            _option(
              icon: Icons.menu_book_outlined,
              title: 'Recitation + Tajweed',
              subtitle:
                  'Also show the tajweed rules on each word I need to repeat, and offer tajweed practice for them',
              selected: prefs.recitationMode == 'tajweed',
              onTap: () => _choose('tajweed'),
            ),
            const SizedBox(height: 16),
            Text('When I make a mistake',
                style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 8),
            _option(
              icon: Icons.front_hand_outlined,
              title: 'Stop and wait',
              subtitle:
                  'Play a sound and hold at the word until I say it correctly, or I tap Skip word',
              selected: !prefs.followPastMistakes,
              onTap: () => _setFollow(false),
            ),
            const SizedBox(height: 8),
            _option(
              icon: Icons.skip_next_outlined,
              title: 'Keep going',
              subtitle: 'Mark the word in red for review and keep following me',
              selected: prefs.followPastMistakes,
              onTap: () => _setFollow(true),
            ),
            CheckboxListTile(
              value: prefs.askRecitationMode,
              title: const Text('Ask me every time'),
              controlAffinity: ListTileControlAffinity.leading,
              contentPadding: EdgeInsets.zero,
              onChanged: (value) {
                prefs.askRecitationMode = value ?? true;
                prefs.save();
                setState(() {});
              },
            ),
            Text(
              'Tajweed rules are shown from the Mushaf markup. The app does not grade your pronunciation.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }

  Widget _option({
    required IconData icon,
    required String title,
    required String subtitle,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          border: Border.all(
              color: selected
                  ? Theme.of(context).colorScheme.primary
                  : Theme.of(context).dividerColor),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          children: [
            Icon(icon, size: 22),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title,
                      style: const TextStyle(fontWeight: FontWeight.w600)),
                  Text(subtitle,
                      style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
