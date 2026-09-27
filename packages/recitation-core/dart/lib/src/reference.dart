/// Ported line-by-line from `src/recitation-reference.ts`.
library;

import 'dart:convert';

import '../quran_word_index.dart';
import 'alignment.dart';

class _VerseSpan {
  final int chapterId;
  final int verseId;
  final int start;
  final int count;
  const _VerseSpan(this.chapterId, this.verseId, this.start, this.count);
}

final List<_VerseSpan> _verses = [];
final Map<String, int> _starts = {};
final int _total = () {
  var total = 0;
  for (var chapterId = 1; chapterId <= 114; chapterId++) {
    final verses = verseWordCounts[chapterId - 1];
    for (var index = 0; index < verses.length; index++) {
      final count = verses[index];
      _starts['$chapterId:${index + 1}'] = total;
      _verses.add(_VerseSpan(chapterId, index + 1, total, count));
      total += count;
    }
  }
  return total;
}();

int referenceOrdinal(String key) {
  _total; // top-level finals are lazy; force the index to build
  final parts = key.split(':').map(int.tryParse).toList();
  if (parts.length != 3) throw ArgumentError('Invalid Quran starting word');
  final start = _starts['${parts[0]}:${parts[1]}'];
  final count = parts[0] != null &&
          parts[0]! >= 1 &&
          parts[0]! <= verseWordCounts.length &&
          parts[1] != null &&
          parts[1]! >= 1 &&
          parts[1]! <= verseWordCounts[parts[0]! - 1].length
      ? verseWordCounts[parts[0]! - 1][parts[1]! - 1]
      : null;
  if (start == null ||
      parts[2] == null ||
      parts[2]! < 1 ||
      parts[2]! > (count ?? 0)) {
    throw ArgumentError('Invalid Quran starting word');
  }
  return start + parts[2]! - 1;
}

/// Validates the decoded `quran-reference-v1.json` payload and returns its
/// word list. Throws when the reference is incomplete, matching the TS error.
List<String> validateRecitationReference(Object? value) {
  _total;
  final data = value is Map ? value : null;
  final words = data?['words'];
  if (data == null ||
      data['version'] != 1 ||
      words is! List ||
      words.length != _total ||
      !words.every((word) =>
          word is String &&
          word.isNotEmpty &&
          word.length < 200 &&
          RegExp('[\\u0621-\\u064a]', unicode: true).hasMatch(word))) {
    throw StateError('The Quran word reference is incomplete. Please retry.');
  }
  return words.cast<String>();
}

/// Synchronous counterpart of the TS `loadRecitationReference` fetch helper:
/// takes the raw `quran-reference-v1.json` contents and returns the word list.
List<String> loadRecitationReference(String json) =>
    validateRecitationReference(jsonDecode(json));

/// All text is available before capture. Prepare only a bounded lookahead of
/// normalized words: 1024 exceeds the aligner's 240-token/3-word join bound.
class RecitationReferenceWindow {
  int _offset;
  final int _end;
  final List<String> _text;

  RecitationReferenceWindow(List<String> text, String firstKey,
      [String? lastKey])
      : _text = text,
        _offset = referenceOrdinal(firstKey), // forces the index to build
        _end = lastKey != null
            ? referenceOrdinal(lastKey) + 1
            : text.length {
    if (_end <= _offset) throw ArgumentError('Invalid recitation range');
  }

  List<RecitationReferenceWord> take(String? nextKey) {
    final cursor = nextKey != null ? referenceOrdinal(nextKey) : _offset;
    final until = cursor + 1024 < _end ? cursor + 1024 : _end;
    final result = <RecitationReferenceWord>[];
    var verseIndex =
        _verses.indexWhere((verse) => verse.start + verse.count > _offset);
    while (_offset < until) {
      final verse = _verses[verseIndex];
      result.add(RecitationReferenceWord(
        id: _offset + 1,
        chapterId: verse.chapterId,
        verseId: verse.verseId,
        position: _offset - verse.start + 1,
        text: _text[_offset],
      ));
      _offset++;
      if (_offset >= verse.start + verse.count) verseIndex++;
    }
    return result;
  }
}
