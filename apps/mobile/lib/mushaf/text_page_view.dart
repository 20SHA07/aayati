// "Quran Text" reading mode — the mobile counterpart of the web reader's flow
// layout: canonical Unicode words (word.text) in Noto Naskh Arabic, one RTL
// paragraph per mushaf line, with optional tajweed colouring. Recitation
// states are background tints so the tajweed letter colours stay readable,
// matching the web's colour choices.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../tajweed/tajweed.dart';
import 'page_model.dart';
import 'page_view.dart' show RecitationWordState;

Future<String> _loadChapterName(int chapterId) async {
  final data = await rootBundle
      .loadString('packages/quran_data/assets/quran/$chapterId.json');
  return (jsonDecode(data) as Map<String, dynamic>)['name'] as String;
}

/// Recitation-state background tints for text mode (tajweed-safe). Only a
/// mistake is marked, in red; nothing is underlined while reciting.
Color? textWordTint(RecitationWordState state) => switch (state) {
      RecitationWordState.confirmed => const Color(0x4416A34A),
      RecitationWordState.waiting ||
      RecitationWordState.issue =>
        const Color(0x55DC2626),
      RecitationWordState.tentative => const Color(0x3394A3B8),
      RecitationWordState.tashkeel || RecitationWordState.none => null,
    };

class MushafTextPage extends StatelessWidget {
  const MushafTextPage({
    super.key,
    required this.page,
    this.tajweed,
    this.tajweedOn = false,
    this.wordState,
    this.listeningKey,
    this.followKey,
    this.onWordTap,
    this.onWordLongPress,
    this.isWordHidden,
    this.hideMarkers = false,
    this.fontSize = 26,
    this.translations,
  });

  final MushafPage page;
  final TajweedData? tajweed;
  final bool tajweedOn;
  final RecitationWordState Function(String wordKey)? wordState;
  final String? listeningKey;

  /// The word being recited or played: the page scrolls to keep it in view.
  final String? followKey;
  final void Function(MushafWord word)? onWordTap;
  final void Function(MushafWord word)? onWordLongPress;

  /// Hidden-verses mode: unrevealed words become neutral placeholder bars.
  final bool Function(String wordKey)? isWordHidden;

  /// Also mask ayah-end markers while hidden-verses mode is active.
  final bool hideMarkers;
  final double fontSize;

  /// Verse translations keyed 'chapter:verse', shown under the line where
  /// each verse ends when the "Show translation" preference is on.
  final Map<String, String>? translations;

  static const listeningTint = Color(0x552E5A76);
  static const listeningColor = Color(0xFF9FD8FF);

  @override
  Widget build(BuildContext context) {
    final baseColor = Theme.of(context).colorScheme.onSurface;
    return Directionality(
      textDirection: TextDirection.rtl,
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (var line = 1; line <= page.linesPerPage; line++)
              _buildLine(context, line, baseColor),
          ],
        ),
      ),
    );
  }

  Widget _buildLine(BuildContext context, int line, Color baseColor) {
    final special = page.specialByLine[line];
    if (special?.kind == 'surah-header') {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Center(
          child: Container(
            padding:
                const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
            decoration: BoxDecoration(
              border: Border.all(color: Theme.of(context).dividerColor),
              borderRadius: BorderRadius.circular(999),
            ),
            child: FutureBuilder<String>(
              future: _loadChapterName(special!.chapterId),
              builder: (context, snapshot) => Text(
                'سُورَةُ ${snapshot.data ?? '…'}',
                style: const TextStyle(
                    fontFamily: 'Noto Naskh Arabic', fontSize: 22),
              ),
            ),
          ),
        ),
      );
    }
    if (special?.kind == 'basmala') {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 8),
        child: Center(
          child: Text(
            'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
            textDirection: TextDirection.rtl,
            style:
                TextStyle(fontFamily: 'Noto Naskh Arabic', fontSize: 22),
          ),
        ),
      );
    }
    final words = page.wordsByLine[line] ?? const <MushafWord>[];
    if (words.isEmpty) return const SizedBox.shrink();
    final endedVerses = translations == null
        ? const <Widget>[]
        : [
            for (final word in words)
              if (word.isEndMarker &&
                  translations!['${word.chapterId}:${word.verseId}']
                      is String)
                Directionality(
                  textDirection: TextDirection.ltr,
                  child: Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      translations!['${word.chapterId}:${word.verseId}']!,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontSize: fontSize * 0.55, height: 1.4),
                    ),
                  ),
                ),
          ];
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          RichText(
            textAlign: TextAlign.right,
            text: TextSpan(
              style: TextStyle(
                  fontFamily: 'Noto Naskh Arabic',
                  fontSize: fontSize,
                  height: 1.9,
                  color: baseColor),
              children: [
                for (final word in words) _wordSpan(context, word, baseColor)
              ],
            ),
          ),
          ...endedVerses,
        ],
      ),
    );
  }

  InlineSpan _placeholderBar(BuildContext context, MushafWord word) {
    final bar = GestureDetector(
      onTap: word.isWord && onWordTap != null ? () => onWordTap!(word) : null,
      onLongPress: word.isWord && onWordLongPress != null
          ? () => onWordLongPress!(word)
          : null,
      child: Container(
        key: Key(word.isWord
            ? 'hidden-${word.wordKey}'
            : 'hidden-marker-${word.id}'),
        width:
            (word.text.length * fontSize * 0.55 + 14).clamp(20.0, 260.0),
        height: fontSize * 0.7,
        decoration: BoxDecoration(
          color: const Color(0xFF475569),
          borderRadius: BorderRadius.circular(5),
        ),
      ),
    );
    return WidgetSpan(
      alignment: PlaceholderAlignment.middle,
      child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 3), child: bar),
    );
  }

  InlineSpan _wordSpan(BuildContext context, MushafWord word, Color baseColor) {
    if (!word.isWord) {
      if (hideMarkers && (isWordHidden?.call(word.wordKey) ?? false)) {
        return _placeholderBar(context, word);
      }
      return TextSpan(text: '۝${word.text} ');
    }
    final key = word.wordKey;
    if (isWordHidden?.call(key) ?? false) {
      return _placeholderBar(context, word);
    }
    final state = wordState?.call(key) ?? RecitationWordState.none;
    final listening = key == listeningKey;
    final spans = (tajweedOn ? tajweed?.spansFor(key, word.text) : null) ??
        [TajweedSpan(text: word.text)];
    final tint = listening ? listeningTint : textWordTint(state);
    final child = GestureDetector(
      onTap: onWordTap == null ? null : () => onWordTap!(word),
      onLongPress:
          onWordLongPress == null ? null : () => onWordLongPress!(word),
      child: Container(
        decoration: BoxDecoration(
          color: tint,
          borderRadius: BorderRadius.circular(4),
        ),
        child: RichText(
          textDirection: TextDirection.rtl,
          key: Key('text-word-$key'),
          text: TextSpan(
            style: TextStyle(
                fontFamily: 'Noto Naskh Arabic',
                fontSize: fontSize,
                height: 1.9,
                color: listening ? listeningColor : baseColor),
            children: [
              for (final span in spans)
                TextSpan(
                  text: span.text,
                  style: TextStyle(
                    color: listening
                        ? listeningColor
                        : (tajweedOn && tajweed != null
                            ? tajweedColors[span.rule] ?? baseColor
                            : baseColor),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
    return WidgetSpan(
      alignment: PlaceholderAlignment.baseline,
      baseline: TextBaseline.alphabetic,
      child: key == followKey ? _KeepInView(key: Key(key), child: child) : child,
    );
  }
}

/// Scrolls the page to its child when the child takes over as the followed word.
class _KeepInView extends StatefulWidget {
  const _KeepInView({super.key, required this.child});

  final Widget child;

  @override
  State<_KeepInView> createState() => _KeepInViewState();
}

class _KeepInViewState extends State<_KeepInView> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      Scrollable.ensureVisible(context,
          alignment: 0.4, duration: const Duration(milliseconds: 250));
    });
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
