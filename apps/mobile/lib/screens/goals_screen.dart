// Goals screen — mobile counterpart of the web GoalsPage/GoalEditorPage.
// Goals are SavedGoal-shaped JSON in <documents>/goals.json; progress uses the
// shared getGoalProgress accounting (local-calendar periods, strict order,
// range bounds — see goals.ts). A plain Create button commits; the web's
// hold-to-commit is intentionally not ported.
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../theme.dart';
import '../goals/goals_store.dart';
import '../sessions/session_store.dart';
import '../ui/primitives.dart';

class GoalsScreen extends StatefulWidget {
  const GoalsScreen(
      {super.key, required this.goals, required this.sessions});

  final GoalsStore goals;
  final SessionStore sessions;

  @override
  State<GoalsScreen> createState() => _GoalsScreenState();
}

class _GoalDraft {
  String name = '';
  String action = 'memorize';
  int quantity = 2;
  String unit = 'pages';
  int frequency = 1;
  String interval = 'day';
  String range = 'quran';
  int firstPage = 1;
  int lastPage = 604;
  bool strict = false;
  DateTime startAt = DateTime.now();
}

class _GoalsScreenState extends State<GoalsScreen> {
  String _describe(Json goal) {
    final unit = goal['unit'] ?? 'pages';
    final interval = goal['interval'] ?? 'day';
    final frequency = goal['frequency'] ?? 1;
    return '${(goal['action'] as String? ?? 'recite')[0].toUpperCase()}'
        '${(goal['action'] as String? ?? 'recite').substring(1)} · '
        '${goal['pages']} $unit every '
        '${frequency == 1 ? '' : '$frequency '}$interval'
        '${frequency == 1 ? '' : 's'} · ${rangeName(goal['range'] as String?)}';
  }

  Future<void> _create() async {
    final goal = await showDialog<Json>(
        context: context, builder: (_) => const _GoalDialog());
    if (goal == null) return;
    widget.goals.add(goal);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      body: SafeArea(
        child: ListenableBuilder(
          listenable: widget.goals,
          builder: (context, _) {
            final goals = widget.goals.goals;
            final active =
                goals.where((goal) => goal['archived'] != true).toList();
            final archived =
                goals.where((goal) => goal['archived'] == true).toList();
            return ListView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
              children: [
                // Page header.
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Plan',
                              style: Theme.of(context)
                                  .textTheme
                                  .headlineMedium),
                        ],
                      ),
                    ),
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                          side: BorderSide(color: scheme.secondary)),
                      onPressed: _create,
                      icon: const Icon(Icons.add, size: 18),
                      label: const Text('New goal'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                const Rule(),
                const SizedBox(height: 12),
                if (goals.isEmpty)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(20, 28, 20, 24),
                      child: Column(
                        children: [
                          CircleAvatar(
                            radius: 28,
                            backgroundColor: scheme.primaryContainer,
                            child: Icon(Icons.track_changes,
                                color: scheme.primary, size: 28),
                          ),
                          const SizedBox(height: 16),
                          Text('No goals yet',
                              style: hifzDisplay(context, 20)),
                          const SizedBox(height: 8),
                          Text(
                              'Set how much to memorize, review or recite each day or week. Your sessions fill the goal in automatically.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                  color: scheme.onSurfaceVariant)),
                          const SizedBox(height: 18),
                          FilledButton.icon(
                            onPressed: _create,
                            icon: const Icon(Icons.add, size: 18),
                            label: const Text('Create your first goal'),
                          ),
                        ],
                      ),
                    ),
                  ),
                for (final goal in active)
                  _GoalTile(
                    goal: goal,
                    description: _describe(goal),
                    progress: widget.goals.progress(
                        goal, widget.sessions.sessions, DateTime.now()),
                    onArchive: () {
                      final updated = Json.of(goal)..['archived'] = true;
                      widget.goals.update(updated);
                    },
                    onDelete: () =>
                        widget.goals.remove(goal['id'] as String),
                  ),
                if (archived.isNotEmpty) ...[
                  const Padding(
                    padding: EdgeInsets.fromLTRB(0, 16, 0, 4),
                    child: Overline('Archived'),
                  ),
                  for (final goal in archived)
                    _GoalTile(
                      goal: goal,
                      description: _describe(goal),
                      progress: widget.goals.progress(
                          goal, widget.sessions.sessions, DateTime.now()),
                      onArchive: () {
                        final updated = Json.of(goal)
                          ..remove('archived');
                        widget.goals.update(updated);
                      },
                      onDelete: () =>
                          widget.goals.remove(goal['id'] as String),
                    ),
                ],
              ],
            );
          },
        ),
      ),
    );
  }
}

class _GoalTile extends StatelessWidget {
  const _GoalTile({
    required this.goal,
    required this.description,
    required this.progress,
    required this.onArchive,
    required this.onDelete,
  });

  final Json goal;
  final String description;
  final Json progress;
  final VoidCallback onArchive;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final percent = ((progress['percent'] as num?) ?? 0) / 100;
    final archived = goal['archived'] == true;
    final action = goal['action'] as String? ?? 'recite';
    final bucket = '${action[0].toUpperCase()}${action.substring(1)}';
    return Card(
      margin: const EdgeInsets.symmetric(vertical: 4),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Overline(bucket)),
                PopupMenuButton<String>(
                  onSelected: (value) {
                    if (value == 'archive') onArchive();
                    if (value == 'delete') onDelete();
                  },
                  itemBuilder: (_) => [
                    PopupMenuItem(
                        value: 'archive',
                        child: Text(
                            archived ? 'Restore goal' : 'Archive goal')),
                    const PopupMenuItem(
                        value: 'delete', child: Text('Delete goal')),
                  ],
                ),
              ],
            ),
            Text(goal['name'] as String? ?? 'Goal',
                style: Theme.of(context).textTheme.titleLarge),
            Text(description,
                style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 8),
            if (progress['upcoming'] == true)
              const Text('Starts soon')
            else ...[
              HifzProgressBar(percent),
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                    '${progress['value']} / ${progress['target']} ${progress['unit']} this period',
                    style: Theme.of(context).textTheme.bodySmall),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Create form: intention/name, quantity + unit, every-N-day/week schedule,
/// start date, strict order, and the shared range options.
class _GoalDialog extends StatefulWidget {
  const _GoalDialog();

  @override
  State<_GoalDialog> createState() => _GoalDialogState();
}

class _GoalDialogState extends State<_GoalDialog> {
  final _draft = _GoalDraft();
  final _quantity = TextEditingController(text: '2');
  final _frequency = TextEditingController(text: '1');
  final _firstPage = TextEditingController(text: '1');
  final _lastPage = TextEditingController(text: '604');

  Json get _goal => {
        'name': _draft.name.trim(),
        'action': _draft.action,
        'pages': int.tryParse(_quantity.text) ?? 0,
        'frequency': int.tryParse(_frequency.text) ?? 0,
        'unit': _draft.unit,
        'interval': _draft.interval,
        'range': _draft.range,
        'firstPage': int.tryParse(_firstPage.text) ?? 1,
        'lastPage': int.tryParse(_lastPage.text) ?? 604,
        'startAt': _draft.startAt.toIso8601String(),
        'strict': _draft.strict,
        'recitation': true,
        'offPlatform': false,
      };

  bool get _valid =>
      _draft.name.trim().isNotEmpty && goalScheduleValid(_goal);

  @override
  Widget build(BuildContext context) {
    final quantity = goalQuantity(_goal);
    return AlertDialog(
      title: const Text('New goal'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              decoration: const InputDecoration(
                  labelText: 'Intention', hintText: 'e.g. Review Juz Amma'),
              maxLength: 80,
              onChanged: (value) =>
                  setState(() => _draft.name = value),
            ),
            Row(
              children: [
                const Text('I intend to '),
                DropdownButton<String>(
                  value: _draft.action,
                  items: const [
                    DropdownMenuItem(
                        value: 'memorize', child: Text('memorize')),
                    DropdownMenuItem(
                        value: 'review', child: Text('review')),
                    DropdownMenuItem(
                        value: 'recite', child: Text('recite')),
                  ],
                  onChanged: (value) =>
                      setState(() => _draft.action = value!),
                ),
              ],
            ),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _quantity,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                        labelText: 'Portion (max $quantity)'),
                    onChanged: (_) => setState(() {}),
                  ),
                ),
                const SizedBox(width: 8),
                DropdownButton<String>(
                  value: _draft.unit,
                  items: [
                    const DropdownMenuItem(
                        value: 'pages', child: Text('pages')),
                    if (_draft.range != 'pages')
                      const DropdownMenuItem(
                          value: 'verses', child: Text('verses')),
                  ],
                  onChanged: (value) =>
                      setState(() => _draft.unit = value!),
                ),
              ],
            ),
            Row(
              children: [
                const Text('from '),
                DropdownButton<String>(
                  value: _draft.range,
                  items: const [
                    DropdownMenuItem(
                        value: 'quran', child: Text('the Quran')),
                    DropdownMenuItem(
                        value: 'baqarah', child: Text('Al-Baqarah')),
                    DropdownMenuItem(
                        value: 'amma', child: Text('Juz Amma')),
                    DropdownMenuItem(
                        value: 'pages', child: Text('selected pages')),
                  ],
                  onChanged: (value) => setState(() {
                    _draft.range = value!;
                    if (value == 'pages') _draft.unit = 'pages';
                  }),
                ),
              ],
            ),
            if (_draft.range == 'pages')
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _firstPage,
                      keyboardType: TextInputType.number,
                      decoration:
                          const InputDecoration(labelText: 'First page'),
                      onChanged: (_) => setState(() {}),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _lastPage,
                      keyboardType: TextInputType.number,
                      decoration:
                          const InputDecoration(labelText: 'Last page'),
                      onChanged: (_) => setState(() {}),
                    ),
                  ),
                ],
              ),
            Row(
              children: [
                const Text('every '),
                SizedBox(
                  width: 56,
                  child: TextField(
                    controller: _frequency,
                    keyboardType: TextInputType.number,
                    onChanged: (_) => setState(() {}),
                  ),
                ),
                const SizedBox(width: 8),
                DropdownButton<String>(
                  value: _draft.interval,
                  items: const [
                    DropdownMenuItem(value: 'day', child: Text('day(s)')),
                    DropdownMenuItem(value: 'week', child: Text('week(s)')),
                  ],
                  onChanged: (value) =>
                      setState(() => _draft.interval = value!),
                ),
              ],
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Strict Quran order'),
              subtitle: const Text(
                  'Count words from the start of this range in order'),
              value: _draft.strict,
              onChanged: (value) => setState(() => _draft.strict = value),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancel')),
        FilledButton(
          onPressed: _valid
              ? () {
                  final goal = _goal;
                  goal['name'] = (goal['name'] as String).isEmpty
                      ? 'My ${_draft.action} goal'
                      : goal['name'];
                  Navigator.of(context).pop(goal);
                }
              : null,
          child: const Text('Create'),
        ),
      ],
    );
  }
}
