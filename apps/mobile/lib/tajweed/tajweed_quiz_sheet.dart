// Standalone tajweed knowledge quiz — mobile counterpart of
// apps/web/app/reader-tajweed.tsx. No audio and no recitation credit; word
// markup comes only from the generated tajweed asset (TajweedData). Questions,
// bags and scoring are shared logic in recitation_core; persistence lives in
// TajweedStore (tajweed.json), not prefs.
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import 'tajweed.dart';
import 'tajweed_store.dart';

Future<void> showTajweedQuizSheet(
  BuildContext context, {
  required int chapterId,
  required TajweedStore store,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: TajweedQuizSheet(chapterId: chapterId, store: store),
    ),
  );
}

class TajweedQuizSheet extends StatefulWidget {
  const TajweedQuizSheet({
    super.key,
    required this.chapterId,
    required this.store,
  });

  final int chapterId;
  final TajweedStore store;

  @override
  State<TajweedQuizSheet> createState() => _TajweedQuizSheetState();
}

class _TajweedQuizSheetState extends State<TajweedQuizSheet> {
  TajweedData? _data;
  late String _family = widget.store.last?['family'] as String? ?? 'all';
  late bool _wholeQuran = widget.store.last?['chapterId'] == null;
  Json? _question;
  String? _picked;
  final Set<String> _selected = {};
  Json? _result;
  int _asked = 0;
  int _correct = 0;
  String _error = '';
  final Map<String, List<String>> _candidates = {};

  Json get _scope => {
        'family': _family,
        'chapterId': _wholeQuran ? null : widget.chapterId,
      };

  @override
  void initState() {
    super.initState();
    TajweedData.load().then((data) {
      if (mounted) setState(() => _data = data);
    });
  }

  List<Json> _ayahWords(int chapterId, int verseId) {
    final count = verseWordCounts[chapterId - 1][verseId - 1];
    return [
      for (var position = 1; position <= count; position++)
        {
          'key': '$chapterId:$verseId:$position',
          'marked': _data?.markupFor('$chapterId:$verseId:$position'),
        },
    ];
  }

  void _next() {
    final data = _data;
    if (data == null) return;
    final scope = _scope;
    final key = tajweedScopeKey(scope);
    final candidates = _candidates.putIfAbsent(
        key, () => tajweedQuestionCandidates(data.words, scope));
    for (var attempt = 0; attempt < 5; attempt++) {
      final id = widget.store.drawQuestion(scope, candidates);
      if (id == null) {
        setState(() => _error = 'No questions for this scope yet.');
        return;
      }
      final parts = id.split(':');
      try {
        final built = buildTajweedQuestion(
            id, _ayahWords(int.parse(parts[1]), int.parse(parts[2])));
        setState(() {
          _question = built;
          _picked = null;
          _selected.clear();
          _result = null;
          _error = '';
        });
        return;
      } catch (_) {
        // Bad data — the id stays consumed; try the next one.
      }
    }
    setState(() => _error = 'Questions could not load for this scope.');
  }

  void _answer(Object? answer) {
    final question = _question;
    if (question == null || _result != null) return;
    final outcome = checkTajweedAnswer(question, answer);
    final rule = question['kind'] == 'identify'
        ? question['answer'] as String
        : question['rule'] as String;
    widget.store.recordScore(rule, outcome['correct'] as bool);
    setState(() {
      _result = outcome;
      _asked += 1;
      if (outcome['correct'] as bool) _correct += 1;
    });
  }

  String _ruleName(String rule) {
    for (final entry in tajweedLegend) {
      if (entry.rule == rule) return entry.name;
    }
    return rule;
  }

  String _ruleNote(String rule) {
    for (final entry in tajweedLegend) {
      if (entry.rule == rule) return entry.note;
    }
    return '';
  }

  Widget _identifyCard(Json question) {
    final spans = parseTajweed(question['marked'] as String);
    final reveal = _result != null;
    final base = DefaultTextStyle.of(context).style.color;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Which rule marks the underlined part of this word?',
            style: Theme.of(context).textTheme.bodyMedium),
        const SizedBox(height: 8),
        Directionality(
          textDirection: TextDirection.rtl,
          child: Text.rich(
            TextSpan(
              children: [
                for (var i = 0; i < spans.length; i++)
                  TextSpan(
                    text: spans[i].text,
                    style: TextStyle(
                      fontSize: 32,
                      height: 2,
                      color:
                          reveal ? tajweedColors[spans[i].rule] ?? base : base,
                      decoration: i == (question['spanIndex'] as num)
                          ? TextDecoration.underline
                          : null,
                      decorationColor: Colors.greenAccent,
                      decorationThickness: 3,
                    ),
                  ),
              ],
            ),
            textAlign: TextAlign.center,
          ),
        ),
        const SizedBox(height: 12),
        for (final rule in (question['choices'] as List).cast<String>())
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: OutlinedButton(
              onPressed: reveal
                  ? null
                  : () {
                      _picked = rule;
                      _answer(rule);
                    },
              style: OutlinedButton.styleFrom(
                side: BorderSide(
                  color: reveal && rule == question['answer']
                      ? Colors.green
                      : reveal && _picked == rule
                          ? Colors.red
                          : Theme.of(context).dividerColor,
                ),
              ),
              child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(_ruleName(rule))),
            ),
          ),
      ],
    );
  }

  Widget _findCard(Json question) {
    final reveal = _result != null;
    final answer = (question['answer'] as List).cast<String>();
    final extra = (_result?['extra'] as List?)?.cast<String>() ?? const [];
    final base = DefaultTextStyle.of(context).style.color;
    final words = (question['words'] as List).cast<Json>();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
            'Tap every word with ${_ruleName(question['rule'] as String)} '
            '(${question['chapterId']}:${question['verseId']}).',
            style: Theme.of(context).textTheme.bodyMedium),
        const SizedBox(height: 8),
        Directionality(
          textDirection: TextDirection.rtl,
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final word in words)
                () {
                  final key = word['key'] as String;
                  final marked = word['marked'] as String?;
                  final spans = marked == null
                      ? [const TajweedSpan(text: '·')]
                      : parseTajweed(marked);
                  final picked = _selected.contains(key);
                  final border = reveal && answer.contains(key)
                      ? Colors.green
                      : reveal && extra.contains(key)
                          ? Colors.red
                          : picked
                              ? Colors.greenAccent
                              : Theme.of(context).dividerColor;
                  return InkWell(
                    onTap: reveal
                        ? null
                        : () => setState(() => picked
                            ? _selected.remove(key)
                            : _selected.add(key)),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 10, vertical: 4),
                      decoration: BoxDecoration(
                        border: Border.all(color: border),
                        borderRadius: BorderRadius.circular(9),
                      ),
                      child: Text.rich(
                        TextSpan(children: [
                          for (final span in spans)
                            TextSpan(
                              text: span.text,
                              style: TextStyle(
                                fontSize: 22,
                                color: reveal
                                    ? tajweedColors[span.rule] ?? base
                                    : base,
                              ),
                            ),
                        ]),
                      ),
                    ),
                  );
                }(),
            ],
          ),
        ),
        const SizedBox(height: 12),
        if (!reveal)
          FilledButton(
              onPressed: () => _answer(_selected.toList()),
              child: const Text('Check')),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    final question = _question;
    final accuracy = tajweedAccuracy(widget.store.scores, _family);
    final rule = question == null
        ? null
        : (question['kind'] == 'identify'
            ? question['answer'] as String
            : question['rule'] as String);
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Know your rules.',
                style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 4),
            Text(
              [
                if (_asked > 0) 'This session: $_correct/$_asked correct',
                if ((accuracy['asked'] as num) > 0)
                  'Rule accuracy: ${accuracy['correct']}/${accuracy['asked']}'
                else
                  'No answers recorded yet',
              ].join(' · '),
              style: Theme.of(context).textTheme.bodySmall,
            ),
            if (_error.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(_error,
                    style: TextStyle(
                        color: Theme.of(context).colorScheme.error)),
              ),
            if (data == null)
              const Padding(
                  padding: EdgeInsets.only(top: 12),
                  child: Text('Loading tajweed data…')),
            if (data != null && data.words.isEmpty)
              const Padding(
                padding: EdgeInsets.only(top: 12),
                child: Text(
                    'Tajweed markup is unavailable right now, so the quiz cannot start.'),
              ),
            if (data != null && data.words.isNotEmpty && question == null) ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _family,
                decoration: const InputDecoration(labelText: 'Rules'),
                items: [
                  const DropdownMenuItem(
                      value: 'all', child: Text('All rules')),
                  for (final family in tajweedFamilies)
                    DropdownMenuItem(
                        value: family.id, child: Text(family.name)),
                ],
                onChanged: (value) => setState(() => _family = value!),
              ),
              const SizedBox(height: 8),
              SegmentedButton<bool>(
                segments: [
                  ButtonSegment(
                      value: false,
                      label: Text('This chapter (${widget.chapterId})')),
                  const ButtonSegment(
                      value: true, label: Text('Whole Quran')),
                ],
                selected: {_wholeQuran},
                onSelectionChanged: (values) =>
                    setState(() => _wholeQuran = values.first),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                icon: const Icon(Icons.menu_book_outlined),
                label: const Text('Start'),
                onPressed: _next,
              ),
            ],
            if (question != null) ...[
              const SizedBox(height: 12),
              if (question['kind'] == 'identify')
                _identifyCard(question)
              else
                _findCard(question),
              if (_result != null) ...[
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    '${(_result!['correct'] as bool) ? 'Correct. ' : 'Not quite. '}${_ruleNote(rule!)}',
                    style: TextStyle(
                      fontSize: 12,
                      color: (_result!['correct'] as bool)
                          ? Colors.green
                          : Theme.of(context).textTheme.bodySmall?.color,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                FilledButton(
                    onPressed: _next, child: const Text('Next question')),
                TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Done')),
              ],
            ],
          ],
        ),
      ),
    );
  }
}
