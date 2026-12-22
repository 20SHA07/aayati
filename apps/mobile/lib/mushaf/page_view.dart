// One Madani Mushaf page, rendered like the web reader's Book layout:
// 15 fixed rows, RTL, per-word QCF glyph text from the page's own font, no
// text wrapping. Justification is approximated with space-between (the web
// uses CSS text-align: justify + word spacing) — word geometry still comes
// entirely from the QCF glyph codes.
import 'dart:convert';

import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import 'mushaf_script.dart';
import 'page_model.dart';

enum RecitationWordState { none, tentative, confirmed, waiting, issue, tashkeel }

/// Loads and caches the per-page (glyph) or shared (text) script fonts.
class MushafFonts {
  static final Map<String, Future<String>> _cache = {};

  /// Resolves to the registered family name for this script/page.
  static Future<String> load(MushafScript script, int page) {
    final key = script.isGlyph ? '${script.id}:$page' : script.id;
    return _cache.putIfAbsent(key, () async {
      final asset = script.fontAsset(page);
      if (asset == null) {
        // Text script without a bundled font (e.g. IndoPak) — the renderer
        // falls back to the system Naskh/Nastaliq stack.
        return '';
      }
      final family = script.familyFor(page);
      var bytes = rootBundle.load(asset);
      if (script.stripColour) bytes = bytes.then(withoutColour);
      final loader = FontLoader(family)..addFont(bytes);
      await loader.load();
      return family;
    });
  }

  /// A copy of a TrueType font whose colour table is renamed out of the way,
  /// leaving the plain outlines. The new tag keeps the directory sorted.
  static ByteData withoutColour(ByteData font) {
    if (font.lengthInBytes < 12 || font.getUint32(0) != 0x00010000) return font;
    final copy = Uint8List.fromList(
        font.buffer.asUint8List(font.offsetInBytes, font.lengthInBytes));
    final data = ByteData.sublistView(copy);
    for (var i = 0; i < data.getUint16(4); i++) {
      final record = 12 + 16 * i;
      if (data.getUint32(record) == 0x434F4C52) {
        data.setUint32(record, 0x434F4C58); // 'COLR' -> 'COLX'
      }
    }
    return data;
  }

  static void evict(MushafScript script, int page) =>
      _cache.remove('${script.id}:$page');
}

Future<MushafPage> loadMushafPage(MushafScript script, int page) async {
  final data = await rootBundle.loadString(script.pageAsset(page));
  final parsed =
      MushafPage.parse(data, page, linesPerPage: script.linesPerPage);
  // A few tajweed-font pages borrow words from a neighbouring page's font.
  final borrowed = {
    for (final words in parsed.wordsByLine.values)
      for (final word in words) ?word.fontPage,
  };
  for (final other in borrowed) {
    await MushafFonts.load(script, other).catchError((_) => '');
  }
  return parsed;
}

final Map<int, Future<String>> _surahNameCache = {};

/// Arabic chapter name from the bundled chapter files (used by surah-header
/// lines, matching the web reader's `chapters[id - 1].name`).
Future<String> loadSurahName(int chapterId) {
  return _surahNameCache.putIfAbsent(chapterId, () async {
    final data = await rootBundle
        .loadString('packages/quran_data/assets/quran/$chapterId.json');
    return (jsonDecode(data) as Map<String, dynamic>)['name'] as String;
  });
}

class MushafPageView extends StatelessWidget {
  const MushafPageView({
    super.key,
    required this.page,
    this.script = fallbackScript,
    this.fontFamily,
    this.wordState,
    this.onWordTap,
    this.onWordLongPress,
    this.listeningKey,
    this.isWordHidden,
    this.hideMarkers = false,
    this.textScale = 1.0,
  });

  final MushafPage page;
  final MushafScript script;

  /// Loaded family (`qcf-p<n>`), or null while the font is pending — then the
  /// canonical text is shown as fallback, like the web's qcf-pending state.
  final String? fontFamily;
  final RecitationWordState Function(String wordKey)? wordState;
  final void Function(MushafWord word)? onWordTap;
  final void Function(MushafWord word)? onWordLongPress;

  /// Word being spoken in listening mode (distinct blue tint, like the web).
  final String? listeningKey;

  /// Hidden-verses (memorization) mode: predicate returning true while a word
  /// is still unrevealed — it renders as a neutral placeholder bar. Tapping a
  /// hidden word still fires [onWordTap] (the reader turns that into a hint).
  final bool Function(String wordKey)? isWordHidden;

  /// Also mask ayah-end markers while hidden-verses mode is active.
  final bool hideMarkers;
  final double textScale;

  @override
  Widget build(BuildContext context) {
    // The first two pages have only a few lines: sit them in the middle.
    final used = [...page.wordsByLine.keys, ...page.specialByLine.keys]
        .fold(0, (last, line) => line > last ? line : last);
    final lines = Directionality(
      textDirection: TextDirection.rtl,
      child: LayoutBuilder(builder: (context, area) {
        // A page font is drawn to fill the line, so its size follows the
        // width (but never outgrows the line's height).
        final double fontSize = !script.isGlyph
            ? 22
            : page.pageNumber <= 2
                ? area.maxWidth / 12
                : math.min(area.maxWidth / 15.6,
                    area.maxHeight / page.linesPerPage / 1.3);
        return page.pageNumber <= 2 && used > 0 && used < page.linesPerPage && script.isGlyph
          ? LayoutBuilder(
              builder: (context, box) => Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (var line = 1; line <= used; line++)
                    SizedBox(
                        height: box.maxHeight / page.linesPerPage,
                        child: _buildLine(context, line, fontSize)),
                ],
              ),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (var line = 1; line <= page.linesPerPage; line++)
                  Expanded(child: _buildLine(context, line, fontSize)),
              ],
            );
      }),
    );
    // Flutter cannot pick the font's dark palette, so its black ink stays on
    // light paper in dark mode.
    if (script.hasColorFont &&
        Theme.of(context).brightness == Brightness.dark) {
      return Theme(
        data: HifzTheme.light(),
        child: ColoredBox(color: HifzColors.light.pageBg, child: lines),
      );
    }
    return lines;
  }

  Widget _buildLine(BuildContext context, int lineNumber, double fontSize) {
    final special = page.specialByLine[lineNumber];
    if (special?.kind == 'surah-header') {
      return _SurahHeader(
          key: Key('line-$lineNumber'), chapterId: special!.chapterId);
    }
    if (special?.kind == 'basmala') {
      return Center(
          key: Key('line-$lineNumber'), child: const _BasmalaCalligraphy());
    }
    final words = page.wordsByLine[lineNumber] ?? const <MushafWord>[];
    if (words.isEmpty) {
      return SizedBox.shrink(key: Key('line-$lineNumber'));
    }
    // Pages 1–2 of the 1405H print centre their short lines; imported scripts
    // carry explicit centeredLines from the layout's is_centered flags.
    final centered = page.centeredLines?.contains(lineNumber) ??
        ((script.id != 'indopak' && script.isGlyph) &&
            page.pageNumber <= 2);
    final row = Row(
      mainAxisAlignment:
          centered ? MainAxisAlignment.center : MainAxisAlignment.spaceBetween,
      children: [
        for (final word in words) _wordWidget(context, word, fontSize)
      ],
    );
    // Never wrap or overflow; shrink the whole row if it is wider than the
    // viewport so relative word geometry is preserved.
    if (centered || words.length == 1) {
      return _ruled(
          context,
          words,
          KeyedSubtree(
              key: Key('line-$lineNumber'),
              child: Center(
                  child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: row.children)))));
    }
    return _ruled(
        context,
        words,
        FittedBox(
            fit: BoxFit.contain,
            child: KeyedSubtree(
                key: Key('line-$lineNumber'),
                child: Row(
                    mainAxisSize: MainAxisSize.min, children: row.children))));
  }

  bool _isHidden(MushafWord word) =>
      (word.isWord || (word.isEndMarker && hideMarkers)) &&
      (isWordHidden?.call(word.wordKey) ?? false);

  /// A faint rule under any line that still holds hidden words.
  Widget _ruled(BuildContext context, List<MushafWord> words, Widget line) =>
      words.any(_isHidden)
          ? DecoratedBox(
              position: DecorationPosition.foreground,
              decoration: BoxDecoration(
                  border: Border(
                      bottom: BorderSide(
                          color: Theme.of(context).colorScheme.outline))),
              child: line)
          : line;

  Widget _wordWidget(
      BuildContext context, MushafWord word, double fontSize) {
    final hidden = _isHidden(word);
    final state =
        word.isWord && wordState != null ? wordState!(word.wordKey) : RecitationWordState.none;
    final listening = word.isWord && word.wordKey == listeningKey;
    final bool fontReady = fontFamily != null;
    final String rendered = fontReady && word.code != null
        ? word.code!
        : (word.isEndMarker ? '۝${word.text}' : word.text);
    final baseColor = Theme.of(context).colorScheme.onSurface;
    final style = TextStyle(
      // Text scripts without a page font (IndoPak, fontFile == null) render
      // through the bundled Naskh with a Nastaliq fallback.
      fontFamily: fontFamily != null && word.fontPage != null
          ? script.familyFor(word.fontPage!)
          : fontFamily ?? (script.isGlyph ? null : 'Noto Naskh Arabic'),
      fontFamilyFallback:
          const ['Noto Nastaliq Urdu', 'Noto Naskh Arabic'],
      fontSize: fontSize * textScale,
      height: 1.0,
      // A mistake is red text only; nothing is underlined while reciting.
      // Recited words stay in normal ink, as on the web.
      color: listening
          ? const Color(0xFF9FD8FF)
          : switch (state) {
              RecitationWordState.issue ||
              RecitationWordState.waiting =>
                const Color(0xFFDC2626),
              _ => baseColor,
            },
      backgroundColor: hidden
          ? null
          : listening
          ? const Color(0x552E5A76)
          : !script.hasColorFont
              ? null
              : switch (state) {
                  RecitationWordState.issue ||
                  RecitationWordState.waiting =>
                    const Color(0x40DC2626),
                  _ => null,
                },
      shadows: state == RecitationWordState.tentative
          ? const [Shadow(color: Color(0xFF94A3B8), blurRadius: 0)]
          : null,
    );
    Widget child = Text(
      rendered,
      key: word.isWord ? Key('word-${word.wordKey}') : Key('marker-${word.id}'),
      style: style,
      softWrap: false,
      overflow: TextOverflow.visible,
      textDirection: TextDirection.rtl,
    );
    // A hidden word keeps its exact place and fades in when it is revealed.
    // (Colour fonts ignore the text colour, so the whole glyph is faded.)
    final id = word.isWord ? word.wordKey : 'marker-${word.id}';
    child = AnimatedOpacity(
        key: Key('fade-$id'),
        duration: const Duration(milliseconds: 180),
        opacity: hidden ? 0 : 1,
        child: hidden
            ? KeyedSubtree(
                key: Key(word.isWord
                    ? 'hidden-${word.wordKey}'
                    : 'hidden-marker-${word.id}'),
                child: child)
            : child);
    if (!word.isWord || (onWordTap == null && onWordLongPress == null)) {
      return child;
    }
    return GestureDetector(
      onTap: onWordTap == null ? null : () => onWordTap!(word),
      onLongPress:
          onWordLongPress == null ? null : () => onWordLongPress!(word),
      behavior: HitTestBehavior.opaque,
      child: child,
    );
  }
}

class _SurahHeader extends StatelessWidget {
  const _SurahHeader({super.key, required this.chapterId});
  final int chapterId;

  @override
  Widget build(BuildContext context) {
    final line = Theme.of(context).dividerColor;
    // The surah title as the Mushaf's calligraphy, framed across the page.
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 4),
        width: double.infinity,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          border: Border.all(color: line),
          borderRadius: BorderRadius.circular(8),
        ),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: FutureBuilder<String>(
            future: loadSurahName(chapterId),
            builder: (context, name) => Text(
              'surah${'$chapterId'.padLeft(3, '0')}',
              semanticsLabel: name.data,
              textDirection: TextDirection.ltr,
              style: const TextStyle(
                  fontFamily: 'SurahNames', fontSize: 28, height: 1.2),
            ),
          ),
        ),
      ),
    );
  }
}

/// Decorative basmala line — the web renders a calligraphy span; here we use
/// the standard Unicode basmala text as an approximation (no invented text:
/// this is exactly بسم الله الرحمن الرحيم).
class _BasmalaCalligraphy extends StatelessWidget {
  const _BasmalaCalligraphy();

  @override
  Widget build(BuildContext context) {
    return const Text(
      'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
      textDirection: TextDirection.rtl,
      style: TextStyle(
          fontFamilyFallback: ['Noto Naskh Arabic'], fontSize: 20),
    );
  }
}
