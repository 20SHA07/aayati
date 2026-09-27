// Home dashboard — mobile counterpart of the web Dashboard tab. All figures
// come from the shared getProgressStats derivation over saved recitation
// sessions plus manual records; the Ayah of the day is deterministic per
// local date (the web shows a fixed card — this one rotates).
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../goals/goals_store.dart';
import '../memorization/memorization_store.dart';
import '../mushaf/chapter_names.dart';
import '../sessions/session_store.dart';
import '../stores/manual_sessions.dart';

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
    required this.onResumeSession,
    required this.onReaderAt,
  });

  final SessionStore sessions;
  final GoalsStore goals;
  final ManualSessionStore manualSessions;
  final MemorizationStore memorization;
  final VoidCallback onRecite;
  final VoidCallback onListen;
  final VoidCallback onOpenReview;
  final VoidCallback onOpenSettings;
  final ValueChanged<Json> onResumeSession;
  final void Function(int chapter, int verse) onReaderAt;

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
      animation: Listenable.merge([sessions, goals, manualSessions, memorization]),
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
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Salam!',
                          style: Theme.of(context).textTheme.headlineSmall),
                      Text(
                        (stats['todayDurationSeconds'] as num? ?? 0) > 0
                            ? '${durationLabel((stats['todayDurationSeconds'] as num).toDouble())} of Quran practice today. Keep returning to what matters.'
                            : 'A little each day, a lasting connection with the Quran.',
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Settings',
                  icon: const Icon(Icons.settings_outlined),
                  onPressed: onOpenSettings,
                ),
              ],
            ),
            const SizedBox(height: 8),
            _StreakCard(stats: stats, now: now),
            const SizedBox(height: 12),
            if (resumable.isNotEmpty || due > 0)
              Card(
                child: Column(
                  children: [
                    if (resumable.isNotEmpty)
                      ListTile(
                        leading: const Icon(Icons.play_circle_outline),
                        title: const Text('Continue where you paused'),
                        subtitle: Text(
                            '${_passageLabel(resumable.first)} · '
                            '${(resumable.first['confirmedWordKeys'] as List?)?.length ?? 0} confirmed words'),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => onResumeSession(resumable.first),
                      ),
                    if (due > 0)
                      ListTile(
                        leading: const Icon(Icons.rate_review_outlined),
                        title: Text(
                            '$due ${due == 1 ? 'word' : 'words'} to review'),
                        subtitle: const Text(
                            'Review skipped or uncertain words'),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: onOpenReview,
                      ),
                  ],
                ),
              ),
            const SizedBox(height: 4),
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
                  child: FilledButton.tonalIcon(
                    icon: const Icon(Icons.headphones),
                    label: const Text('Listen & practice'),
                    onPressed: onListen,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Card(
              child: FutureBuilder<String?>(
                future: verseText(ayahParts[0], ayahParts[1]),
                builder: (context, snapshot) => ListTile(
                  leading: const Icon(Icons.wb_sunny_outlined),
                  title: Text(snapshot.data ?? '',
                      textDirection: TextDirection.rtl,
                      style: const TextStyle(
                          fontFamily: 'Noto Naskh Arabic', fontSize: 20)),
                  subtitle: FutureBuilder<String>(
                    future: chapterSubtitle(ayahParts[0]),
                    builder: (context, name) =>
                        Text('${name.data ?? 'Quran'} $ayahKey'),
                  ),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => onReaderAt(ayahParts[0], ayahParts[1]),
                ),
              ),
            ),
            const SizedBox(height: 12),
            _ProgressGrid(stats: stats, memorization: memorization),
            const SizedBox(height: 12),
            if (active.isNotEmpty)
              Card(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
                      child: Text('Today’s goals'),
                    ),
                    for (final goal in active.take(2))
                      _GoalTile(goal: goal, stats: stats,
                          sessions: sessions.sessions,
                          manuals: manualSessions.sessions, now: now),
                  ],
                ),
              ),
            if (active.isNotEmpty) const SizedBox(height: 12),
            if (sessionList.isNotEmpty)
              Card(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
                      child: Text('Recent'),
                    ),
                    for (final session in sessionList.take(3))
                      ListTile(
                        dense: true,
                        leading: Icon(session['kind'] == 'sample'
                            ? Icons.science_outlined
                            : Icons.mic_none),
                        title: Text(_passageLabel(session)),
                        subtitle: Text(
                            '${session['status']} · ${(session['confirmedWordKeys'] as List?)?.length ?? 0} words'),
                        onTap: () => onResumeSession(session),
                      ),
                  ],
                ),
              ),
            if (sessionList.isEmpty)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    children: [
                      const Icon(Icons.menu_book_outlined, size: 30),
                      const SizedBox(height: 6),
                      const Text('Your practice starts here'),
                      Text(
                        'Saved recitations and manually added sessions will appear here.',
                        style: Theme.of(context).textTheme.bodySmall,
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _StreakCard extends StatelessWidget {
  const _StreakCard({required this.stats, required this.now});

  final Json stats;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final days = (stats['days'] as List?) ?? const [];
    final activeKeys = {
      for (final day in days)
        if ((day['sessions'] as num? ?? 0) > 0) day['date'] as String,
    };
    final week = List.generate(7, (index) {
      final day = now.subtract(Duration(days: 6 - index));
      return localDayKey(day);
    });
    final streak = stats['currentStreak'] as num? ?? 0;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Icon(Icons.local_fire_department,
                size: 36,
                color: streak > 0
                    ? Theme.of(context).colorScheme.primary
                    : Theme.of(context).disabledColor),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('$streak ${streak == 1 ? 'day' : 'days'} streak',
                      style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      for (final key in week)
                        Padding(
                          padding: const EdgeInsets.only(right: 5),
                          child: Icon(
                            activeKeys.contains(key)
                                ? Icons.check_circle
                                : Icons.circle_outlined,
                            size: 16,
                            color: activeKeys.contains(key)
                                ? Theme.of(context).colorScheme.primary
                                : Theme.of(context).disabledColor,
                          ),
                        ),
                    ],
                  ),
                  Text(
                    'Longest ${stats['longestStreak'] ?? 0} days',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ProgressGrid extends StatelessWidget {
  const _ProgressGrid({required this.stats, required this.memorization});

  final Json stats;
  final MemorizationStore memorization;

  @override
  Widget build(BuildContext context) {
    final percent =
        (stats['completionPercent'] as num? ?? 0).toStringAsFixed(1);
    final verses = (stats['completedVerseKeys'] as List?)?.length ?? 0;
    final marks = memorization.memorizationPercent.toStringAsFixed(1);
    final tiles = [
      ('Quran coverage', '$percent%'),
      ('Memory marks', '$marks%'),
      ('Practice time',
          durationLabel((stats['durationSeconds'] as num? ?? 0).toDouble())),
      ('Complete verses', '$verses'),
    ];
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 8,
      crossAxisSpacing: 8,
      childAspectRatio: 2.4,
      children: [
        for (final tile in tiles)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(tile.$2,
                      style: Theme.of(context).textTheme.titleLarge),
                  Text(tile.$1,
                      style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

class _GoalTile extends StatelessWidget {
  const _GoalTile(
      {required this.goal,
      required this.stats,
      required this.sessions,
      required this.manuals,
      required this.now});

  final Json goal;
  final Json stats;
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
        width: 48,
        child: LinearProgressIndicator(
            value: ((progress['percent'] as num?) ?? 0) / 100),
      ),
    );
  }
}
