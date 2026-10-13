// Activity tab — 12-week heat strip of active days, per-day minutes/words,
// statistics per period, session history, and manual (off-app) session
// entry. All figures come from the shared getProgressStats /
// getProgressStatsForPeriod derivation; manual records use the shared
// validation so only 1–1440-minute, past-dated, valid-range sessions count.
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../mushaf/chapter_names.dart';
import '../sessions/session_store.dart';
import '../stores/manual_sessions.dart';
import '../theme.dart';
import '../ui/primitives.dart';
import 'home_screen.dart' show durationLabel;

class ActivityScreen extends StatefulWidget {
  const ActivityScreen({
    super.key,
    required this.sessions,
    required this.manualSessions,
    required this.onOpenSession,
    required this.onReaderAt,
    required this.onOpenSessions,
  });

  final SessionStore sessions;
  final ManualSessionStore manualSessions;
  final ValueChanged<Json> onOpenSession;
  final void Function(int chapter, int verse) onReaderAt;
  final VoidCallback onOpenSessions;

  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  String _period = 'LIFETIME';
  String? _heatDay;

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    return AnimatedBuilder(
      animation: Listenable.merge([widget.sessions, widget.manualSessions]),
      builder: (context, _) {
        final stats = getProgressStats(
            widget.sessions.sessions, widget.manualSessions.sessions, now);
        final days =
            (stats['days'] as List?)?.cast<Json>() ?? const <Json>[];
        final theme = Theme.of(context);
        final scheme = theme.colorScheme;
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: [
            // Page header.
            Text('Activity', style: theme.textTheme.headlineMedium),
            Text(
              'Your practice, day by day.',
              style: theme.textTheme.bodyMedium
                  ?.copyWith(color: scheme.onSurfaceVariant),
            ),
            const SizedBox(height: 8),
            const Rule(),
            const SizedBox(height: 12),
            Card(
              child: ListRow(
                icon: Icons.history_outlined,
                title: const Text('Saved sessions'),
                subtitle: const Text(
                    'Recitations, recordings and review links'),
                onTap: widget.onOpenSessions,
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: StatTile(
                    label: 'Current streak',
                    value: '${stats['currentStreak'] as num? ?? 0} days',
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: StatTile(
                    label: 'Sessions saved',
                    value: '${stats['sessionCount'] ?? widget.sessions.sessions.length}',
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            _HeatStrip(
                days: days,
                now: now,
                selected: _heatDay,
                onSelect: (key) => setState(() => _heatDay = key)),
            const SizedBox(height: 12),
            _periodStats(now),
            const SizedBox(height: 12),
            FilledButton.tonalIcon(
              icon: const Icon(Icons.add),
              label: const Text('Add a session done outside the app'),
              onPressed: _addSession,
            ),
            const SizedBox(height: 12),
            _history(now),
          ],
        );
      },
    );
  }

  Widget _periodStats(DateTime now) {
    var cutoff = DateTime(now.year, now.month, now.day);
    switch (_period) {
      case 'DAY':
        break;
      case 'WEEK':
        cutoff =
            cutoff.subtract(Duration(days: (cutoff.weekday - 1) % 7));
      case 'MONTH':
        cutoff = DateTime(cutoff.year, cutoff.month, 1);
      case 'YEAR':
        cutoff = DateTime(cutoff.year, 1, 1);
      default:
        cutoff = DateTime(1970);
    }
    final filtered = getProgressStatsForPeriod(
        widget.sessions.sessions, widget.manualSessions.sessions, cutoff, now);
    final rows = [
      ('Practice time',
          durationLabel((filtered['durationSeconds'] as num? ?? 0).toDouble())),
      ('Quran coverage',
          '${(filtered['completionPercent'] as num? ?? 0).toStringAsFixed(1)}%'),
      ('Complete verses',
          '${(filtered['completedVerseKeys'] as List?)?.length ?? 0}'),
      ('Words covered', '${filtered['confirmedWords'] ?? 0}'),
      ('Complete pages',
          '${(filtered['completedPages'] as List?)?.length ?? 0}'),
      ('Practice sessions', '${filtered['sessionCount'] ?? 0}'),
      ('Active days', '${(filtered['activeDays'] as List?)?.length ?? 0}'),
      ('Memory practice verses',
          '${(filtered['memorizedVerseKeys'] as List?)?.length ?? 0}'),
    ];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Statistics', style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 8),
            ChipGroup<String>(
              values: const ['DAY', 'WEEK', 'MONTH', 'YEAR', 'LIFETIME'],
              selected: _period,
              onChanged: (v) => setState(() => _period = v),
              labelOf: (v) => switch (v) {
                'DAY' => 'Day',
                'WEEK' => 'Week',
                'MONTH' => 'Month',
                'YEAR' => 'Year',
                _ => 'All',
              },
            ),
            const SizedBox(height: 8),
            for (final row in rows)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Expanded(child: Text(row.$1)),
                    Text(row.$2, style: hifzDisplay(context, 16)),
                  ],
                ),
              ),
            Text(
              'Unique coverage within the selected period. Recording segments count on their starting date; manual records count as reported; sample tests are excluded.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }

  Widget _history(DateTime now) {
    final records = <({String type, Json session, String sort})>[];
    for (final session in widget.sessions.sessions) {
      records.add((
        type: 'recitation',
        session: session,
        sort: '${session['updatedAt']}',
      ));
    }
    for (final session in widget.manualSessions.sessions) {
      records.add((
        type: 'manual',
        session: session,
        sort: '${session['startedAt']}',
      ));
    }
    records.sort((a, b) => b.sort.compareTo(a.sort));
    return Card(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: Text('Session history',
                style: Theme.of(context).textTheme.titleSmall),
          ),
          if (records.isEmpty)
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text('Your saved practice will appear here.'),
            ),
          for (final record in records)
            record.type == 'recitation'
                ? ListTile(
                    dense: true,
                    leading: Icon(record.session['kind'] == 'sample'
                        ? Icons.science_outlined
                        : Icons.mic_none),
                    title: Text(
                        '${record.session['startWordKey'] ?? ''} → ${record.session['resumeWordKey'] ?? ''}'),
                    subtitle: Text(
                        '${record.session['kind'] == 'sample' ? 'Sample test' : record.session['memorization'] == true ? 'Memorization practice' : 'Recitation'} · '
                        '${record.session['status']} · '
                        '${durationLabel((record.session['durationSeconds'] as num? ?? 0).toDouble())}'),
                    onTap: () => widget.onOpenSession(record.session),
                  )
                : ListTile(
                    dense: true,
                    leading: const Icon(Icons.eco_outlined),
                    title: Text(
                        '${record.session['startVerse']} – ${record.session['endVerse']}'),
                    subtitle: Text(
                        'Manually added · ${record.session['memory'] == true ? 'Memorization' : 'Recitation'} · '
                        '${durationLabel((record.session['duration'] as num) * 60)}'),
                    trailing: IconButton(
                      tooltip: 'Remove session',
                      icon: const Icon(Icons.delete_outline, size: 18),
                      onPressed: () => _removeManual(record.session),
                    ),
                    onTap: () {
                      final parts = '${record.session['startVerse']}'
                          .split(':')
                          .map(int.tryParse)
                          .toList();
                      if (parts.length == 2 &&
                          parts[0] != null &&
                          parts[1] != null) {
                        widget.onReaderAt(parts[0]!, parts[1]!);
                      }
                    },
                  ),
        ],
      ),
    );
  }

  void _removeManual(Json session) {
    final removed = widget.manualSessions.remove(session['id'] as String);
    if (removed == null) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: const Text('Session removed.'),
      action: SnackBarAction(
          label: 'Undo',
          onPressed: () => widget.manualSessions.restore(removed)),
    ));
  }

  Future<void> _addSession() async {
    final entry = await showModalBottomSheet<Json>(
      context: context,
      isScrollControlled: true,
      builder: (sheet) => Padding(
        padding: EdgeInsets.only(
            bottom: MediaQuery.of(sheet).viewInsets.bottom),
        child: const _AddSessionSheet(),
      ),
    );
    if (entry == null || !mounted) return;
    if (widget.manualSessions.add(entry)) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(
              '${entry['duration']}-minute session added to Activity')));
    } else {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text('That session could not be saved.')));
    }
  }
}

/// 12 weeks × 7 days of activity dots (newest week last), tap for details.
class _HeatStrip extends StatelessWidget {
  const _HeatStrip(
      {required this.days,
      required this.now,
      required this.selected,
      required this.onSelect});

  final List<Json> days;
  final DateTime now;
  final String? selected;
  final ValueChanged<String> onSelect;

  @override
  Widget build(BuildContext context) {
    final byDate = {for (final day in days) day['date'] as String: day};
    final today = DateTime(now.year, now.month, now.day);
    // Align to week start (Monday) 11 weeks back + the current week.
    final start = today.subtract(Duration(days: (today.weekday - 1) + 77));
    final maxSeconds = max<double>(
        60,
        days.fold<double>(
            0,
            (best, day) =>
                max(best, (day['durationSeconds'] as num).toDouble())));
    final selectedDay = selected == null ? null : byDate[selected!];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Activity tracker',
                style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 8),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                for (var week = 0; week < 12; week++)
                  Expanded(
                    child: Column(
                      children: [
                        for (var d = 0; d < 7; d++)
                          _dayCell(
                              start
                                  .add(Duration(days: week * 7 + d)),
                              byDate,
                              today,
                              maxSeconds,
                              context),
                      ],
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              selected == null
                  ? 'Select a day to view your practice.'
                  : selectedDay == null
                      ? 'No recorded practice on $selected.'
                      : '$selected: ${selectedDay['sessions']} sessions · '
                          '${durationLabel((selectedDay['durationSeconds'] as num).toDouble())} · '
                          '${selectedDay['completedVerses']} complete verses',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }

  Widget _dayCell(DateTime date, Map<String, Json> byDate, DateTime today,
      double maxSeconds, BuildContext context) {
    final key = localDayKey(date);
    final day = byDate[key];
    final future = date.isAfter(today);
    final intensity = day == null
        ? 0.0
        : max(0.15, (day['durationSeconds'] as num).toDouble() / maxSeconds);
    final scheme = Theme.of(context).colorScheme;
    final isToday = key == localDayKey(today);
    return Padding(
      padding: const EdgeInsets.all(1.5),
      child: InkWell(
        onTap: future ? null : () => onSelect(key),
        borderRadius: BorderRadius.circular(3),
        child: Container(
          height: 14,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(3),
            color: future
                ? Colors.transparent
                : key == selected
                    ? scheme.primaryContainer
                    : scheme.surfaceContainerHighest,
            border: isToday ? Border.all(color: scheme.primary) : null,
          ),
          child: day == null
              ? null
              : Center(
                  child: Container(
                    width: 5,
                    height: 5,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: scheme.secondary
                          .withValues(alpha: 0.4 + 0.6 * intensity),
                    ),
                  ),
                ),
        ),
      ),
    );
  }
}

class _AddSessionSheet extends StatefulWidget {
  const _AddSessionSheet();

  @override
  State<_AddSessionSheet> createState() => _AddSessionSheetState();
}

class _AddSessionSheetState extends State<_AddSessionSheet> {
  int _startChapter = 1;
  int _startVerse = 1;
  int _endChapter = 1;
  int _endVerse = 7;
  final _minutes = TextEditingController(text: '10');
  bool _memory = false;
  DateTime _when = DateTime.now();
  String? _error;

  String? _validate() {
    final minutes = int.tryParse(_minutes.text);
    if (minutes == null || minutes < 1 || minutes > 24 * 60) {
      return 'Duration must be between 1 and 1440 minutes.';
    }
    final first = verseOrdinal('$_startChapter:$_startVerse');
    final last = verseOrdinal('$_endChapter:$_endVerse');
    if (first == null || last == null || last < first) {
      return 'Choose a valid verse range (start before end).';
    }
    if (_when.isAfter(DateTime.now())) {
      return 'The session date cannot be in the future.';
    }
    return null;
  }

  /// Two linked dropdowns for a `c:v` verse pick (valid against the shared
  /// verse counts).
  Widget _versePicker({
    required String label,
    required int chapter,
    required int verse,
    required void Function(int chapter, int verse) onChanged,
  }) {
    final total = chapterVerseCount(chapter);
    final safeVerse = verse.clamp(1, total);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.bodySmall),
        Row(
          children: [
            Expanded(
              flex: 2,
              child: DropdownButton<int>(
                value: chapter,
                isExpanded: true,
                items: [
                  for (var c = 1; c <= 114; c++)
                    DropdownMenuItem(value: c, child: Text('$c')),
                ],
                onChanged: (value) {
                  if (value != null) {
                    onChanged(value, min(verse, chapterVerseCount(value)));
                  }
                },
              ),
            ),
            const Text(' : '),
            Expanded(
              child: DropdownButton<int>(
                value: safeVerse,
                isExpanded: true,
                items: [
                  for (var v = 1; v <= total; v++)
                    DropdownMenuItem(value: v, child: Text('$v')),
                ],
                onChanged: (value) {
                  if (value != null) onChanged(chapter, value);
                },
              ),
            ),
          ],
        ),
      ],
    );
  }

  @override
  void dispose() {
    _minutes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Add a session',
              style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 8),
          const Text(
              'Log Quran practice done away from the app. It counts toward coverage and goals as reported.'),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: _versePicker(
                  label: 'From',
                  chapter: _startChapter,
                  verse: _startVerse,
                  onChanged: (chapter, verse) => setState(() {
                    _startChapter = chapter;
                    _startVerse = verse;
                  }),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _versePicker(
                  label: 'To',
                  chapter: _endChapter,
                  verse: _endVerse,
                  onChanged: (chapter, verse) => setState(() {
                    _endChapter = chapter;
                    _endVerse = verse;
                  }),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _minutes,
                  keyboardType: TextInputType.number,
                  decoration:
                      const InputDecoration(labelText: 'Duration (minutes)'),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.schedule, size: 18),
                  label: Text(
                      '${_when.year}-${_when.month.toString().padLeft(2, '0')}-${_when.day.toString().padLeft(2, '0')} '
                      '${_when.hour.toString().padLeft(2, '0')}:${_when.minute.toString().padLeft(2, '0')}'),
                  onPressed: () async {
                    final date = await showDatePicker(
                      context: context,
                      initialDate: _when,
                      firstDate: DateTime(2020),
                      lastDate: DateTime.now(),
                    );
                    if (date == null || !context.mounted) return;
                    final time = await showTimePicker(
                        context: context,
                        initialTime: TimeOfDay.fromDateTime(_when));
                    if (time == null || !context.mounted) return;
                    setState(() => _when = DateTime(date.year, date.month,
                        date.day, time.hour, time.minute));
                  },
                ),
              ),
            ],
          ),
          SwitchListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            title: const Text('Memorization practice'),
            value: _memory,
            onChanged: (value) => setState(() => _memory = value),
          ),
          if (_error != null)
            Text(_error!,
                style:
                    TextStyle(color: Theme.of(context).colorScheme.error)),
          const SizedBox(height: 8),
          FilledButton(
            onPressed: () {
              final error = _validate();
              if (error != null) {
                setState(() => _error = error);
                return;
              }
              Navigator.of(context).pop({
                'id':
                    'manual-${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}',
                'duration': int.parse(_minutes.text),
                'startVerse': '$_startChapter:$_startVerse',
                'endVerse': '$_endChapter:$_endVerse',
                'startedAt': _when.toIso8601String(),
                'memory': _memory,
              });
            },
            child: const Text('Add session'),
          ),
        ],
      ),
    );
  }
}
