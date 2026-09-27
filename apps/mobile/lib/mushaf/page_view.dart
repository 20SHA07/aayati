// One Madani Mushaf page, rendered like the web reader's Book layout:
// 15 fixed rows, RTL, per-word QCF glyph text from the page's own font, no
// text wrapping. Justification is approximated with space-between (the web
// uses CSS text-align: justify + word spacing) — word geometry still comes
// entirely from the QCF glyph codes.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'page_model.dart';

enum RecitationWordState { none, tentative, confirmed, waiting, issue }

/// Loads and caches the per-page QCF fonts as Flutter font families.
class MushafFonts {
  static final Map<int, Future<String>> _cache = {};

  /// Resolves to family name `qcf-p<page>` once the font bytes are registered.
  static Future<String> load(int page) {
    return _cache.putIfAbsent(page, () async {
      final family = 'qcf-p$page';
      final loader = FontLoader(family)
        ..addFont(rootBundle.load(
            'packages/quran_data/assets/quran-fonts/v1/p$page.woff2'));
      await loader.load();
      return family;
    });
  }

  static void evict(int page) => _cache.remove(page);
}

Future<MushafPage> loadMushafPage(int page) async {
  final data = await rootBundle
      .loadString('packages/quran_data/assets/quran-pages-v1/$page.json');
  return MushafPage.parse(data, page);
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
    this.fontFamily,
    this.wordState,
    this.onWordTap,
    this.textScale = 1.0,
  });

  final MushafPage page;

  /// Loaded family (`qcf-p<n>`), or null while the font is pending — then the
  /// canonical text is shown as fallback, like the web's qcf-pending state.
  final String? fontFamily;
  final RecitationWordState Function(String wordKey)? wordState;
  final void Function(MushafWord word)? onWordTap;
  final double textScale;

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var line = 1; line <= MushafPage.lineCount; line++)
            Expanded(child: _buildLine(context, line)),
        ],
      ),
    );
  }

  Widget _buildLine(BuildContext context, int lineNumber) {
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
    // Pages 1–2 centre their short lines in the printed Mushaf.
    final centered = page.pageNumber <= 2;
    final row = Row(
      mainAxisAlignment:
          centered ? MainAxisAlignment.center : MainAxisAlignment.spaceBetween,
      children: [for (final word in words) _wordWidget(context, word)],
    );
    // Never wrap or overflow; shrink the whole row if it is wider than the
    // viewport so relative word geometry is preserved.
    return centered || words.length == 1
        ? KeyedSubtree(key: Key('line-$lineNumber'), child: row)
        : FittedBox(
            fit: BoxFit.scaleDown,
            child: KeyedSubtree(key: Key('line-$lineNumber'), child: row));
  }

  Widget _wordWidget(BuildContext context, MushafWord word) {
    final state =
        word.isWord && wordState != null ? wordState!(word.wordKey) : RecitationWordState.none;
    final bool fontReady = fontFamily != null;
    final String rendered = fontReady
        ? word.code
        : (word.isEndMarker ? '۝${word.text}' : word.text);
    final baseColor = Theme.of(context).colorScheme.onSurface;
    final style = TextStyle(
      fontFamily: fontFamily,
      fontFamilyFallback: const ['Noto Naskh Arabic'],
      fontSize: 22 * textScale,
      height: 1.0,
      color: switch (state) {
        RecitationWordState.confirmed => const Color(0xFF166534),
        RecitationWordState.issue => baseColor,
        _ => baseColor,
      },
      backgroundColor: switch (state) {
        RecitationWordState.waiting => const Color(0xFFFCD34D),
        _ => null,
      },
      decoration: state == RecitationWordState.issue
          ? TextDecoration.underline
          : TextDecoration.none,
      decorationColor: const Color(0xFFDC2626),
      decorationThickness: 2,
      shadows: state == RecitationWordState.tentative
          ? const [Shadow(color: Color(0xFF94A3B8), blurRadius: 0)]
          : null,
    );
    final child = Text(
      rendered,
      key: word.isWord ? Key('word-${word.wordKey}') : Key('marker-${word.id}'),
      style: style,
      softWrap: false,
      overflow: TextOverflow.visible,
      textDirection: TextDirection.rtl,
    );
    if (!word.isWord || onWordTap == null) return child;
    return GestureDetector(
      onTap: () => onWordTap!(word),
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
    return Center(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        decoration: BoxDecoration(
          border: Border.all(color: Theme.of(context).dividerColor),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('﴾'),
            const SizedBox(width: 8),
            FutureBuilder<String>(
              future: loadSurahName(chapterId),
              builder: (context, snapshot) => Text(
                'سُورَةُ ${snapshot.data ?? '…'}',
                style: const TextStyle(
                    fontFamilyFallback: ['Noto Naskh Arabic'],
                    fontSize: 20),
              ),
            ),
            const SizedBox(width: 8),
            const Text('﴿'),
          ],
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
