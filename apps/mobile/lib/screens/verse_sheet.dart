// The sheet that opens for one verse — the mobile counterpart of the web
// reader's verse-sheet.tsx: the verse, what you can do with it, and what it
// means word by word, in translation and in tafsir.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';
import 'package:share_plus/share_plus.dart';

import '../prefs.dart';
import '../resources/quran_resources.dart';

const _assets = 'packages/quran_data/assets';

final Map<String, Future<dynamic>> _json = {};
Future<dynamic> _asset(String path) => _json.putIfAbsent(
    path, () async => jsonDecode(await rootBundle.loadString('$_assets/$path')));

/// The verse's words, numbered as they are everywhere else in the app.
Future<List<String>> _verseWords(int chapterId, int verseId) async {
  final words = ((await _asset('quran-reference-v1.json')) as Map)['words'] as List;
  final found = <String>[];
  for (var position = 1;; position++) {
    try {
      found.add(words[referenceOrdinal('$chapterId:$verseId:$position')] as String);
    } on ArgumentError {
      return found;
    }
  }
}

class VerseSheet extends StatefulWidget {
  const VerseSheet({
    super.key,
    required this.prefs,
    required this.chapterId,
    required this.verseId,
    required this.onRecite,
    required this.onSelectVerse,
    this.position,
    this.onPlay,
  });

  final AppPrefs prefs;
  final int chapterId;
  final int verseId;
  final int? position;
  final void Function(int verseId) onRecite;
  final void Function(int chapterId, int verseId) onSelectVerse;

  /// Null when the reciter cannot play single words.
  final void Function(int verseId, int position)? onPlay;

  @override
  State<VerseSheet> createState() => _VerseSheetState();
}

enum _Tab {
  words('Word by word'),
  translation('Translation'),
  tafsir('Tafsir'),
  similar('Similar verses'),
  theme('Theme');

  const _Tab(this.label);
  final String label;
}

class _VerseSheetState extends State<VerseSheet> {
  late int _verse = widget.verseId;
  late int _open = widget.position ?? 0;
  _Tab _tab = _Tab.words;
  bool _noteOpen = false;

  int get _chapter => widget.chapterId;
  String get _key => '$_chapter:$_verse';
  AppPrefs get _prefs => widget.prefs;

  Future<Map> _chapterText() async =>
      (await _asset('quran-en/$_chapter.json')) as Map;

  void _close() => Navigator.of(context).pop();

  void _move(int verse) => setState(() {
        _verse = verse;
        _open = 0;
      });

  void _save(VoidCallback change) {
    setState(change);
    _prefs.save();
  }

  void _say(String message) => ScaffoldMessenger.maybeOf(context)
      ?.showSnackBar(SnackBar(content: Text(message)));

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return FutureBuilder<Map>(
      future: _chapterText(),
      builder: (context, snapshot) {
        final chapter = snapshot.data?['id'] == _chapter ? snapshot.data : null;
        final verses = chapter?['verses'] as List? ?? const [];
        final verse = _verse <= verses.length ? verses[_verse - 1] as Map : null;
        final name = chapter?['transliteration'] ?? 'Surah $_chapter';
        String shareText() =>
            '${verse?['text'] ?? ''}\n\n${verse?['translation'] ?? ''}\n\n— Quran $_key';
        return Padding(
          padding: EdgeInsets.fromLTRB(
              14, 0, 14, 8 + MediaQuery.viewInsetsOf(context).bottom),
          child: Column(
            children: [
              Row(children: [
                const SizedBox(width: 48),
                Expanded(
                  child: Text('$name · Ayah $_verse',
                      textAlign: TextAlign.center,
                      style: theme.textTheme.titleMedium),
                ),
                IconButton(
                    tooltip: 'Close', onPressed: _close, icon: const Icon(Icons.close)),
              ]),
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 120),
                child: SingleChildScrollView(
                  child: Text(verse?['text'] as String? ?? '…',
                      textDirection: TextDirection.rtl,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 24, height: 2)),
                ),
              ),
              const Divider(height: 8),
              Row(children: [
                if (widget.onPlay != null)
                  _action(Icons.play_arrow, 'Play', () {
                    widget.onPlay!(_verse, _open == 0 ? 1 : _open);
                  }),
                _action(Icons.edit_note,
                    _prefs.verseNotes.containsKey(_key) ? 'Note •' : 'Note',
                    () => setState(() => _noteOpen = !_noteOpen)),
                _action(
                    _prefs.bookmarks.contains(_key)
                        ? Icons.bookmark
                        : Icons.bookmark_border,
                    'Bookmark', () {
                  _save(() {
                    if (!_prefs.bookmarks.remove(_key)) _prefs.bookmarks.add(_key);
                  });
                }),
                _action(Icons.copy, 'Copy', () async {
                  await Clipboard.setData(ClipboardData(text: shareText()));
                  _say('Verse copied');
                }),
                _action(Icons.ios_share, 'Share', () {
                  final box = context.findRenderObject() as RenderBox?;
                  SharePlus.instance.share(ShareParams(
                      text: shareText(),
                      // iPad needs an anchor for the share popover.
                      sharePositionOrigin: box == null
                          ? null
                          : box.localToGlobal(Offset.zero) & box.size));
                }),
                _action(Icons.mic_none, 'Recite', () {
                  _close();
                  widget.onRecite(_verse);
                }),
              ]),
              if (_noteOpen)
                TextFormField(
                  key: ValueKey('note-$_key'),
                  initialValue: _prefs.verseNotes[_key],
                  minLines: 1,
                  maxLines: 3,
                  decoration: const InputDecoration(
                      hintText: 'Your note on this verse, saved on this device'),
                  onChanged: (text) => _save(() {
                    if (text.trim().isEmpty) {
                      _prefs.verseNotes.remove(_key);
                    } else {
                      _prefs.verseNotes[_key] = text;
                    }
                  }),
                ),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(children: [
                  for (final tab in _Tab.values)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(tab.label),
                        selected: _tab == tab,
                        showCheckmark: false,
                        onSelected: (_) => setState(() => _tab = tab),
                      ),
                    ),
                ]),
              ),
              Expanded(
                child: ListView(
                  key: ValueKey('$_key-${_tab.name}'),
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  children: [
                    switch (_tab) {
                      _Tab.words => _words(),
                      _Tab.translation =>
                        _translation(verse?['translation'] as String?),
                      _Tab.tafsir => _tafsir(),
                      _Tab.similar => _similar(),
                      _Tab.theme => _themeText(),
                    }
                  ],
                ),
              ),
              Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                TextButton.icon(
                    onPressed: _verse > 1 ? () => _move(_verse - 1) : null,
                    icon: const Icon(Icons.chevron_left),
                    label: const Text('Previous')),
                TextButton.icon(
                    onPressed: _verse < verses.length ? () => _move(_verse + 1) : null,
                    iconAlignment: IconAlignment.end,
                    icon: const Icon(Icons.chevron_right),
                    label: const Text('Next')),
              ]),
            ],
          ),
        );
      },
    );
  }

  Widget _action(IconData icon, String label, VoidCallback onTap) => Expanded(
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(children: [
              Icon(icon, color: Theme.of(context).colorScheme.primary),
              Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.fade,
                  softWrap: false,
                  style: const TextStyle(fontSize: 11)),
            ]),
          ),
        ),
      );

  Widget _picker(String label, String value, Map<String, String> options,
          void Function(String id) onChanged) =>
      options.isEmpty
          ? const SizedBox.shrink()
          : DropdownButtonFormField<String>(
              key: ValueKey('$label-$value'),
              initialValue: options.containsKey(value) ? value : options.keys.first,
              isExpanded: true,
              decoration: InputDecoration(labelText: label),
              items: [
                for (final entry in options.entries)
                  DropdownMenuItem(
                      value: entry.key,
                      child: Text(entry.value, overflow: TextOverflow.ellipsis)),
              ],
              onChanged: (id) {
                if (id != null) _save(() => onChanged(id));
              },
            );

  Widget _note(String text) =>
      Padding(padding: const EdgeInsets.only(top: 8), child: Text(text));

  Widget _words() {
    final source = _prefs.wordTranslationId.isEmpty
        ? 'en-wbw-qul'
        : _prefs.wordTranslationId;
    Future<List<dynamic>> load() => Future.wait([
          _verseWords(_chapter, _verse),
          _asset('word-translations/catalog.json'),
          _asset('word-translations/$source/$_chapter.json'),
          _asset('word-morphology/$_chapter.json'),
        ]);
    return FutureBuilder<List<dynamic>>(
      future: load(),
      builder: (context, snapshot) {
        if (snapshot.hasError) return _note('Word meanings are unavailable.');
        if (!snapshot.hasData) return _note('Loading…');
        final [words as List<String>, catalog as Map, gloss as Map, forms as Map] =
            snapshot.data!;
        final meanings = (gloss['verses'] as Map)['$_verse'] as List? ?? const [];
        return Column(children: [
          _picker('Meanings in', source, {
            for (final entry in catalog['wordTranslations'] as List)
              (entry as Map)['id'] as String: '${entry['languageName']}',
          }, (id) => _prefs.wordTranslationId = id),
          for (var i = 0; i < words.length; i++) ...[
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(i < meanings.length ? '${meanings[i]}' : '—'),
              trailing: Text(words[i],
                  textDirection: TextDirection.rtl,
                  style: const TextStyle(fontSize: 24)),
              onTap: () => setState(() => _open = _open == i + 1 ? 0 : i + 1),
              subtitle: _open == i + 1 ? _root(forms, i + 1) : null,
            ),
            const Divider(height: 1),
          ],
        ]);
      },
    );
  }

  Widget? _root(Map forms, int position) {
    final ids = (forms['words'] as Map)['$_verse:$position'] as List?;
    if (ids == null) return null;
    final root = (forms['roots'] as Map)['${ids[0]}'] as List?;
    final lemma = (forms['lemmas'] as Map)['${ids[1]}'] as List?;
    if (root == null && lemma == null) return null;
    return Text([
      if (root != null) 'Root ${root[0]} · ${root[1]}× in the Quran',
      if (lemma != null) 'Dictionary form ${lemma[0]} · ${lemma[1]}×',
    ].join('\n'));
  }

  Widget _translation(String? bundled) {
    final id = _prefs.translationId;
    return FutureBuilder<List<dynamic>>(
      future: Future.wait([
        QuranResources.instance.translationCatalog(),
        id == 'quran-en'
            ? Future.value(null)
            : QuranResources.instance.translation(id),
      ]),
      builder: (context, snapshot) {
        if (!snapshot.hasData) return _note(bundled ?? 'Loading…');
        final catalog = snapshot.data![0] as List<TranslationEntry>;
        final chapters = snapshot.data![1] as List<List<String>>?;
        final text = id == 'quran-en'
            ? bundled
            : chapters != null && _verse <= chapters[_chapter - 1].length
                ? chapters[_chapter - 1][_verse - 1]
                : null;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _picker('Translation', id, {
            'quran-en': 'English · Saheeh International',
            for (final entry in catalog)
              entry.id: '${entry.languageName} · ${entry.name}',
          }, (next) => _prefs.translationId = next),
          _note(text ?? 'This translation could not be loaded.'),
        ]);
      },
    );
  }

  Widget _tafsir() => FutureBuilder<List<TafsirEntry>>(
        future: QuranResources.instance.tafsirCatalog(),
        builder: (context, snapshot) {
          if (!snapshot.hasData) return _note('Loading tafsir…');
          final catalog = snapshot.data!;
          if (catalog.isEmpty) return _note('Tafsir could not be loaded.');
          final id = catalog.any((t) => t.id == _prefs.tafsirId)
              ? _prefs.tafsirId
              : catalog.first.id;
          return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _picker('Commentary', id, {
              for (final entry in catalog)
                entry.id: '${entry.languageName} · ${entry.name}',
            }, (next) => _prefs.tafsirId = next),
            FutureBuilder<List<String>?>(
              key: ValueKey('$id-$_chapter'),
              future: QuranResources.instance.tafsirChapter(id, _chapter),
              builder: (context, chapter) {
                if (chapter.connectionState != ConnectionState.done) {
                  return _note('Loading tafsir…');
                }
                final ayahs = chapter.data;
                if (ayahs == null || _verse > ayahs.length) {
                  return _note('No tafsir is available for this verse.');
                }
                final arabic = id.startsWith('ar-') || id.startsWith('ur-');
                return Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: SelectableText(stripHtml(ayahs[_verse - 1]),
                      textDirection:
                          arabic ? TextDirection.rtl : TextDirection.ltr,
                      style: const TextStyle(fontSize: 17, height: 1.7)),
                );
              },
            ),
          ]);
        },
      );

  Widget _similar() => FutureBuilder<dynamic>(
        future: _asset('similar-ayah-v1.json'),
        builder: (context, snapshot) {
          if (!snapshot.hasData) return _note('Loading…');
          final matches = ((snapshot.data as Map)['byVerse'] as Map)[_key] as List?;
          if (matches == null || matches.isEmpty) {
            return _note('No similar verses are recorded for this verse.');
          }
          return Column(children: [
            for (final match in matches)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text('Verse ${(match as Map)['key']}'),
                subtitle: Text('${match['words']} words in common'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  final parts = '${match['key']}'.split(':').map(int.parse).toList();
                  _close();
                  widget.onSelectVerse(parts[0], parts[1]);
                },
              ),
          ]);
        },
      );

  Widget _themeText() => FutureBuilder<dynamic>(
        future: _asset('ayah-themes-v1.json'),
        builder: (context, snapshot) {
          if (!snapshot.hasData) return _note('Loading…');
          for (final row in (snapshot.data as Map)['$_chapter'] as List? ?? const []) {
            final [from as int, to as int, theme as String] = row as List;
            if (_verse >= from && _verse <= to) {
              return _note(
                  '${from == to ? 'Verse $from' : 'Verses $from–$to'}\n$theme');
            }
          }
          return _note('No theme is recorded for this verse.');
        },
      );
}
