// Home dashboard — mobile counterpart of the web Dashboard tab. All figures
// come from the shared getProgressStats derivation over saved recitation
// sessions plus manual records; the Ayah of the day is deterministic per
// local date (the web shows a fixed card — this one rotates).
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../goals/goals_store.dart';
import '../memorization/memorization_store.dart';
import '../mushaf/chapter_names.dart';
import '../quran_meta.dart';
import '../recitation/session_controller.dart' show wordPage;
import '../sessions/session_store.dart';
import '../stores/manual_sessions.dart';
import '../ui/primitives.dart';

String durationLabel(double seconds) {
  final total = seconds < 0 ? 0 : seconds.floor();
  if (total >= 3600) return '${total ~/ 3600}h ${(total % 3600) ~/ 60}m';
  if (total >= 60) {
    return '${total ~/ 60}m${total % 60 != 0 ? ' ${total % 60}s' : ''}';
  }
  return '${total}s';
}

/// Deterministic verse of the day: the local date's ordinal picks one of the
/// 6,236 verses (same verse all day, rotates daily, no randomness).
String ayahOfDayKey(DateTime now) {
  final ordinal =
      DateTime(now.year, now.month, now.day).millisecondsSinceEpoch ~/
          86400000;
  final index = ordinal % 6236;
  var seen = 0;
  for (var c = 0; c < verseWordCounts.length; c++) {
    final verses = verseWordCounts[c];
    if (index - seen < verses.length) return '${c + 1}:${index - seen + 1}';
    seen += verses.length;
  }
  return '1:1';
}

class HomeScreen extends StatelessWidget {
  const HomeScreen({
    super.key,
    required this.sessions,
    required this.goals,
    required this.manualSessions,
    required this.memorization,
    required this.onRecite,
    required this.onListen,
    required this.onOpenReview,
    required this.onOpenSettings,
    required this.onToggleTheme,
    required this.onResumeSession,
    required this.onReaderAt,
    required this.onTabChange,
  });

  final SessionStore sessions;
  final GoalsStore goals;
  final ManualSessionStore manualSessions;
  final MemorizationStore memorization;
  final VoidCallback onRecite;
  final VoidCallback onListen;
  final VoidCallback onOpenReview;
  final VoidCallback onOpenSettings;
  final VoidCallback onToggleTheme;
  final ValueChanged<Json> onResumeSession;
  final void Function(int chapter, int verse) onReaderAt;
  final ValueChanged<int> onTabChange;

  String _passageLabel(Json session) {
    String ref(String? key) {
      if (key == null) return '';
      final parts = key.split(':');
      return parts.length >= 2 ? '${parts[0]}:${parts[1]}' : key;
    }

    final start = ref(session['startWordKey'] as String?);
    final last = ref((session['confirmedWordKeys'] as List?)?.lastOrNull
        as String? ??
        session['resumeWordKey'] as String?);
    return last.isEmpty || last == start ? start : '$start – $last';
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    return AnimatedBuilder(
      animation:
          Listenable.merge([sessions, goals, manualSessions, memorization]),
      builder: (context, _) {
        final stats = getProgressStats(
            sessions.sessions, manualSessions.sessions, now);
        final sessionList = [...sessions.sessions]..sort((a, b) =>
            ('${b['updatedAt']}').compareTo('${a['updatedAt']}'));
        final resumable = sessionList
            .where((s) =>
                s['kind'] == 'recitation' &&
                s['resumeWordKey'] != null &&
                (s['status'] == 'paused' || s['status'] == 'interrupted'))
            .toList()
          ..sort((a, b) =>
              (b['updatedAt'] as String).compareTo(a['updatedAt'] as String));
        final due = getReviewHistory(sessionList, now)
            .where((item) => item['state'] == 'open')
            .length;
        final active = goals.goals
            .where((goal) => goal['archived'] != true)
            .toList();
        final ayahKey = ayahOfDayKey(now);
        final ayahParts = ayahKey.split(':').map(int.parse).toList();
        final fresh = sessions.sessions.isEmpty &&
            manualSessions.sessions.isEmpty &&
            memorization.marks.values.every((count) => count == 0);
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            // Greeting header.
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Salam',
                          style: Theme.of(context)
                              .textTheme
                              .headlineMedium),
                      DateCaption(now),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: Theme.of(context).brightness == Brightness.dark
                      ? 'Light mode'
                      : 'Dark mode',
                  icon: Icon(Theme.of(context).brightness == Brightness.dark
                      ? Icons.light_mode_outlined
                      : Icons.dark_mode_outlined),
                  onPressed: onToggleTheme,
                ),
                IconButton(
                  tooltip: 'Account',
                  icon: const Icon(Icons.person_outline),
                  onPressed: () => ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                          content: Text(
                              'Account is local on this device'))),
                ),
                IconButton(
                  tooltip: 'Settings',
                  icon: const Icon(Icons.settings_outlined),
                  onPressed: onOpenSettings,
                ),
              ],
            ),
            const SizedBox(height: 4),
            const Rule(),
            const SizedBox(height: 12),
            if (fresh) ...[
              const Text(
                  'Tap Recite and read aloud. The app follows you word by word.'),
              const SizedBox(height: 12),
            ],
            _ContinueCard(
              resumable: resumable.isNotEmpty ? resumable.first : null,
              ayahChapter: ayahParts[0],
              ayahVerse: ayahParts[1],
              ayahKey: ayahKey,
              passageLabel:
                  resumable.isNotEmpty ? _passageLabel(resumable.first) : null,
              onResume: resumable.isNotEmpty
                  ? () => onResumeSession(resumable.first)
                  : null,
              onRead: () => onReaderAt(ayahParts[0], ayahParts[1]),
              onRecite: onRecite,
            ),
            const SizedBox(height: 16),
            const Overline('Today'),
            const SizedBox(height: 6),
            Card(
              child: Column(
                children: [
                  if (active.isEmpty)
                    ListRow(
                      icon: Icons.event_note_outlined,
                      title: const Text('Set a daily plan'),
                      subtitle:
                          const Text('Create a small recurring goal'),
                      onTap: () => onTabChange(1),
                    ),
                  for (final goal in active.take(3))
                    _GoalRow(
                        goal: goal,
                        sessions: sessions.sessions,
                        manuals: manualSessions.sessions,
                        now: now),
                  if (due > 0)
                    ListRow(
                      icon: Icons.rate_review_outlined,
                      title: Text(
                          '$due ${due == 1 ? 'word' : 'words'} to review'),
                      subtitle:
                          const Text('Review skipped or uncertain words'),
                      onTap: onOpenReview,
                    ),
                ],
              ),
            ),
            if (!fresh) ...[
            const SizedBox(height: 16),
            const Overline('Progress'),
            const SizedBox(height: 6),
            _ProgressGrid(stats: stats, now: now),
            const SizedBox(height: 16),
            Row(
              children: [
                const Expanded(child: Overline('Recent')),
                TextButton(
                    onPressed: () => onTabChange(3),
                    child: const Text('Add session')),
                TextButton(
                    onPressed: () => onTabChange(3),
                    child: const Text('All activity')),
              ],
            ),
            const SizedBox(height: 6),
            if (sessionList.isNotEmpty)
              Card(
                child: Column(
                  children: [
                    for (final session in sessionList.take(3))
                      ListRow(
                        icon: session['kind'] == 'sample'
                            ? Icons.science_outlined
                            : Icons.mic_none,
                        title: Text(_passageLabel(session)),
                        subtitle: Text(
                            '${session['status']} · ${(session['confirmedWordKeys'] as List?)?.length ?? 0} words'),
                        onTap: () => onResumeSession(session),
                      ),
                  ],
                ),
              )
            else
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Column(
                    children: [
                      Icon(Icons.menu_book_outlined, size: 30),
                      SizedBox(height: 6),
                      Text('Your practice starts here'),
                      Text(
                        'Saved recitations and manually added sessions will appear here.',
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 12),
            // Quick actions.
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    icon: const Icon(Icons.mic),
                    label: const Text('Recite'),
                    onPressed: onRecite,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    icon: const Icon(Icons.headphones_outlined),
                    label: const Text('Listen'),
                    onPressed: onListen,
                  ),
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

/// Hero continue card — girih-ornamented framed card. Shows the resumable
/// session when one exists, otherwise the ayah of the day.
class _ContinueCard extends StatelessWidget {
  const _ContinueCard({
    required this.resumable,
    required this.ayahChapter,
    required this.ayahVerse,
    required this.ayahKey,
    required this.passageLabel,
    required this.onResume,
    required this.onRead,
    required this.onRecite,
  });

  final Json? resumable;
  final int ayahChapter;
  final int ayahVerse;
  final String ayahKey;
  final String? passageLabel;
  final VoidCallback? onResume;
  final VoidCallback onRead;
  final VoidCallback onRecite;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    final resumeKey = resumable?['resumeWordKey'] as String?;
    final resumeRef = resumeKey?.split(':').take(2).join(':');
    final chapterId = resumeRef != null
        ? int.tryParse(resumeRef.split(':').first) ?? ayahChapter
        : ayahChapter;
    final meta = verseMeta(resumeRef ?? ayahKey);
    final page = resumeKey != null
        ? wordPage(resumeKey)
        : wordPage('$ayahChapter:$ayahVerse:1');
    return FramedCard(
      girih: true,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Overline(
                resumable != null ? 'Last recitation' : 'Begin reading'),
            const SizedBox(height: 6),
            FutureBuilder<String>(
              future: chapterName(chapterId),
              builder: (context, name) => Text(name.data ?? 'Quran',
                  style: theme.textTheme.titleLarge),
            ),
            Text(
              resumable != null
                  ? '${passageLabel ?? resumeRef} · '
                      '${(resumable!['confirmedWordKeys'] as List?)?.length ?? 0} confirmed words'
                  : 'Ayah of the day · $ayahKey',
              style: theme.textTheme.bodyMedium
                  ?.copyWith(color: scheme.onSurfaceVariant),
            ),
            Text(
              'Page ${page ?? '—'} · Juz ${meta.juz} · Hizb ${meta.hizb}',
              style: theme.textTheme.bodySmall
                  ?.copyWith(color: scheme.onSurfaceVariant),
            ),
            FutureBuilder<String?>(
              future: verseText(chapterId,
                  resumeRef == null ? ayahVerse : int.tryParse(resumeRef.split(':').last) ?? ayahVerse),
              builder: (context, snapshot) {
                final text = snapshot.data;
                if (text == null || text.isEmpty) {
                  return const SizedBox.shrink();
                }
                final words = text.split(' ').take(12).join(' ');
                return Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(words,
                      textDirection: TextDirection.rtl,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                          fontFamily: 'Noto Naskh Arabic',
                          fontSize: 24,
                          height: 1.6)),
                );
              },
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: FilledButton(
                    onPressed: resumable != null ? onResume : onRead,
                    child: Text(resumable != null
                        ? 'Resume'
                        : 'Continue reading'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: onRecite,
                    icon: const Icon(Icons.mic_none, size: 18),
                    label: const Text('Recite'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _ProgressGrid extends StatelessWidget {
  const _ProgressGrid({required this.stats, required this.now});

  final Json stats;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final percent =
        (stats['completionPercent'] as num? ?? 0).toStringAsFixed(1);
    final verses = (stats['memorizedVerseKeys'] as List?)?.length ?? 0;
    final streak = stats['currentStreak'] as num? ?? 0;
    final days = (stats['days'] as List?) ?? const [];
    final activeKeys = {
      for (final day in days)
        if ((day['sessions'] as num? ?? 0) > 0) day['date'] as String,
    };
    final week = List.generate(
        7, (index) => localDayKey(now.subtract(Duration(days: 6 - index))));
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 8,
      crossAxisSpacing: 8,
      childAspectRatio: 2.0,
      children: [
        StatTile(label: 'Quran covered', value: '$percent%'),
        StatTile(label: 'Memorized verses', value: '$verses'),
        StatTile(
            label: 'Practice time',
            value: durationLabel(
                (stats['durationSeconds'] as num? ?? 0).toDouble())),
        StatTile(
          label: 'Streak',
          value: '$streak days',
          sub: Row(
            children: [
              for (final key in week)
                Padding(
                  padding: const EdgeInsets.only(right: 3, top: 4),
                  child: Icon(
                    activeKeys.contains(key)
                        ? Icons.circle
                        : Icons.circle_outlined,
                    size: 9,
                    color: activeKeys.contains(key)
                        ? theme.colorScheme.secondary
                        : theme.colorScheme.outlineVariant,
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _GoalRow extends StatelessWidget {
  const _GoalRow(
      {required this.goal,
      required this.sessions,
      required this.manuals,
      required this.now});

  final Json goal;
  final List<Json> sessions;
  final List<Json> manuals;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final progress = getGoalProgress(goal, sessions, manuals, now);
    final unit = progress['unit'] ?? 'pages';
    return ListTile(
      dense: true,
      leading: const Icon(Icons.flag_outlined),
      title: Text(goal['name'] as String? ?? 'Goal'),
      subtitle: Text(progress['upcoming'] == true
          ? 'Starts soon'
          : '${progress['value']} / ${progress['target']} $unit this period'),
      trailing: SizedBox(
        width: 28,
        height: 28,
        child: CircularProgressIndicator(
          value: ((progress['percent'] as num?) ?? 0) / 100,
          strokeWidth: 2.5,
        ),
      ),
    );
  }
}
