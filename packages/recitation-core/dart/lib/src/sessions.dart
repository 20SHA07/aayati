// Dart port of packages/recitation-core/src/recitation-sessions.ts.
// Saved-session records are plain JSON maps (identical shape to the web's
// RecitationSession) so conformance replay can compare them directly. Storage
// adapters (browser localStorage / app documents) live outside this module.
import 'dart:convert';

import '../quran_word_index.dart';

typedef Json = Map<String, dynamic>;

// ---- Canonical Quran word/verse index (mirrors the TS module init) ---------

final List<List<int>> _verseStarts = [];
final List<String> _verseKeys = [];
final List<({String key, int first, int last})> _verseRanges = [];
int _wordTotal = 0;
bool _indexReady = false;

/// Top-level fields are lazy in Dart; populate the index on first use.
void _ensureIndex() {
  if (_indexReady) return;
  _indexReady = true;
  _init();
}

void _init() {
  for (var chapter = 0; chapter < verseWordCounts.length; chapter++) {
    _verseStarts.add([]);
    for (var verse = 0; verse < verseWordCounts[chapter].length; verse++) {
      final key = '${chapter + 1}:${verse + 1}';
      _verseStarts[chapter].add(_wordTotal + 1);
      _verseKeys.add(key);
      _verseRanges.add((
        key: key,
        first: _wordTotal + 1,
        last: _wordTotal + verseWordCounts[chapter][verse]
      ));
      _wordTotal += verseWordCounts[chapter][verse];
    }
  }
}

int get quranWordCount {
  _ensureIndex();
  return _wordTotal;
}

int get quranVerseCount {
  _ensureIndex();
  return _verseKeys.length;
}

// ---- Word keys --------------------------------------------------------------

final _wordKeyPattern = RegExp(r'^[1-9]\d*:[1-9]\d*:[1-9]\d*$');

/// "c:v:p" → parsed key, or null when outside the canonical index.
({int chapterId, int verseId, int position})? parseWordKey(String? key) {
  if (key == null || !_wordKeyPattern.hasMatch(key)) return null;
  final parts = key.split(':').map(int.parse).toList();
  final count = parts[0] - 1 >= 0 &&
          parts[0] - 1 < verseWordCounts.length &&
          parts[1] - 1 >= 0 &&
          parts[1] - 1 < verseWordCounts[parts[0] - 1].length
      ? verseWordCounts[parts[0] - 1][parts[1] - 1]
      : null;
  return count != null && parts[2] <= count
      ? (chapterId: parts[0], verseId: parts[1], position: parts[2])
      : null;
}

int? _wordOrdinal(String key) {
  _ensureIndex();
  final word = parseWordKey(key);
  if (word == null) return null;
  return _verseStarts[word.chapterId - 1][word.verseId - 1] +
      word.position -
      1;
}

String? _wordKeyAtOrdinal(int ordinal) {
  _ensureIndex();
  if (ordinal < 1 || ordinal > _wordTotal) return null;
  var low = 0;
  var high = _verseRanges.length - 1;
  while (low < high) {
    final middle = (low + high) >>> 1;
    if (_verseRanges[middle].last < ordinal) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return '${_verseRanges[low].key}:${ordinal - _verseRanges[low].first + 1}';
}

String? getNextWordKey(String key) {
  final word = parseWordKey(key);
  if (word == null) return null;
  if (word.position < verseWordCounts[word.chapterId - 1][word.verseId - 1]) {
    return '${word.chapterId}:${word.verseId}:${word.position + 1}';
  }
  if (word.verseId < verseWordCounts[word.chapterId - 1].length) {
    return '${word.chapterId}:${word.verseId + 1}:1';
  }
  return word.chapterId < 114 ? '${word.chapterId + 1}:1:1' : null;
}

int? getWordPage(String key) {
  final ordinal = _wordOrdinal(key);
  if (ordinal == null) return null;
  var low = 0;
  var high = pageEndOrdinals.length - 1;
  while (low < high) {
    final middle = (low + high) >>> 1;
    if (pageEndOrdinals[middle] < ordinal) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low + 1;
}

int compareWordKeys(String a, String b) =>
    (_wordOrdinal(a)?.toDouble() ?? double.infinity)
        .compareTo(_wordOrdinal(b)?.toDouble() ?? double.infinity);

List<String> getVerseWordKeys(String key) {
  final first = parseWordKey('$key:1');
  if (first == null) return const [];
  return List.generate(
      verseWordCounts[first.chapterId - 1][first.verseId - 1],
      (index) => '$key:${index + 1}');
}

List<String> uniqueWords(Iterable<String> words) {
  final set = <String>{};
  for (final key in words) {
    if (parseWordKey(key) != null) set.add(key);
  }
  final list = set.toList()..sort(compareWordKeys);
  return list;
}

// ---- Coverage ----------------------------------------------------------------

({int confirmedWords, List<String> completedVerseKeys, List<String> coveredVerseKeys, List<int> completedPages})
    _coverage(Iterable<String> words) {
  final valid = uniqueWords(words).toSet();
  final counts = <String, int>{};
  final pageCounts = <int, int>{};
  for (final key in valid) {
    final verse = key.substring(0, key.lastIndexOf(':'));
    counts[verse] = (counts[verse] ?? 0) + 1;
    final page = getWordPage(key)!;
    pageCounts[page] = (pageCounts[page] ?? 0) + 1;
  }
  final completedVerseKeys = counts.entries
      .where((entry) =>
          entry.value == getVerseWordKeys(entry.key).length)
      .map((entry) => entry.key)
      .toList();
  final completedPages = pageCounts.entries
      .where((entry) =>
          entry.value ==
          pageEndOrdinals[entry.key - 1] -
              (entry.key > 1 ? pageEndOrdinals[entry.key - 2] : 0))
      .map((entry) => entry.key)
      .toList()
    ..sort();
  return (
    confirmedWords: valid.length,
    completedVerseKeys: completedVerseKeys,
    coveredVerseKeys: counts.keys.toList(),
    completedPages: completedPages
  );
}

/// Per-session evidence summary. `reviewWords` counts open (unresolved,
/// undismissed) flags.
Json getSessionStats(Json session) {
  final coverage = _coverage(
      (session['confirmedWordKeys'] as List? ?? const []).cast<String>());
  final review = ((session['reviewWords'] as List? ?? const [])
          .cast<Map>())
      .where((word) =>
          word['resolvedAt'] == null &&
          word['dismissedAt'] == null &&
          parseWordKey(word['key'] as String?) != null)
      .map((word) => word['key'] as String)
      .toSet();
  return {
    'confirmedWords': coverage.confirmedWords,
    'completedVerseKeys': coverage.completedVerseKeys,
    'coveredVerseKeys': coverage.coveredVerseKeys,
    'reviewWords': review.length,
  };
}

/// 'hidden' | 'visible' | 'mixed'
String getSessionPracticeMode(Json session) {
  final modes = <bool>{};
  for (final segment in (session['segments'] as List? ?? const [])) {
    modes.add(
        (segment as Map)['memorization'] as bool? ??
            session['memorization'] as bool);
  }
  return modes.length > 1
      ? 'mixed'
      : (modes.isNotEmpty ? modes.contains(true) : session['memorization'] == true)
          ? 'hidden'
          : 'visible';
}

// ---- Local-calendar helpers --------------------------------------------------

String _pad2(int value) => value.toString().padLeft(2, '0');

String localDayKey(Object value) {
  // JS Date accessors are local-time; parse then convert before formatting.
  final date = (value is String ? DateTime.parse(value) : value as DateTime)
      .toLocal();
  return '${date.year}-${_pad2(date.month)}-${_pad2(date.day)}';
}

int _dayOrdinal(Object value) {
  final date = (value is String ? DateTime.parse(value) : value as DateTime)
      .toLocal();
  return DateTime.utc(date.year, date.month, date.day)
          .millisecondsSinceEpoch ~/
      86400000;
}

bool _validDate(Object? value) =>
    value is String &&
    value.length <= 64 &&
    DateTime.tryParse(value) != null;

final _idPattern = RegExp(r'^[a-zA-Z0-9_-]{1,160}$');
bool _validId(Object? value) => value is String && _idPattern.hasMatch(value);

bool _object(Object? value) => value is Map;

bool _validWordList(Object? value) {
  _ensureIndex();
  return value is List &&
      value.length <= _wordTotal * 2 &&
      value.every((key) => key is String && parseWordKey(key) != null);
}

int _ms(Object iso) => DateTime.parse(iso as String).millisecondsSinceEpoch;

// ---- Validation ---------------------------------------------------------------

/// Reject malformed records rather than allowing damaged or invented keys into
/// progress. Returns a normalized session map or null.
Json? validateRecitationSession(Object? value) {
  _ensureIndex();
  if (!_object(value)) return null;
  final v = value as Map;
  if (v['version'] != 1 ||
      !_validId(v['id']) ||
      !const ['recitation', 'sample'].contains('${v['kind']}') ||
      !const ['active', 'paused', 'completed', 'interrupted']
          .contains('${v['status']}')) {
    return null;
  }
  if (!_validDate(v['startedAt']) ||
      !_validDate(v['updatedAt']) ||
      _ms(v['updatedAt']) < _ms(v['startedAt']) ||
      // JS: `endedAt === null || validDate(endedAt)` — the key must be present.
      !v.containsKey('endedAt') ||
      !(v['endedAt'] == null || _validDate(v['endedAt']))) {
    return null;
  }
  if (v['endedAt'] != null && _ms(v['endedAt']) < _ms(v['startedAt'])) {
    return null;
  }
  if (v['memorization'] is! bool ||
      v['startWordKey'] is! String ||
      parseWordKey(v['startWordKey'] as String?) == null ||
      !(v.containsKey('resumeWordKey') &&
          (v['resumeWordKey'] == null ||
              v['resumeWordKey'] is String &&
                  parseWordKey(v['resumeWordKey'] as String?) != null))) {
    return null;
  }
  final durationSeconds = v['durationSeconds'];
  if (durationSeconds is! num ||
      !durationSeconds.isFinite ||
      durationSeconds < 0 ||
      !_validWordList(v['confirmedWordKeys']) ||
      v['reviewWords'] is! List ||
      (v['reviewWords'] as List).length > _wordTotal ||
      v['segments'] is! List ||
      (v['segments'] as List).length > 10000) {
    return null;
  }
  if (v.containsKey('continuedFromId') && !_validId(v['continuedFromId'])) {
    return null;
  }
  final segments = <Json>[];
  final segmentIds = <String>{};
  for (final rawSegment in v['segments'] as List) {
    final segment = rawSegment;
    if (!_object(segment) ||
        !_validId(segment['id']) ||
        segmentIds.contains(segment['id']) ||
        !_validDate(segment['startedAt']) ||
        !segment.containsKey('endedAt') ||
        !(segment['endedAt'] == null || _validDate(segment['endedAt'])) ||
        !_validWordList(segment['confirmedWordKeys']) ||
        segment['durationSeconds'] is! num ||
        !(segment['durationSeconds'] as num).isFinite ||
        (segment['durationSeconds'] as num) < 0) {
      return null;
    }
    if ((segment.containsKey('memorization') &&
            segment['memorization'] is! bool) ||
        (segment.containsKey('hintedWordKeys') &&
            !_validWordList(segment['hintedWordKeys']))) {
      return null;
    }
    final end = _ms(segment['endedAt'] ?? v['updatedAt']);
    final start = _ms(segment['startedAt']);
    if (start < _ms(v['startedAt']) ||
        end < start ||
        (segment['durationSeconds'] as num) > (end - start) / 1000 + 2) {
      return null;
    }
    segmentIds.add(segment['id'] as String);
    segments.add({
      'id': segment['id'],
      'startedAt': segment['startedAt'],
      'endedAt': segment['endedAt'],
      'durationSeconds': (segment['durationSeconds'] as num).toDouble(),
      'confirmedWordKeys':
          uniqueWords((segment['confirmedWordKeys'] as List).cast<String>()),
      if (segment['memorization'] is bool)
        'memorization': segment['memorization'],
      if (segment['hintedWordKeys'] is List)
        'hintedWordKeys': uniqueWords(
            (segment['hintedWordKeys'] as List).cast<String>()),
    });
  }
  final reviewWords = <String, Json>{};
  for (final rawWord in v['reviewWords'] as List) {
    final word = rawWord;
    if (!_object(word) ||
        word['key'] is! String ||
        parseWordKey(word['key'] as String?) == null ||
        !const ['skipped', 'uncertain', 'tashkeel']
            .contains('${word['reason']}') ||
        (word.containsKey('resolvedAt') && !_validDate(word['resolvedAt'])) ||
        (word.containsKey('flaggedAt') && !_validDate(word['flaggedAt']))) {
      return null;
    }
    if (const ['dismissedAt', 'reviewAfter', 'reviewUpdatedAt'].any(
        (field) => word.containsKey(field) && !_validDate(word[field]))) {
      return null;
    }
    if (word.containsKey('issueKind') &&
        !const ['skipped', 'different', 'extra']
            .contains('${word['issueKind']}')) {
      return null;
    }
    if (word.containsKey('heardText') &&
        (word['heardText'] is! String ||
            (word['heardText'] as String).length > 500)) {
      return null;
    }
    final review = <String, dynamic>{
      'key': word['key'],
      'reason': word['reason'],
    };
    for (final field in const [
      'flaggedAt',
      'resolvedAt',
      'dismissedAt',
      'reviewAfter',
      'reviewUpdatedAt'
    ]) {
      if (word[field] != null) review[field] = word[field];
    }
    if (word['issueKind'] != null) review['issueKind'] = word['issueKind'];
    if (word['heardText'] != null) review['heardText'] = word['heardText'];
    reviewWords[word['key'] as String] = review;
  }
  return {
    'version': 1,
    'id': v['id'],
    'kind': v['kind'],
    'status': v['status'],
    'startedAt': v['startedAt'],
    'updatedAt': v['updatedAt'],
    'endedAt': v['endedAt'],
    'durationSeconds':
        segments.fold<double>(0, (sum, s) => sum + (s['durationSeconds'] as num)),
    'memorization': v['memorization'],
    'startWordKey': v['startWordKey'],
    'resumeWordKey': v['resumeWordKey'],
    'confirmedWordKeys': uniqueWords([
      ...(v['confirmedWordKeys'] as List).cast<String>(),
      ...segments.expand((s) => (s['confirmedWordKeys'] as List).cast<String>()),
    ]),
    'reviewWords': reviewWords.values.toList(),
    'segments': segments,
    if (v['continuedFromId'] != null) 'continuedFromId': v['continuedFromId'],
  };
}

Json recoverInterruptedSession(Json session) {
  if (session['status'] != 'active') return session;
  return {
    ...session,
    'status': 'interrupted',
    'endedAt': session['updatedAt'],
    'segments': [
      for (final segment in (session['segments'] as List).cast<Json>())
        segment['endedAt'] != null
            ? segment
            : {...segment, 'endedAt': session['updatedAt']},
    ],
  };
}

// ---- Activities: shared evidence stream for stats/goals ----------------------

List<String> _manualWords(Json session) {
  _ensureIndex();
  final duration = session['duration'];
  if (!_validDate(session['startedAt']) ||
      duration is! num ||
      duration <= 0 ||
      duration > 24 * 60 ||
      session['memory'] is! bool) {
    return const [];
  }
  final first =
      _verseRanges.indexWhere((verse) => verse.key == session['startVerse']);
  final last =
      _verseRanges.indexWhere((verse) => verse.key == session['endVerse']);
  if (first < 0 || last < first) return const [];
  return _verseKeys
      .sublist(first, last + 1)
      .expand(getVerseWordKeys)
      .toList();
}

List<Json> _activities(
    List<Json> sessions, List<Json> manualSessions, DateTime now) {
  final nowMs = now.millisecondsSinceEpoch;
  final result = <Json>[];
  final seen = <String>{};
  for (final session in sessions) {
    if (session['kind'] != 'recitation' ||
        !_validDate(session['startedAt']) ||
        _ms(session['startedAt']) > nowMs) {
      continue;
    }
    for (final rawSegment in session['segments'] as List) {
      final segment = rawSegment as Json;
      final id = '${session['id']}:${segment['id']}';
      if (seen.contains(id) ||
          !_validDate(segment['startedAt']) ||
          _ms(segment['startedAt']) > nowMs) {
        continue;
      }
      seen.add(id);
      final until = segment['endedAt'] ?? session['updatedAt'];
      final duration = _mathMax(
          0,
          _mathMin((segment['durationSeconds'] as num).toDouble(),
              (nowMs - _ms(segment['startedAt'])) / 1000));
      final words =
          uniqueWords((segment['confirmedWordKeys'] as List).cast<String>());
      final memorization =
          segment['memorization'] as bool? ?? session['memorization'] as bool;
      final hints =
          (segment['hintedWordKeys'] as List?)?.cast<String>().toSet() ??
              const <String>{};
      result.add({
        'id': session['id'],
        'at': segment['startedAt'],
        'until': until,
        'durationSeconds': duration,
        'words': words,
        'memoryWords': memorization
            ? words.where((key) => !hints.contains(key)).toList()
            : <String>[],
        'memorization': memorization,
        'source': 'recitation',
      });
    }
  }
  for (final session in manualSessions) {
    if (seen.contains('manual:${session['id']}') ||
        !_validDate(session['startedAt']) ||
        _ms(session['startedAt']) > nowMs) {
      continue;
    }
    final words = _manualWords(session);
    if (words.isEmpty) continue;
    seen.add('manual:${session['id']}');
    result.add({
      'id': 'manual:${session['id']}',
      'at': session['startedAt'],
      'until': session['startedAt'],
      'durationSeconds': (session['duration'] as num) * 60,
      'words': words,
      'memoryWords': session['memory'] == true ? words : <String>[],
      'memorization': session['memory'],
      'source': 'manual',
    });
  }
  return result;
}

/// Reviews remain separate from recitation evidence. Dismissal never confirms
/// a word.
List<Json> getReviewHistory(List<Json> sessions, [DateTime? now]) {
  now ??= DateTime.now();
  final confirmations = <String, int>{};
  for (final item in _activities(sessions, const [], now)) {
    for (final key in (item['words'] as List).cast<String>()) {
      final at = _ms(item['at']);
      confirmations[key] =
          at > (confirmations[key] ?? 0) ? at : confirmations[key]!;
    }
  }
  final groups = <String, ({Json latest, Set<String> sessions, int resolved, int dismissed})>{};
  for (final session in sessions) {
    if (session['kind'] != 'recitation' ||
        _ms(session['startedAt']) > now.millisecondsSinceEpoch) {
      continue;
    }
    for (final rawWord in session['reviewWords'] as List) {
      final word = rawWord as Json;
      final at = word['flaggedAt'] ?? session['updatedAt'];
      if (parseWordKey(word['key'] as String?) == null ||
          !_validDate(at) ||
          _ms(at) > now.millisecondsSinceEpoch) {
        continue;
      }
      final item = <String, dynamic>{
        'key': word['key'],
        'reason': word['reason'],
        'sessionId': session['id'],
        'updatedAt': at,
        'state': 'open',
        'occurrences': 1,
        if (word['reviewAfter'] != null) 'reviewAfter': word['reviewAfter'],
        if (word['issueKind'] != null) 'issueKind': word['issueKind'],
        if (word['heardText'] != null) 'heardText': word['heardText'],
      };
      final group = groups[word['key']] ??
          (
            latest: item,
            sessions: <String>{},
            resolved: 0,
            dismissed: 0,
          );
      group.sessions.add(session['id'] as String);
      var latest = group.latest;
      if (_ms(at) > _ms(latest['updatedAt'])) latest = item;
      var resolved = group.resolved;
      var dismissed = group.dismissed;
      if (word['resolvedAt'] != null &&
          _ms(word['resolvedAt']) <= now.millisecondsSinceEpoch) {
        resolved =
            resolved > _ms(word['resolvedAt']) ? resolved : _ms(word['resolvedAt']);
      }
      if (word['dismissedAt'] != null &&
          _ms(word['dismissedAt']) <= now.millisecondsSinceEpoch) {
        dismissed = dismissed > _ms(word['dismissedAt'])
            ? dismissed
            : _ms(word['dismissedAt']);
      }
      groups[word['key'] as String] =
          (latest: latest, sessions: group.sessions, resolved: resolved, dismissed: dismissed);
    }
  }
  final items = groups.values.map((group) {
    final flagAt = _ms(group.latest['updatedAt']);
    final confirmed = confirmations[group.latest['key']] ?? 0;
    final reviewAt = [
      group.resolved >= flagAt ? group.resolved : 0,
      confirmed > flagAt ? confirmed : 0,
    ].reduce((a, b) => a > b ? a : b);
    final state = group.dismissed >= flagAt && group.dismissed >= reviewAt
        ? 'dismissed'
        : reviewAt != 0
            ? 'reviewed'
            : 'open';
    return {
      ...group.latest,
      'state': state,
      'occurrences': group.sessions.length,
    };
  }).toList();
  items.sort((a, b) {
    final byTime = _ms(b['updatedAt']) - _ms(a['updatedAt']);
    return byTime != 0
        ? byTime
        : compareWordKeys(a['key'] as String, b['key'] as String);
  });
  return items;
}

Json getProgressStats(List<Json> sessions,
    [List<Json>? manualSessions, DateTime? now]) {
  _ensureIndex();
  now ??= DateTime.now();
  final items = _activities(sessions, manualSessions ?? const [], now);
  final all =
      _coverage(items.expand((item) => (item['words'] as List).cast<String>()));
  final memorized = _coverage(
      items.expand((item) => (item['memoryWords'] as List).cast<String>()));
  final daysMap = <String, Json>{};
  for (final item in items) {
    if ((item['durationSeconds'] as num) == 0 &&
        (item['words'] as List).isEmpty) {
      continue;
    }
    final key = localDayKey(item['at'] as String);
    final day = daysMap.putIfAbsent(
        key,
        () => {
              'duration': 0.0,
              'words': <String>{},
              'sessions': <String>{},
            });
    day['duration'] =
        (day['duration'] as double) + (item['durationSeconds'] as num);
    (day['words'] as Set<String>)
        .addAll((item['words'] as List).cast<String>());
    (day['sessions'] as Set<String>).add(item['id'] as String);
  }
  final days = daysMap.entries.toList()
    ..sort((a, b) => a.key.compareTo(b.key));
  final dayList = days
      .map((entry) => {
            'date': entry.key,
            'durationSeconds': entry.value['duration'],
            'confirmedWords': (entry.value['words'] as Set).length,
            'completedVerses':
                _coverage((entry.value['words'] as Set).cast<String>())
                    .completedVerseKeys
                    .length,
            'sessions': (entry.value['sessions'] as Set).length,
          })
      .toList();
  final activeDays = dayList.map((day) => day['date'] as String).toList();
  final ordinals = activeDays.map((day) => _dayOrdinal(day)).toList();
  final todayOrdinal = _dayOrdinal(now);
  var longestStreak = 0;
  var run = 0;
  for (var index = 0; index < ordinals.length; index++) {
    run = index > 0 && ordinals[index] == ordinals[index - 1] + 1 ? run + 1 : 1;
    if (run > longestStreak) longestStreak = run;
  }
  final currentStreak =
      ordinals.isNotEmpty && ordinals.last >= todayOrdinal - 1 ? run : 0;
  final reviewQueue = getReviewHistory(sessions, now)
      .where((word) => word['state'] == 'open')
      .toList();
  Json? today;
  for (final day in dayList) {
    if (day['date'] == localDayKey(now)) today = day;
  }
  return {
    'confirmedWords': all.confirmedWords,
    'recognizedWords': items
        .where((item) => item['source'] == 'recitation')
        .expand((item) => (item['words'] as List).cast<String>())
        .toSet()
        .length,
    'todayRecognizedWords': items
        .where((item) =>
            item['source'] == 'recitation' &&
            localDayKey(item['at'] as String) == localDayKey(now!))
        .expand((item) => (item['words'] as List).cast<String>())
        .toSet()
        .length,
    'completedVerseKeys': all.completedVerseKeys,
    'coveredVerseKeys': all.coveredVerseKeys,
    'completedPages': all.completedPages,
    'memorizedVerseKeys': memorized.completedVerseKeys,
    'completionPercent':
        all.completedVerseKeys.length / _verseKeys.length * 100,
    'memorizationPercent':
        memorized.completedVerseKeys.length / _verseKeys.length * 100,
    'durationSeconds': items.fold<double>(
        0, (sum, item) => sum + (item['durationSeconds'] as num)),
    'todayDurationSeconds': today?['durationSeconds'] ?? 0,
    'todayConfirmedWords': today?['confirmedWords'] ?? 0,
    'currentStreak': currentStreak,
    'longestStreak': longestStreak,
    'activeDays': activeDays,
    'days': dayList,
    'sessionCount': items
        .where((item) =>
            (item['durationSeconds'] as num) != 0 ||
            (item['words'] as List).isNotEmpty)
        .map((item) => item['id'])
        .toSet()
        .length,
    'reviewQueue': reviewQueue,
  };
}

/// Calendar filtering uses individual microphone activations, never session
/// creation time.
Json getProgressStatsForPeriod(
    List<Json> sessions, List<Json> manualSessions, DateTime from,
    [DateTime? to]) {
  to ??= DateTime.now();
  final fromMs = from.millisecondsSinceEpoch;
  final toMs = to.millisecondsSinceEpoch;
  final selected = <Json>[];
  for (final session in sessions) {
    final segments = (session['segments'] as List)
        .cast<Json>()
        .where((segment) =>
            _ms(segment['startedAt']) >= fromMs &&
            _ms(segment['startedAt']) <= toMs)
        .toList();
    if (segments.isEmpty) continue;
    selected.add({
      ...session,
      'segments': segments,
      'confirmedWordKeys': uniqueWords(
          segments.expand((s) => (s['confirmedWordKeys'] as List).cast<String>())),
      'reviewWords': (session['reviewWords'] as List)
          .cast<Json>()
          .where((word) {
            final at = word['flaggedAt'] ?? session['updatedAt'];
            return _ms(at) >= fromMs && _ms(at) <= toMs;
          })
          .toList(),
    });
  }
  final manuals = manualSessions
      .where((session) =>
          _ms(session['startedAt']) >= fromMs &&
          _ms(session['startedAt']) <= toMs)
      .toList();
  return getProgressStats(selected, manuals, to);
}

Json getGoalProgress(Json goal, List<Json> sessions,
    [List<Json>? manualSessions, DateTime? now]) {
  manualSessions ??= const [];
  now ??= DateTime.now();
  final unit = goal['unit'] ?? 'pages';
  final pages = goal['pages'];
  final target = pages is num && pages > 0 ? pages.toDouble() : 1.0;
  final nowLocal = now.toLocal();
  final anchorInstant = goal['startAt'] != null && _validDate(goal['startAt'])
      ? DateTime.parse(goal['startAt'] as String)
      : DateTime(nowLocal.year, nowLocal.month, nowLocal.day);
  // JS Date getters are local-time; use local components for day math and the
  // instant for comparisons.
  final anchor = anchorInstant.toLocal();
  final frequency = goal['frequency'];
  final periodDays =
      (frequency is num ? frequency.floor().clamp(1, 365).toInt() : 1) *
          (goal['interval'] == 'week' ? 7 : 1);
  var periodIndex =
      ((_dayOrdinal(now) - _dayOrdinal(anchor)) / periodDays).floor();
  if (periodIndex < 0) periodIndex = 0;
  final periodStart =
      DateTime(anchor.year, anchor.month, anchor.day + periodIndex * periodDays);
  final periodEnd = DateTime(
      periodStart.year, periodStart.month, periodStart.day + periodDays);
  final upcoming =
      anchorInstant.millisecondsSinceEpoch > now.millisecondsSinceEpoch;
  final range = goal['range'];
  int firstPage;
  int lastPage;
  if (range == 'amma') {
    firstPage = 582;
    lastPage = 604;
  } else if (range == 'baqarah') {
    firstPage = 2;
    lastPage = 49;
  } else if (range == 'pages') {
    final fp = goal['firstPage'];
    final lp = goal['lastPage'];
    firstPage = (fp is num ? fp.clamp(1, 604).toInt() : 1);
    lastPage = (lp is num ? lp.clamp(1, 604).toInt() : 604);
    if (lastPage < firstPage) lastPage = firstPage;
  } else {
    firstPage = 1;
    lastPage = 604;
  }
  bool inRange(String key) {
    final word = parseWordKey(key);
    final page = getWordPage(key);
    return word != null &&
        page != null &&
        page >= firstPage &&
        page <= lastPage &&
        (range != 'baqarah' || word.chapterId == 2) &&
        (range != 'amma' || word.chapterId >= 78);
  }

  List<Json> allItems = upcoming
      ? <Json>[]
      : _activities(sessions, manualSessions, now)
          .where((item) =>
              _ms(item['at']) >= anchorInstant.millisecondsSinceEpoch &&
              (goal['action'] == 'recite' ||
                  item['memorization'] == true) &&
              (item['source'] == 'manual'
                  ? goal['offPlatform'] != false
                  : goal['recitation'] != false))
          .map((item) => goal['action'] == 'recite'
              ? item
              : {...item, 'words': item['memoryWords']})
          .toList();
  if (goal['strict'] == true) {
    var next = _wordKeyAtOrdinal(
        (firstPage > 1 ? pageEndOrdinals[firstPage - 2] : 0) + 1);
    while (next != null && !inRange(next)) {
      next = getNextWordKey(next);
    }
    allItems = (allItems.toList()
          ..sort((a, b) => _ms(a['at']) - _ms(b['at'])))
        .map((item) {
          final accepted = <String>[];
          for (final key in (item['words'] as List).cast<String>()) {
            if (key == next && inRange(key)) {
              accepted.add(key);
              next = getNextWordKey(key);
            }
          }
          return {...item, 'words': accepted};
        })
        .toList();
  }
  int counted(Iterable<Json> items) {
    final coverage = _coverage(items
        .expand((item) => (item['words'] as List).cast<String>())
        .where(inRange));
    return unit == 'verses'
        ? coverage.completedVerseKeys.length
        : coverage.completedPages.length;
  }

  final value = counted(allItems.where((item) =>
      _ms(item['at']) >= periodStart.millisecondsSinceEpoch &&
      _ms(item['at']) < periodEnd.millisecondsSinceEpoch));
  return {
    'value': value,
    'target': target,
    'percent': [value / target * 100, 100].reduce((a, b) => a < b ? a : b),
    'complete': value >= target,
    'periodStart': localDayKey(periodStart),
    'periodEnd': localDayKey(periodEnd),
    'upcoming': upcoming,
    'unit': unit,
    'totalValue': counted(allItems),
  };
}

// ---- Merge rules (shared with the storage adapters) ---------------------------

/// Unsaved local work is evidence too. Reconcile it before comparing with disk.
Json mergeRecitationSessions(Json incoming, Json pending) {
  final newer =
      _ms(incoming['updatedAt']) >= _ms(pending['updatedAt']) ? incoming : pending;
  final segments = <String, Json>{
    for (final segment in (pending['segments'] as List).cast<Json>())
      segment['id'] as String: segment,
  };
  for (final raw in (incoming['segments'] as List).cast<Json>()) {
    final segment = raw;
    final previous = segments[segment['id']];
    if (previous == null) {
      segments[segment['id'] as String] = segment;
      continue;
    }
    final base = identical(newer, incoming) ? segment : previous;
    final endedAt = segment['endedAt'] != null && previous['endedAt'] != null
        ? DateTime.fromMillisecondsSinceEpoch(
                [_ms(segment['endedAt']), _ms(previous['endedAt'])]
                    .reduce((a, b) => a > b ? a : b),
                isUtc: true)
            .toIso8601String()
        : base['endedAt'];
    segments[segment['id'] as String] = {
      ...base,
      'endedAt': endedAt,
      'durationSeconds': [
        segment['durationSeconds'] as num,
        previous['durationSeconds'] as num
      ].reduce((a, b) => a > b ? a : b),
      'confirmedWordKeys': uniqueWords([
        ...(segment['confirmedWordKeys'] as List).cast<String>(),
        ...(previous['confirmedWordKeys'] as List).cast<String>(),
      ]),
      // A stale checkpoint cannot remove a hint or turn visible practice into
      // memory practice.
      'memorization':
          (segment['memorization'] as bool? ?? incoming['memorization'] as bool) &&
              (previous['memorization'] as bool? ??
                  pending['memorization'] as bool),
      'hintedWordKeys': uniqueWords([
        ...(segment['hintedWordKeys'] as List? ?? const <dynamic>[])
            .cast<String>(),
        ...(previous['hintedWordKeys'] as List? ?? const <dynamic>[])
            .cast<String>(),
      ]),
    };
  }
  final review = <String, Json>{
    for (final word in (pending['reviewWords'] as List).cast<Json>())
      word['key'] as String: word,
  };
  for (final raw in (incoming['reviewWords'] as List).cast<Json>()) {
    final word = raw;
    final previous = review[word['key']];
    if (previous == null) {
      review[word['key'] as String] = word;
      continue;
    }
    // Old mounted journals may have no flag timestamp. Their later checkpoint
    // time is not a new recognition event: keep the known identity of this flag.
    final knownFlagAt = word['flaggedAt'] ??
        previous['flaggedAt'] ??
        DateTime.fromMillisecondsSinceEpoch(
                [_ms(incoming['updatedAt']), _ms(pending['updatedAt'])]
                    .reduce((a, b) => a < b ? a : b),
                isUtc: true)
            .toIso8601String();
    final incomingWord =
        word['flaggedAt'] != null ? word : {...word, 'flaggedAt': knownFlagAt};
    final pendingWord = previous['flaggedAt'] != null
        ? previous
        : {...previous, 'flaggedAt': knownFlagAt};
    final flagAt = _ms(incomingWord['flaggedAt']);
    final previousFlagAt = _ms(pendingWord['flaggedAt']);
    if (flagAt != previousFlagAt) {
      review[word['key'] as String] =
          flagAt > previousFlagAt ? incomingWord : pendingWord;
      continue;
    }
    final choiceAt = _msOr1970(incomingWord['reviewUpdatedAt']);
    final previousChoiceAt = _msOr1970(pendingWord['reviewUpdatedAt']);
    final chosen = choiceAt > previousChoiceAt
        ? incomingWord
        : choiceAt < previousChoiceAt
            ? pendingWord
            : identical(newer, incoming)
                ? incomingWord
                : pendingWord;
    final resolution = [
      _msOr1970(incomingWord['resolvedAt']),
      _msOr1970(pendingWord['resolvedAt'])
    ].reduce((a, b) => a > b ? a : b);
    review[word['key'] as String] =
        resolution > (choiceAt > previousChoiceAt ? choiceAt : previousChoiceAt)
            ? {
                ...chosen,
                'resolvedAt': DateTime.fromMillisecondsSinceEpoch(resolution,
                        isUtc: true)
                    .toIso8601String()
              }
            : chosen;
  }
  final mergedSegments = segments.values.toList()
    ..sort((a, b) => _ms(a['startedAt']) - _ms(b['startedAt']));
  return {
    ...newer,
    'confirmedWordKeys': uniqueWords([
      ...(incoming['confirmedWordKeys'] as List).cast<String>(),
      ...(pending['confirmedWordKeys'] as List).cast<String>(),
    ]),
    'segments': mergedSegments,
    'durationSeconds': mergedSegments.fold<double>(
        0, (sum, s) => sum + (s['durationSeconds'] as num)),
    'reviewWords': review.values.toList(),
  };
}

int _msOr1970(Object? iso) =>
    iso == null ? 0 : DateTime.parse(iso as String).millisecondsSinceEpoch;

double _mathMin(num a, num b) => a < b ? a.toDouble() : b.toDouble();
double _mathMax(num a, num b) => a > b ? a.toDouble() : b.toDouble();

/// JSON deep copy (structuredClone equivalent).
Json jsonCopy(Json value) =>
    jsonDecode(jsonEncode(value)) as Json;

// ---- Session store (ports the web's RecitationSessionStore) -----------------

const recitationStoragePrefix = 'hifz-recitation-session-v1:';
const recitationActiveLeaseMs = 30000;

/// Minimal key/value storage surface — the web uses localStorage; the mobile
/// app backs this with one file per record.
abstract class SessionStorage {
  String? getItem(String key);
  void setItem(String key, String value);
  void removeItem(String key);
  String? key(int index);
  int get length;
}

class SessionStoreSnapshot {
  const SessionStoreSnapshot({
    required this.sessions,
    required this.ready,
    required this.storageError,
    required this.unsavedSessionIds,
  });
  final List<Json> sessions;
  final bool ready;
  final String? storageError;
  final List<String> unsavedSessionIds;
}

class _StoredRecord {
  const _StoredRecord(this.session, this.owner);
  final Json session;
  final String owner;
}

/// One record per session: saving a session cannot overwrite another writer's
/// history. Mirrors RecitationSessionStore in recitation-sessions.ts exactly.
class RecitationSessionStore {
  RecitationSessionStore(this._storage,
      {String owner = 'local', DateTime Function()? now})
      : _owner = owner,
        _now = now ?? DateTime.now;

  SessionStorage? _storage;
  String _owner;
  final DateTime Function() _now;
  final _memory = <String, Json>{};
  final _dirty = <String>{};
  final _deleted = <String>{};
  final _revisions = <String, String>{};
  final _listeners = <void Function()>{};
  SessionStoreSnapshot _snapshot = const SessionStoreSnapshot(
      sessions: [], ready: false, storageError: null, unsavedSessionIds: []);

  void configure(SessionStorage? storage, String owner) {
    if (!_snapshot.ready) {
      _storage = storage;
      _owner = owner;
    }
  }

  SessionStoreSnapshot getSnapshot() => _snapshot;
  Json? getSession(String id) {
    final session = _memory[id];
    return session == null ? null : jsonCopy(session);
  }

  void Function() subscribe(void Function() listener) {
    _listeners.add(listener);
    return () => _listeners.remove(listener);
  }

  void _publish([String? error]) {
    final unsavedSessionIds = _dirty.toList();
    final pendingError = unsavedSessionIds.isNotEmpty
        ? '${unsavedSessionIds.length} session${unsavedSessionIds.length == 1 ? ' remains' : 's remain'} in memory and still need${unsavedSessionIds.length == 1 ? 's' : ''} saving. Keep this page open and retry saving.'
        : null;
    _snapshot = SessionStoreSnapshot(
      sessions: _memory.values.toList()
        ..sort((a, b) => _msOr1970(b['updatedAt'])
            .compareTo(_msOr1970(a['updatedAt']))),
      ready: true,
      storageError: error ?? pendingError,
      unsavedSessionIds: unsavedSessionIds,
    );
    for (final listener in _listeners.toList()) {
      listener();
    }
  }

  _StoredRecord? _decode(String? raw) {
    if (raw == null) return null;
    try {
      final parsed = jsonDecode(raw);
      final session = validateRecitationSession(
          _object(parsed) && parsed.containsKey('session')
              ? parsed['session']
              : parsed);
      return session == null
          ? null
          : _StoredRecord(
              session,
              _object(parsed) && parsed['owner'] is String
                  ? parsed['owner'] as String
                  : '');
    } catch (_) {
      return null;
    }
  }

  Json? _tombstone(String? raw) {
    if (raw == null) return null;
    try {
      final parsed = jsonDecode(raw);
      return _object(parsed) &&
              parsed['version'] == 1 &&
              parsed['deleted'] == true &&
              _validId(parsed['id']) &&
              _validDate(parsed['deletedAt'])
          ? (parsed as Map).cast<String, dynamic>()
          : null;
    } catch (_) {
      return null;
    }
  }

  bool _liveForeign(_StoredRecord record) =>
      record.owner != _owner &&
      record.session['status'] == 'active' &&
      _now().millisecondsSinceEpoch -
              _msOr1970(record.session['updatedAt']) <
          recitationActiveLeaseMs;

  void refreshLeases() {
    var changed = false;
    for (final entry in _memory.entries) {
      final record = _decode(_revisions[entry.key]);
      if (entry.value['status'] == 'active' &&
          record != null &&
          record.owner != _owner &&
          !_liveForeign(record)) {
        _memory[entry.key] = recoverInterruptedSession(entry.value);
        changed = true;
      }
    }
    if (changed) _publish(_snapshot.storageError);
  }

  void initialize() {
    if (_snapshot.ready) return;
    var damaged = 0;
    try {
      final storage = _storage;
      if (storage == null) throw StateError('Storage unavailable');
      for (var index = 0; index < storage.length; index++) {
        final key = storage.key(index);
        if (key == null || !key.startsWith(recitationStoragePrefix)) {
          continue;
        }
        final raw = storage.getItem(key);
        final tombstone = _tombstone(raw);
        if (tombstone != null &&
            key == '$recitationStoragePrefix${tombstone['id']}') {
          _deleted.add(tombstone['id'] as String);
          continue;
        }
        final record = _decode(raw);
        if (record == null ||
            key != '$recitationStoragePrefix${record.session['id']}') {
          damaged++;
          continue;
        }
        final recovered = record.owner == _owner ||
                record.owner.isEmpty ||
                !_liveForeign(record)
            ? recoverInterruptedSession(record.session)
            : record.session;
        _memory[recovered['id'] as String] = recovered;
        _revisions[recovered['id'] as String] = raw!;
      }
      _publish(damaged > 0
          ? '$damaged damaged saved session${damaged == 1 ? ' was' : 's were'} skipped. Other sessions are available.'
          : null);
    } catch (_) {
      _publish(
          'Device storage is unavailable. Sessions remain in memory until you close this page.');
    }
  }

  bool saveSession(Json input) => _persistSession(input, false);
  bool restoreSession(Json input) => _persistSession(input, true);

  bool retryUnsavedSessions() {
    for (final id in _dirty.toList()) {
      final session = _memory[id];
      if (session != null) _persistSession(session, false);
    }
    return _dirty.isEmpty;
  }

  bool _persistSession(Json input, bool restoring) {
    initialize();
    var session = validateRecitationSession(input);
    if (session == null) {
      _publish(
          'This session could not be saved because some of its data is invalid.');
      return false;
    }
    final pending =
        _dirty.contains(session['id']) ? _memory[session['id']] : null;
    if (pending != null) {
      session = validateRecitationSession(
          mergeRecitationSessions(session, pending));
      if (session == null) {
        _publish(
            'The pending session could not be combined safely. Your unsaved work remains in memory.');
        return false;
      }
    }
    final id = session['id'] as String;
    if (!restoring && _deleted.contains(id)) {
      _publish(
          'This session was removed. Start a new session, or use Undo immediately after removing it.');
      return false;
    }
    String? error;
    try {
      final storage = _storage;
      if (storage == null) throw StateError('Storage unavailable');
      final currentRaw = storage.getItem('$recitationStoragePrefix$id');
      if (!restoring &&
          (_deleted.contains(id) || _tombstone(currentRaw)?['id'] == id)) {
        _memory.remove(id);
        _dirty.remove(id);
        _deleted.add(id);
        _publish(
            'This session was removed. Start a new session, or use Undo immediately after removing it.');
        return false;
      }
      final current = _decode(currentRaw);
      // A Reader journal may stay mounted while review choices change. Keep a
      // newer explicit choice when its older flag is checkpointed again.
      final currentReviews = <String, Json>{
        for (final word
            in (current?.session['reviewWords'] as List? ?? const [])
                .cast<Json>())
          word['key'] as String: word,
      };
      session['reviewWords'] =
          (session['reviewWords'] as List).cast<Json>().map((word) {
        final previous = currentReviews[word['key']];
        if (previous?['reviewUpdatedAt'] == null ||
            _msOr1970(previous!['reviewUpdatedAt']) <=
                _msOr1970(word['reviewUpdatedAt']) ||
            (word['flaggedAt'] != null &&
                _msOr1970(word['flaggedAt']) >
                    _msOr1970(
                        previous['flaggedAt'] ?? current!.session['updatedAt']))) {
          return word;
        }
        return {
          ...previous,
          if (word['resolvedAt'] != null &&
              _msOr1970(word['resolvedAt']) >
                  _msOr1970(previous['reviewUpdatedAt']))
            'resolvedAt': word['resolvedAt'],
        };
      }).toList();
      final incomingWords = <String>{
        ...(session['confirmedWordKeys'] as List).cast<String>()
      };
      final incomingSegments = <String, Json>{
        for (final segment in (session['segments'] as List).cast<Json>())
          segment['id'] as String: segment,
      };
      final losesEvidence = current != null &&
          (_msOr1970(session['updatedAt']) <
                  _msOr1970(current.session['updatedAt']) ||
              (current.session['confirmedWordKeys'] as List)
                  .cast<String>()
                  .any((key) => !incomingWords.contains(key)) ||
              (current.session['segments'] as List).cast<Json>().any((segment) {
                final incoming = incomingSegments[segment['id']];
                return incoming == null ||
                    (incoming['durationSeconds'] as num) <
                        (segment['durationSeconds'] as num) ||
                    (segment['confirmedWordKeys'] as List).cast<String>().any(
                        (key) => !(incoming['confirmedWordKeys'] as List)
                            .cast<String>()
                            .contains(key)) ||
                    (segment['hintedWordKeys'] as List? ?? const [])
                        .cast<String>()
                        .any((key) =>
                            !((incoming['hintedWordKeys'] as List?) ?? const [])
                                .cast<String>()
                                .contains(key)) ||
                    ((segment['memorization'] ??
                                current.session['memorization']) ==
                            false &&
                        (incoming['memorization'] ?? session!['memorization']) ==
                            true);
              }));
      // A hidden Reader in this very tab can retain an older journal. Ownership
      // alone does not make that journal current; confirmed evidence is
      // monotonic.
      if (losesEvidence) {
        _publish(
            'A newer version of this session is already saved. Reopen it to continue without losing progress.');
        return false;
      }
      if (current != null &&
          current.owner != _owner &&
          (_liveForeign(current) || currentRaw != _revisions[id])) {
        _publish(
            'This session changed or is recording in another tab. Stop it there and reopen it here. If that tab closed, retry after 30 seconds.');
        return false;
      }
      final raw = jsonEncode({'session': session, 'owner': _owner});
      storage.setItem('$recitationStoragePrefix$id', raw);
      _revisions[id] = raw;
      _dirty.remove(id);
    } catch (_) {
      _dirty.add(id);
      error =
          'Device storage is full or unavailable. This session remains in memory; free some space and try saving again.';
    }
    _deleted.remove(id);
    _memory[id] = session;
    _publish(error);
    return error == null;
  }

  bool removeSession(String id) {
    initialize();
    if (!_validId(id)) return false;
    String? error;
    try {
      final storage = _storage;
      if (storage == null) throw StateError('Storage unavailable');
      final record = _decode(storage.getItem('$recitationStoragePrefix$id'));
      if (record != null && _liveForeign(record)) {
        _publish(
            'This session is recording in another tab. Stop it there before removing it, or retry after 30 seconds if that tab closed.');
        return false;
      }
      // Replacing this single record is atomic: the session payload is
      // erased, while a content-free marker prevents stale Readers from
      // recreating it.
      storage.setItem(
          '$recitationStoragePrefix$id',
          jsonEncode({
            'version': 1,
            'id': id,
            'deleted': true,
            'deletedAt': _now().toUtc().toIso8601String(),
          }));
      _revisions.remove(id);
    } catch (_) {
      error =
          'The session could not be removed from device storage. Try again when storage is available.';
    }
    if (error == null) {
      _memory.remove(id);
      _dirty.remove(id);
      _deleted.add(id);
    }
    _publish(error);
    return error == null;
  }

  /// Reread only the changed record and retain unsaved local work. [key] is a
  /// full storage key, or null to rescan everything.
  void synchronize(String? key) {
    if (!_snapshot.ready ||
        (key != null && !key.startsWith(recitationStoragePrefix))) {
      return;
    }
    try {
      final storage = _storage;
      if (storage == null) return;
      var warning = _dirty.isNotEmpty ? _snapshot.storageError : null;
      final ids = key != null
          ? [key.substring(recitationStoragePrefix.length)]
          : [
              ..._memory.keys,
              for (var index = 0; index < storage.length; index++)
                if (storage.key(index)?.startsWith(recitationStoragePrefix) ??
                    false)
                  storage.key(index)!
                      .substring(recitationStoragePrefix.length),
            ];
      for (final id in ids.toSet()) {
        final raw = storage.getItem('$recitationStoragePrefix$id');
        final tombstone = _tombstone(raw);
        if (tombstone?['id'] == id) {
          _memory.remove(id);
          _revisions.remove(id);
          _dirty.remove(id);
          _deleted.add(id);
          continue;
        }
        if (_dirty.contains(id)) continue;
        final record = _decode(raw);
        if (raw != null &&
            (record == null || record.session['id'] != id)) {
          warning =
              'A damaged session update was skipped. Your other sessions are available.';
          continue;
        }
        if (record != null) {
          _memory[id] = record.owner != _owner && !_liveForeign(record)
              ? recoverInterruptedSession(record.session)
              : record.session;
          _revisions[id] = raw!;
          _deleted.remove(id);
        } else {
          if (_memory.containsKey(id) || _revisions.containsKey(id)) {
            _deleted.add(id);
          }
          _memory.remove(id);
          _revisions.remove(id);
        }
      }
      _publish(warning);
    } catch (_) {
      _publish(
          'Session changes from other tabs could not be read. Your current session remains available.');
    }
  }
}
