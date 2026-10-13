// Review queue — mobile counterpart of the web ReviewPage
// (apps/web/app/session-pages.tsx). Filters, actions, scheduling and undo all
// run through the shared review.ts port; export uses the shared
// createRecitationExport shape via share_plus.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';
import 'package:share_plus/share_plus.dart';

import '../mushaf/mushaf_script.dart';
import '../mushaf/page_view.dart';
import '../ui/primitives.dart';
import '../recitation/session_controller.dart' show wordPage;
import '../sessions/session_store.dart';
import '../tajweed/tajweed.dart';

/// Result returned to the reader when "Practice here" is tapped.
class ReviewPracticeRequest {
  const ReviewPracticeRequest(this.wordKey);
  final String wordKey;
}

class ReviewScreen extends StatefulWidget {
  const ReviewScreen({super.key, required this.store});

  final SessionStore store;

  @override
  State<ReviewScreen> createState() => _ReviewScreenState();
}

class _ReviewScreenState extends State<ReviewScreen> {
  String _filter = 'today';
  String _sort = 'recent';
  List<Json> _undo = const [];

  List<Json> get _history =>
      getReviewHistory(widget.store.sessions, DateTime.now());

  String _reason(Json item) {
    return item['issueKind'] == 'different'
        ? 'A different word was heard'
        : item['issueKind'] == 'extra'
            ? 'An extra word was heard'
            : item['reason'] == 'tashkeel'
                ? 'A vowel or ending may differ'
                : item['reason'] == 'skipped'
                    ? 'A word may have been missed'
                    : 'The word was not clear';
  }

  /// Applies a review action to every session flagging [key] (web: reopen is
  /// limited to the latest flagging session).
  void _change(String key, String action) {
    final now = DateTime.now();
    final history = _history;
    final latest = history
        .where((item) => item['key'] == key)
        .firstOrNull;
    final undos = <Json>[];
    var changed = false;
    for (final session in widget.store.sessions) {
      if (action == 'reopen' && session['id'] != latest?['sessionId']) {
        continue;
      }
      final update = changeReview(session, key, action, now);
      if (update == null) continue;
      undos.add(update['undo'] as Json);
      widget.store.saveSession(update['session'] as Json);
      changed = true;
    }
    if (!changed) return;
    setState(() => _undo = undos);
    final messages = {
      'reviewed': 'Marked reviewed.',
      'dismiss': 'Dismissed. This does not count as a word you recited.',
      'tomorrow': 'Saved for tomorrow.',
      'week': 'Saved for next week.',
      'today': 'Ready to review today.',
      'reopen': 'Added back to today’s review.',
    };
    _notice(messages[action] ?? 'Updated.');
  }

  void _undoChange() {
    final undos = _undo;
    setState(() => _undo = const []);
    var skipped = false;
    for (final undo in undos) {
      final session = widget.store.getSession(undo['sessionId'] as String);
      final restored =
          session == null ? null : undoReview(session, undo, DateTime.now());
      if (restored == null) {
        skipped = true;
        continue;
      }
      widget.store.saveSession(restored);
    }
    _notice(skipped
        ? 'Choices restored where possible; newer changes were kept.'
        : 'Your previous review choice is restored.');
  }

  void _notice(String text) {
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(text),
      action:
          _undo.isNotEmpty ? SnackBarAction(label: 'Undo', onPressed: _undoChange) : null,
    ));
  }

  /// Shared export shape → temp file → platform share sheet.
  Future<void> _export(String format) async {
    try {
      final file =
          createRecitationExport(widget.store.sessions, format, DateTime.now());
      final directory = await getTemporaryDirectory();
      final path = '${directory.path}/${file['filename']}';
      await File(path).writeAsString(file['content'] as String);
      await SharePlus.instance.share(ShareParams(
          files: [XFile(path, mimeType: file['mime'] as String)]));
    } catch (_) {
      if (mounted) _notice('The export could not be shared. Please try again.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final history = _history;
    final queue = selectReviews(history, _filter, _sort, DateTime.now());
    final due = selectReviews(history, 'today', 'recent', DateTime.now()).length;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Words to review'),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.ios_share),
            tooltip: 'Export',
            onSelected: _export,
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'csv', child: Text('Spreadsheet · CSV')),
              PopupMenuItem(value: 'json', child: Text('Full copy · JSON')),
            ],
          ),
        ],
      ),
      body: ListenableBuilder(
        listenable: widget.store,
        builder: (context, _) {
          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    due == 0
                        ? 'Your review list'
                        : '$due ${due == 1 ? 'word' : 'words'} to review today',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
              ),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                child: Row(
                  children: [
                    for (final entry in const {
                      'today': 'Due today',
                      'open': 'All waiting',
                      'reviewed': 'Reviewed',
                      'dismissed': 'Not a mistake',
                      'all': 'All history',
                    }.entries)
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: FilterChip(
                          label: Text(entry.value),
                          selected: _filter == entry.key,
                          onSelected: (_) =>
                              setState(() => _filter = entry.key),
                        ),
                      ),
                    const SizedBox(width: 6),
                    ChoiceChip(
                      label: Text(_sort == 'recent'
                          ? 'Newest first'
                          : 'Most repeated'),
                      selected: _sort == 'repeated',
                      onSelected: (_) => setState(() =>
                          _sort = _sort == 'recent' ? 'repeated' : 'recent'),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: queue.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: FramedCard(
                            child: Padding(
                              padding: const EdgeInsets.all(20),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Text('لا شيء للمراجعة',
                                      textDirection: TextDirection.rtl,
                                      style: TextStyle(
                                          fontFamily: 'Noto Naskh Arabic',
                                          fontSize: 26)),
                                  const SizedBox(height: 8),
                                  Text(
                                      history.isEmpty
                                          ? 'No words waiting for review.\nMissed or unclear words from your recitations appear here.'
                                          : 'No words in this view.',
                                      textAlign: TextAlign.center),
                                ],
                              ),
                            ),
                          ),
                        ),
                      )
                    : ListView.builder(
                        itemCount: queue.length,
                        itemBuilder: (context, index) =>
                            _ReviewCard(
                              item: queue[index],
                              reason: _reason(queue[index]),
                              onPractice: () => Navigator.of(context).pop(
                                  ReviewPracticeRequest(
                                      queue[index]['key'] as String)),
                              onAction: (action) =>
                                  _change(queue[index]['key'] as String, action),
                            ),
                      ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _ReviewCard extends StatelessWidget {
  const _ReviewCard({
    required this.item,
    required this.reason,
    required this.onPractice,
    required this.onAction,
  });

  final Json item;
  final String reason;
  final VoidCallback onPractice;
  final ValueChanged<String> onAction;

  @override
  Widget build(BuildContext context) {
    final key = item['key'] as String;
    final open = item['state'] == 'open';
    final updated =
        DateTime.tryParse(item['updatedAt'] as String? ?? '')?.toLocal();
    final reviewAfter = item['reviewAfter'] as String?;
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(_location(key),
                          style: Theme.of(context).textTheme.titleSmall),
                      Text(reason,
                          style: Theme.of(context).textTheme.bodySmall),
                      Text(
                        'Flagged in ${item['occurrences']} '
                        '${item['occurrences'] == 1 ? 'session' : 'sessions'}'
                        '${updated == null ? '' : ' · ${updated.year}-${updated.month}-${updated.day}'}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                _ReviewWord(key),
              ],
            ),
            if ((item['heardText'] as String?)?.isNotEmpty == true)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text('Heard: ${item['heardText']}',
                    textDirection: TextDirection.rtl),
              ),
            _TajweedRules(key),
            if (!open)
              Text(
                item['state'] == 'dismissed'
                    ? 'Not a mistake · dismissed by you'
                    : 'Reviewed',
                style: Theme.of(context).textTheme.bodySmall,
              )
            else if (reviewAfter != null)
              Text(
                DateTime.tryParse(reviewAfter)!.isAfter(DateTime.now())
                    ? 'Review on ${reviewAfter.substring(0, 10)}'
                    : 'Review today',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            OverflowBar(
              spacing: 4,
              children: [
                TextButton.icon(
                  icon: const Icon(Icons.mic, size: 18),
                  label: const Text('Practice here'),
                  onPressed: onPractice,
                ),
                if (open)
                  TextButton(
                      onPressed: () => onAction('reviewed'),
                      child: const Text('Mark reviewed'))
                else
                  TextButton(
                      onPressed: () => onAction('reopen'),
                      child: const Text('Review again')),
                if (open)
                  PopupMenuButton<String>(
                    tooltip: 'Review day & other choices',
                    onSelected: onAction,
                    itemBuilder: (_) => const [
                      PopupMenuItem(
                          value: 'today', child: Text('Review today')),
                      PopupMenuItem(
                          value: 'tomorrow', child: Text('Tomorrow')),
                      PopupMenuItem(
                          value: 'week', child: Text('In a week')),
                      PopupMenuItem(
                          value: 'dismiss', child: Text('Not a mistake')),
                    ],
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  static String _location(String key) {
    final word = parseWordKey(key);
    if (word == null) return key;
    return 'Surah ${word.chapterId} · verse ${word.verseId} · word ${word.position}';
  }
}

/// Tajweed rules present on the word, as guidance for the flagged letters —
/// rule names come from the shared legend (tajweedLegendEntries).
class _TajweedRules extends StatelessWidget {
  const _TajweedRules(this.wordKey);

  final String wordKey;

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<TajweedData>(
      future: TajweedData.load(),
      builder: (context, snapshot) {
        final markup = snapshot.data?.markupFor(wordKey);
        if (markup == null) return const SizedBox.shrink();
        final rules = {
          for (final span in parseTajweed(markup))
            if (span.rule != null) span.rule!,
        };
        if (rules.isEmpty) return const SizedBox.shrink();
        String name(String rule) =>
            tajweedLegend
                .where((entry) => entry.rule == rule)
                .firstOrNull
                ?.name ??
            rule;
        return Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Wrap(
            spacing: 6,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text('Tajweed on this word:',
                  style: Theme.of(context).textTheme.bodySmall),
              for (final rule in rules)
                Tooltip(
                  message: tajweedLegend
                          .where((entry) => entry.rule == rule)
                          .firstOrNull
                          ?.note ??
                      rule,
                  child: Chip(
                    label: Text(name(rule),
                        style: const TextStyle(fontSize: 11)),
                    padding: EdgeInsets.zero,
                    visualDensity: VisualDensity.compact,
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

/// Tajweed-coloured Arabic word text, falling back to the canonical word text.
class _ReviewWord extends StatelessWidget {
  const _ReviewWord(this.wordKey);

  final String wordKey;

  Future<String?> _text() async {
    final page = wordPage(wordKey);
    if (page == null) return null;
    try {
      final mushaf = await loadMushafPage(fallbackScript, page);
      return mushaf.recitableWords
          .where((word) => word.wordKey == wordKey)
          .firstOrNull
          ?.text;
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<String?>(
      future: _text(),
      builder: (context, snapshot) {
        final text = snapshot.data;
        if (text == null) {
          return const Text('…', textDirection: TextDirection.rtl);
        }
        return FutureBuilder<TajweedData>(
          future: TajweedData.load(),
          builder: (context, tajweed) {
            final spans =
                tajweed.data?.spansFor(wordKey, text) ?? [TajweedSpan(text: text)];
            final base = Theme.of(context).colorScheme.onSurface;
            return RichText(
              textDirection: TextDirection.rtl,
              text: TextSpan(
                style: TextStyle(
                    fontFamily: 'Noto Naskh Arabic',
                    fontSize: 24,
                    color: base),
                children: [
                  for (final span in spans)
                    TextSpan(
                        text: span.text,
                        style: TextStyle(
                            color: tajweedColors[span.rule] ?? base)),
                ],
              ),
            );
          },
        );
      },
    );
  }
}
