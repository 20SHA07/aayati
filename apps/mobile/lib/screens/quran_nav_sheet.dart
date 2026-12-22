// The reader's "where to?" sheet: recently read, then every surah or juz,
// with one box to search by name, number or verse reference.
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../mushaf/chapter_names.dart';
import '../quran_meta.dart';
import '../recitation/session_controller.dart' show wordPage;
import '../theme.dart';

/// What the person picked: a verse (`c:v`), or a request to leave the reader.
typedef QuranNavChoice = ({String? ref, bool home});

Future<QuranNavChoice?> showQuranNavSheet(
  BuildContext context, {
  required List<String> recent,
  List<String> bookmarks = const [],
  bool search = false,
}) =>
    showModalBottomSheet<QuranNavChoice>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => FractionallySizedBox(
        heightFactor: 0.92,
        child: _QuranNav(
            recent: recent, bookmarks: bookmarks, search: search),
      ),
    );

/// First verse of each of the 30 juz.
final List<String> _juzStarts = () {
  final starts = <String>[];
  for (var c = 0; c < verseWordCounts.length; c++) {
    for (var v = 1; v <= verseWordCounts[c].length; v++) {
      if (verseMeta('${c + 1}:$v').juz > starts.length) {
        starts.add('${c + 1}:$v');
      }
    }
  }
  return starts;
}();

String _plain(String text) =>
    text.toLowerCase().replaceAll(RegExp(r"[^a-z0-9:]"), '');

class _QuranNav extends StatefulWidget {
  const _QuranNav(
      {required this.recent, required this.bookmarks, required this.search});

  final List<String> recent;
  final List<String> bookmarks;
  final bool search;

  @override
  State<_QuranNav> createState() => _QuranNavState();
}

class _QuranNavState extends State<_QuranNav> {
  String _query = '';
  bool _juz = false;
  late final Future<List<String>> _names = Future.wait(
      [for (var c = 1; c <= verseWordCounts.length; c++) chapterName(c)]);

  void _go(String ref) =>
      Navigator.of(context).pop((ref: ref, home: false));

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final muted = TextStyle(fontSize: 12, color: scheme.onSurfaceVariant);
    return FutureBuilder<List<String>>(
      future: _names,
      builder: (context, snapshot) {
        final names = snapshot.data;
        if (names == null) {
          return const Center(child: CircularProgressIndicator());
        }
        final query = _plain(_query);
        final verse = RegExp(r'^(\d+):(\d+)$').firstMatch(query);
        final chapters = [
          for (var c = 1; c <= names.length; c++)
            if (query.isEmpty ||
                '$c' == query ||
                _plain(names[c - 1]).contains(query) ||
                verse?.group(1) == '$c')
              c,
        ];
        return ListView(
          padding: EdgeInsets.fromLTRB(16, 0, 16,
              24 + MediaQuery.viewInsetsOf(context).bottom),
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    autofocus: widget.search,
                    decoration: const InputDecoration(
                      isDense: true,
                      prefixIcon: Icon(Icons.search, size: 20),
                      hintText: 'Surah name, number or 2:255',
                    ),
                    onChanged: (value) => setState(() => _query = value),
                  ),
                ),
                IconButton(
                  tooltip: 'Home',
                  icon: const Icon(Icons.home_outlined),
                  onPressed: () => Navigator.of(context)
                      .pop((ref: null, home: true)),
                ),
              ],
            ),
            if (query.isEmpty && widget.recent.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text('Recently read', style: hifzDisplay(context, 16)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final ref in widget.recent)
                    OutlinedButton(
                      onPressed: () => _go(ref),
                      child: Text(
                          '${names[int.parse(ref.split(':').first) - 1]} $ref'),
                    ),
                ],
              ),
            ],
            if (query.isEmpty && widget.bookmarks.isNotEmpty) ...[
              const SizedBox(height: 16),
              Text('Bookmarks', style: hifzDisplay(context, 16)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  for (final ref in widget.bookmarks)
                    OutlinedButton(
                      onPressed: () => _go(ref),
                      child: Text(
                          '${names[int.parse(ref.split(':').first) - 1]} $ref'),
                    ),
                ],
              ),
            ],
            const SizedBox(height: 16),
            if (query.isEmpty)
              SegmentedButton<bool>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: false, label: Text('Surahs')),
                  ButtonSegment(value: true, label: Text('Juz')),
                ],
                selected: {_juz},
                onSelectionChanged: (value) =>
                    setState(() => _juz = value.first),
              ),
            const SizedBox(height: 8),
            if (verse != null &&
                chapters.length == 1 &&
                int.parse(verse.group(2)!) >= 1 &&
                int.parse(verse.group(2)!) <=
                    chapterVerseCount(chapters.first))
              ListTile(
                title: Text('Go to verse $query'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _go(query),
              ),
            if (_juz && query.isEmpty)
              for (var j = 0; j < _juzStarts.length; j++)
                ListTile(
                  title: Text('Juz ${j + 1}'),
                  subtitle: Text(
                      '${names[int.parse(_juzStarts[j].split(':').first) - 1]} ${_juzStarts[j]} · page ${wordPage('${_juzStarts[j]}:1')}',
                      style: muted),
                  onTap: () => _go(_juzStarts[j]),
                )
            else
              for (final c in chapters)
                ListTile(
                  leading: SizedBox(
                      width: 28,
                      child: Text('$c', textAlign: TextAlign.center)),
                  title: Text(names[c - 1]),
                  subtitle: Text(
                      '${chapterVerseCount(c)} verses · page ${wordPage('$c:1:1')}',
                      style: muted),
                  trailing: Text('surah${'$c'.padLeft(3, '0')}',
                      textDirection: TextDirection.ltr,
                      style: TextStyle(
                          fontFamily: 'SurahNames',
                          fontSize: 28,
                          color: scheme.onSurface)),
                  onTap: () => _go('$c:1'),
                ),
          ],
        );
      },
    );
  }
}
