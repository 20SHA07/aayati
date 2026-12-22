// Chapter metadata (transliterated name + verse count) from the bundled
// quran_data chapter JSONs, loaded lazily and cached.
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';

final Map<int, Future<String>> _nameCache = {};

Future<String> chapterName(int chapterId) {
  return _nameCache.putIfAbsent(chapterId, () async {
    try {
      final decoded = jsonDecode(await rootBundle.loadString(
          'packages/quran_data/assets/quran/$chapterId.json')) as Map;
      return (decoded['transliteration'] as String?) ??
          (decoded['name'] as String?) ??
          'Chapter $chapterId';
    } catch (_) {
      return 'Chapter $chapterId';
    }
  });
}

/// English meaning of the chapter name ("The Opener").
Future<String> chapterMeaning(int chapterId) async {
  try {
    final decoded = jsonDecode(await rootBundle.loadString(
        'packages/quran_data/assets/quran-en/$chapterId.json')) as Map;
    return (decoded['translation'] as String?) ?? '';
  } catch (_) {
    return '';
  }
}

/// Revelation order (`revelation-order-v1.json`, chapter → N). Loaded once.
Map<int, int>? _revelationOrder;

Future<int?> revelationOrder(int chapterId) async {
  final table = _revelationOrder ??= await _loadRevelationOrder();
  return table[chapterId];
}

Future<Map<int, int>> _loadRevelationOrder() async {
  try {
    final decoded = jsonDecode(await rootBundle.loadString(
        'packages/quran_data/assets/revelation-order-v1.json')) as Map;
    return {
      for (final entry in decoded.entries)
        if (int.tryParse(entry.key) != null && entry.value is num)
          int.parse(entry.key): (entry.value as num).toInt(),
    };
  } catch (_) {
    return const {};
  }
}

/// Transliterated name plus "Revealed #N" for list subtitles.
Future<String> chapterSubtitle(int chapterId) async {
  final name = await chapterName(chapterId);
  final order = await revelationOrder(chapterId);
  return order == null ? name : '$name · Revealed #$order';
}

/// Number of verses in [chapterId] from the shared word index.
int chapterVerseCount(int chapterId) =>
    chapterId >= 1 && chapterId <= verseWordCounts.length
        ? verseWordCounts[chapterId - 1].length
        : 0;

/// Verse text (`c:v`) from the bundled chapter JSON — used for the Ayah of
/// the day card.
Future<String?> verseText(int chapterId, int verseId) async {
  try {
    final decoded = jsonDecode(await rootBundle.loadString(
        'packages/quran_data/assets/quran/$chapterId.json')) as Map;
    final verses = decoded['verses'];
    if (verses is List && verseId >= 1 && verseId <= verses.length) {
      final verse = verses[verseId - 1];
      if (verse is Map && verse['text'] is String) {
        return verse['text'] as String;
      }
    }
  } catch (_) {
    // Missing asset — the card shows the reference only.
  }
  return null;
}
