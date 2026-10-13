// Tajweed colouring for the Unicode reading mode. Data is the generated
// packages/quran_data/assets/tajweed-v1.json: words keyed "c:v:p" with
// `[rule:text]` tokens. The parser, palette (hex strings) and legend live in
// recitation_core's tajweed.dart so the web app shares them; this file adapts
// them to Flutter `Color`s and lazy asset loading.
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';

export 'package:recitation_core/recitation_core.dart'
    show TajweedSpan, TajweedLegendEntry, parseTajweed;

Color _hexColor(String hex) =>
    Color(0xFF000000 | int.parse(hex.substring(1), radix: 16));

/// Tarteel/quran.com conventional palette — identical to the web map.
final Map<String, Color> tajweedColors = {
  for (final entry in tajweedColorHexes.entries)
    entry.key: _hexColor(entry.value),
};

final List<TajweedLegendEntry> tajweedLegend = tajweedLegendEntries;

Map<String, String> _parseTajweedFile(String raw) {
  final data = jsonDecode(raw) as Map<String, dynamic>;
  final words = data['words'];
  if (words is! Map<String, dynamic>) return const {};
  return words.map((key, value) => MapEntry(key, value as String));
}

/// Lazily-loaded tajweed word markup (3.2 MB; parsed off the UI isolate).
class TajweedData {
  TajweedData._(this._words);

  final Map<String, String> _words;
  static Future<TajweedData>? _request;

  String? markupFor(String wordKey) => _words[wordKey];

  Map<String, String> get words => _words;

  List<TajweedSpan> spansFor(String wordKey, String plain) {
    final marked = _words[wordKey];
    return marked == null ? [TajweedSpan(text: plain)] : parseTajweed(marked);
  }

  /// For tests: build directly from a markup map.
  @visibleForTesting
  factory TajweedData.fromMap(Map<String, String> words) =>
      TajweedData._(words);

  static Future<TajweedData> load() {
    return _request ??= () async {
      try {
        final raw = await rootBundle
            .loadString('packages/quran_data/assets/tajweed-v1.json');
        return TajweedData._(await compute(_parseTajweedFile, raw));
      } catch (_) {
        return TajweedData._(const {});
      }
    }();
  }
}
