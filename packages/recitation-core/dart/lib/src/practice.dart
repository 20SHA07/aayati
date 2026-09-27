/// Pure Dart port of `packages/recitation-core/src/practice.ts`.
library;

import 'sessions.dart' show Json;
import '../quran_word_index.dart' show verseWordCounts;

typedef PracticeRange = Json;

class PracticeRangeError extends ArgumentError {
  PracticeRangeError(super.message);
}

const List<Map<String, String>> practiceReciters = [
  {'name': 'Mahmoud Husary (Mujawwad)', 'folder': 'Husary_128kbps_Mujawwad'},
  {'name': 'Mahmoud Husary (Murattal)', 'folder': 'Husary_128kbps'},
  {'name': 'Mahmoud Husary (Muallim)', 'folder': 'Husary_Muallim_128kbps'},
  {'name': 'Mishari Al-Afasy', 'folder': 'Alafasy_128kbps'},
];

/// Settings and playback share this catalog; unsupported saved choices require
/// an explicit replacement rather than silently changing the user's voice.
const List<double> practiceSpeeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75];

bool isPracticeReciter(String name) =>
    practiceReciters.any((reciter) => reciter['name'] == name);
bool isPracticeSpeed(double speed) => practiceSpeeds.contains(speed);

bool _isInt(Object? value) =>
    value is num && value == value.truncateToDouble() && !value.isNaN && !value.isInfinite;

int _int(Object? value) => (value as num).toInt();

bool validPracticeRange(Json range) {
  final chapterId = range['chapterId'];
  final firstVerse = range['firstVerse'];
  final lastVerse = range['lastVerse'];
  if (!_isInt(chapterId) || !_isInt(firstVerse) || !_isInt(lastVerse)) {
    return false;
  }
  final chapter = _int(chapterId);
  if (chapter < 1 || chapter > 114 || _int(firstVerse) < 1) return false;
  return _int(lastVerse) >= _int(firstVerse) &&
      _int(lastVerse) <= verseWordCounts[chapter - 1].length;
}

bool wordInPracticeRange(Json word, Json range) =>
    word['chapterId'] == range['chapterId'] &&
    (word['verseId'] as num) >= (range['firstVerse'] as num) &&
    (word['verseId'] as num) <= (range['lastVerse'] as num);

String practiceEndWordKey(Json range) {
  if (!validPracticeRange(range)) {
    throw PracticeRangeError('Choose a valid verse range.');
  }
  final chapter = _int(range['chapterId']);
  final last = _int(range['lastVerse']);
  return '$chapter:$last:${verseWordCounts[chapter - 1][last - 1]}';
}

List<Json> buildListeningQueue(Json plan) {
  final verseRepeats = plan['verseRepeats'];
  final rangeRepeats = plan['rangeRepeats'];
  final gap = plan['gapSeconds'];
  if (!validPracticeRange(plan) ||
      ![_isInt(verseRepeats) && _int(verseRepeats) >= 1 && _int(verseRepeats) <= 10,
        _isInt(rangeRepeats) && _int(rangeRepeats) >= 1 && _int(rangeRepeats) <= 10]
          .every((value) => value) ||
      ![0, 2, 5, 10].contains(gap)) {
    throw PracticeRangeError('Choose valid listening settings.');
  }
  final queue = <Json>[];
  for (var round = 1; round <= _int(rangeRepeats); round++) {
    for (var verseId = _int(plan['firstVerse']);
        verseId <= _int(plan['lastVerse']);
        verseId++) {
      for (var repeat = 1; repeat <= _int(verseRepeats); repeat++) {
        queue.add({
          'chapterId': _int(plan['chapterId']),
          'verseId': verseId,
          'repeat': repeat,
          'round': round,
        });
      }
    }
  }
  return queue;
}

String recitationAudioUrl(int chapterId, int verseId, String reciter) {
  if (!validPracticeRange(
      {'chapterId': chapterId, 'firstVerse': verseId, 'lastVerse': verseId})) {
    throw PracticeRangeError('Choose a valid verse.');
  }
  String? folder;
  for (final item in practiceReciters) {
    if (item['name'] == reciter) {
      folder = item['folder'];
      break;
    }
  }
  if (folder == null) {
    throw PracticeRangeError('Choose one of the available reciters.');
  }
  final padded =
      '${chapterId.toString().padLeft(3, '0')}${verseId.toString().padLeft(3, '0')}';
  return 'https://everyayah.com/data/$folder/$padded.mp3';
}

/// A shuffled bag covers the selected range before it repeats a question.
/// `random` is injectable for conformance replay and tests.
List<int> createSpotTestBag(Json range, [double Function()? random]) {
  if (!validPracticeRange(range)) {
    throw PracticeRangeError('Choose a valid test range.');
  }
  final rng = random ?? _defaultRandom;
  final first = _int(range['firstVerse']);
  final verses = List<int>.generate(
      _int(range['lastVerse']) - first + 1, (index) => first + index);
  for (var i = verses.length - 1; i > 0; i--) {
    var value = rng();
    if (value.isNaN || value.isInfinite) value = 0;
    final j = (value * (i + 1)).floor().clamp(0, i);
    final swap = verses[i];
    verses[i] = verses[j];
    verses[j] = swap;
  }
  return verses;
}

final _secure = DateTime.now;
double _defaultRandom() =>
    (_secure().microsecondsSinceEpoch % 0x80000000) / 0x80000000;

/// Validate a persisted spot bag: unique in-range integers only.
bool validSpotBag(Object? bag, Json range) {
  if (bag is! List) return false;
  final seen = <Object?>{};
  for (final verse in bag) {
    if (!_isInt(verse) ||
        (verse as num) < (range['firstVerse'] as num) ||
        verse > (range['lastVerse'] as num) ||
        !seen.add(verse)) {
      return false;
    }
  }
  return true;
}

/// Hints reveal only unshown words at or after the selected start; never grant
/// reading credit.
List<String> nextHintWordKeys(
    List<String> keys, Set<String> visible, String? startKey, bool wholeVerse) {
  final start = startKey == null ? 0 : keys.indexOf(startKey).clamp(0, keys.length);
  var next = -1;
  for (var index = 0; index < keys.length; index++) {
    if (index >= start && !visible.contains(keys[index])) {
      next = index;
      break;
    }
  }
  if (next < 0) return [];
  if (!wholeVerse) return [keys[next]];
  final parts = keys[next].split(':');
  final verse = '${parts[0]}:${parts[1]}';
  return keys
      .sublist(next)
      .where((key) => key.startsWith('$verse:') && !visible.contains(key))
      .toList();
}
