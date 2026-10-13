// Memorization tab — self-report marks per chapter/juz/hizb (same
// `hifz-memorization-v1` semantics: marks are independent per group and are
// the user's own assessment, never derived from recognition). The recorded
// coverage figure from sessions is shown separately and clearly labelled.
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../memorization/memorization_store.dart';
import '../mushaf/chapter_names.dart';
import '../sessions/session_store.dart';
import '../stores/manual_sessions.dart';
import '../theme.dart';
import '../ui/primitives.dart';

class MemorizationScreen extends StatefulWidget {
  const MemorizationScreen({
    super.key,
    required this.sessions,
    required this.manualSessions,
    required this.memorization,
    required this.onOpenReview,
  });

  final SessionStore sessions;
  final ManualSessionStore manualSessions;
  final MemorizationStore memorization;
  final VoidCallback onOpenReview;

  @override
  State<MemorizationScreen> createState() => _MemorizationScreenState();
}

class _MemorizationScreenState extends State<MemorizationScreen> {
  String _group = memorizationGroups.first;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    return AnimatedBuilder(
      animation:
          Listenable.merge([widget.sessions, widget.manualSessions, widget.memorization]),
      builder: (context, _) {
        final stats = getProgressStats(
            widget.sessions.sessions, widget.manualSessions.sessions, now);
        final marks = widget.memorization.memorizationPercent;
        final memorizedVerses =
            (stats['memorizedVerseKeys'] as List?)?.length ?? 0;
        final completedVerses =
            (stats['completedVerseKeys'] as List?)?.cast<String>() ??
                const <String>[];
        final reviewQueue = (stats['reviewQueue'] as List?)?.length ?? 0;
        final isChapter = _group == memorizationGroups.first;
        final rowCount = isChapter ? 114 : (_group == 'Juz (30)' ? 30 : 60);
        final theme = Theme.of(context);
        final scheme = theme.colorScheme;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            // Page header.
            Text('Memorize',
                style: theme.textTheme.headlineMedium),
            Text(
              'Mark what you carry in memory, in your own words.',
              style: theme.textTheme.bodyMedium
                  ?.copyWith(color: scheme.onSurfaceVariant),
            ),
            const SizedBox(height: 8),
            const Rule(),
            const SizedBox(height: 12),
            FramedCard(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Overline('Your memorization marks'),
                    const SizedBox(height: 4),
                    Text('${marks.toStringAsFixed(1)}%',
                        style: hifzDisplay(context, 44)),
                    const SizedBox(height: 8),
                    HifzProgressBar(marks / 100),
                    const SizedBox(height: 10),
                    const Rule(),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('$memorizedVerses',
                                  style: hifzDisplay(context, 22)),
                              Text('Practiced verses',
                                  style: theme.textTheme.bodySmall?.copyWith(
                                      color: scheme.onSurfaceVariant)),
                            ],
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('$reviewQueue',
                                  style: hifzDisplay(context, 22)),
                              Text('Words to review',
                                  style: theme.textTheme.bodySmall?.copyWith(
                                      color: scheme.onSurfaceVariant)),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Recorded practice is tracked separately from your own memory marks — it is not an assessment of mastery.',
                      style: theme.textTheme.bodySmall
                          ?.copyWith(color: scheme.onSurfaceVariant),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton(
                      onPressed: widget.onOpenReview,
                      child: Text(reviewQueue > 0
                          ? 'Review $reviewQueue words'
                          : 'Open review'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'Chapter (114)', label: Text('Chapters')),
                ButtonSegment(value: 'Juz (30)', label: Text('Juz')),
                ButtonSegment(value: 'Hizb (60)', label: Text('Hizb')),
              ],
              selected: {_group},
              onSelectionChanged: (value) =>
                  setState(() => _group = value.first),
            ),
            const SizedBox(height: 4),
            Text(
              'Tap a portion to update your self-marked progress. Marks are saved on this device.',
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: 4),
            for (var id = 1; id <= rowCount; id++)
              _MarkRow(
                group: _group,
                id: id,
                store: widget.memorization,
                total: isChapter ? chapterVerseCount(id) : 100,
                isChapter: isChapter,
                practiced: isChapter
                    ? completedVerses
                        .where((key) => key.startsWith('$id:'))
                        .length
                    : 0,
              ),
          ],
        );
      },
    );
  }
}

class _MarkRow extends StatelessWidget {
  const _MarkRow({
    required this.group,
    required this.id,
    required this.store,
    required this.total,
    required this.isChapter,
    required this.practiced,
  });

  final String group;
  final int id;
  final MemorizationStore store;
  final int total;
  final bool isChapter;
  final int practiced;

  Future<void> _edit(BuildContext context) async {
    final controller =
        TextEditingController(text: '${store.markFor(group, id)}');
    final saved = await showDialog<int>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(isChapter ? 'Chapter $id' : '${group.split(' ').first} $id'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
                'Mark what you have memorized based on your own assessment.'),
            if (isChapter)
              Text(
                'Saved practice covers $practiced complete verses in this chapter. Recognition coverage does not change your marks.',
                style: Theme.of(dialog).textTheme.bodySmall,
              ),
            TextField(
              controller: controller,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(
                  labelText: isChapter
                      ? 'Memorized verses (of $total)'
                      : 'Memorized percentage'),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                OutlinedButton(
                  onPressed: () => controller.text = '0',
                  child: const Text('Not memorized'),
                ),
                OutlinedButton(
                  onPressed: () => controller.text = '$total',
                  child: const Text('Fully memorized'),
                ),
              ],
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.of(dialog).pop(),
              child: const Text('Cancel')),
          FilledButton(
            onPressed: () =>
                Navigator.of(dialog).pop(int.tryParse(controller.text)),
            child: const Text('Save progress'),
          ),
        ],
      ),
    );
    if (saved != null) store.setMark(group, id, saved, total: total);
  }

  @override
  Widget build(BuildContext context) {
    final count = store.markFor(group, id);
    return Card(
      margin: const EdgeInsets.symmetric(vertical: 3),
      child: ListTile(
        leading: CircleAvatar(
          radius: 15,
          child: Text('$id', style: const TextStyle(fontSize: 12)),
        ),
        title: isChapter
            ? FutureBuilder<String>(
                future: chapterName(id),
                builder: (context, name) => Text(name.data ?? 'Chapter $id'),
              )
            : Text('${group.split(' ').first} $id'),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (isChapter)
              FutureBuilder<int?>(
                future: revelationOrder(id),
                builder: (context, order) => Text(order.data == null
                    ? 'Revealed #—'
                    : 'Revealed #${order.data}'),
              ),
            Text(isChapter
                ? '$count / $total self-marked · $practiced practiced'
                : '$count% self-marked'),
            LinearProgressIndicator(
                value: total > 0 ? count / total : 0),
          ],
        ),
        trailing: count == total
            ? Icon(Icons.check_circle,
                color: Theme.of(context).colorScheme.primary)
            : const Icon(Icons.chevron_right),
        onTap: () => _edit(context),
      ),
    );
  }
}
