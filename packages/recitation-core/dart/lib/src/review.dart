/// Pure Dart port of `packages/recitation-core/src/review.ts`.
library;

import 'dart:convert';

import 'sessions.dart';

const _absent = Object();

List<Json> selectReviews(
    List<Json> items, String filter, String sort, [DateTime? now]) {
  final at = now ?? DateTime.now();
  bool due(Json item) {
    if (item['state'] != 'open') return false;
    final reviewAfter = item['reviewAfter'];
    if (reviewAfter == null) return true;
    // JS Date.parse yields NaN on invalid input; NaN <= x is false.
    final parsed = DateTime.tryParse(reviewAfter as String);
    return parsed != null &&
        parsed.millisecondsSinceEpoch <= at.millisecondsSinceEpoch;
  }
  final selected = items
      .where((item) =>
          filter == 'all' ||
          (filter == 'today' ? due(item) : item['state'] == filter))
      .toList();
  selected.sort((a, b) {
    if (sort == 'repeated') {
      final order = (b['occurrences'] as num).compareTo(a['occurrences'] as num);
      if (order != 0) return order;
    }
    // Date.parse of an invalid string is NaN, making the difference NaN (no
    // reorder); fall back to the key tiebreak in that case.
    final bTime = DateTime.tryParse(b['updatedAt'] as String);
    final aTime = DateTime.tryParse(a['updatedAt'] as String);
    final timeOrder =
        (bTime == null || aTime == null) ? 0 : bTime.compareTo(aTime);
    if (timeOrder != 0) return timeOrder;
    return (a['key'] as String).compareTo(b['key'] as String);
  });
  return selected;
}

Json? changeReview(Json session, String key, String action, [DateTime? now]) {
  final at = now ?? DateTime.now();
  final reviewWords = (session['reviewWords'] as List).cast<Json>();
  Json? before;
  for (final word in reviewWords) {
    if (word['key'] == key) before = word;
  }
  if (before == null || session['kind'] != 'recitation') return null;
  final stamp = at.toIso8601String();
  final after = Json.of(before);
  after['flaggedAt'] ??= session['updatedAt'];
  after['reviewUpdatedAt'] = stamp;
  if (action == 'dismiss' || action == 'reviewed' || action == 'reopen') {
    after.remove('resolvedAt');
    after.remove('dismissedAt');
    after.remove('reviewAfter');
    if (action == 'dismiss') {
      after['dismissedAt'] = stamp;
    } else if (action == 'reviewed') {
      after['resolvedAt'] = stamp;
    } else {
      after['flaggedAt'] = stamp;
    }
  } else if (action == 'today') {
    after.remove('reviewAfter');
  } else {
    // JS: new Date(y, m, d+N).toISOString() — local calendar midnight, UTC ISO.
    final local = at.toLocal();
    final due = DateTime(local.year, local.month,
        local.day + (action == 'week' ? 7 : 1));
    after['reviewAfter'] = due.toUtc().toIso8601String();
  }
  final updated = Json.of(session);
  updated['updatedAt'] = stamp;
  updated['reviewWords'] = reviewWords
      .map((word) => word['key'] == key
          ? after
          : (Json.of(word)..['flaggedAt'] ??= session['updatedAt']))
      .toList();
  return {
    'session': updated,
    'undo': {
      'sessionId': session['id'],
      'before': Json.of(before)..['flaggedAt'] ??= session['updatedAt'],
      'after': after,
    },
  };
}

/// Undo only the review choice it created, preserving any newer flag or match.
Json? undoReview(Json session, Json undo, [DateTime? now]) {
  final at = now ?? DateTime.now();
  final after = undo['after'] as Json;
  final before = undo['before'] as Json;
  final reviewWords = (session['reviewWords'] as List).cast<Json>();
  Json? current;
  for (final word in reviewWords) {
    if (word['key'] == after['key']) current = word;
  }
  var same = false;
  if (current != null) {
    final fields = <String>{...current.keys, ...after.keys};
    same = fields.every((field) =>
        (current!.containsKey(field) ? current[field] : _absent) ==
        (after.containsKey(field) ? after[field] : _absent));
  }
  if (session['id'] != undo['sessionId'] || !same) return null;
  final stamp = at.toIso8601String();
  final updated = Json.of(session);
  updated['updatedAt'] = stamp;
  updated['reviewWords'] = reviewWords
      .map((word) => word['key'] == before['key']
          ? (Json.of(before)..['reviewUpdatedAt'] = stamp)
          : word)
      .toList();
  return updated;
}

/// JSON.stringify is insertion-ordered; emit the shared progress stats in the
/// same key order as the TypeScript return statement.
Json _ordered(Json value, List<String> keys) {
  final result = Json();
  for (final key in keys) {
    if (value.containsKey(key)) result[key] = value[key];
  }
  for (final key in value.keys) {
    if (!result.containsKey(key)) result[key] = value[key];
  }
  return result;
}

/// JS numbers have no int/double split: JSON.stringify emits `0` for `0.0`.
Object? _jsNumbers(Object? value) {
  if (value is double && value == value.truncateToDouble() && value.isFinite) {
    return value.toInt();
  }
  if (value is Map) {
    return value.map((key, entry) => MapEntry(key, _jsNumbers(entry)));
  }
  if (value is List) return value.map(_jsNumbers).toList();
  return value;
}

String _csvCell(Object? value) {
  final text = '${_jsNumbers(value)}';
  // A downloaded spreadsheet must treat recognizer text as text, never a formula.
  final safe = RegExp(r'^\s*[=+\-@]').hasMatch(text) ? "'$text" : text;
  return '"${safe.replaceAll('"', '""')}"';
}

/// Export validated, portable local data only; microphone recordings are not
/// stored. Returns `{filename, mime, content}`.
Json createRecitationExport(
    List<Json> sessions, String format, [DateTime? now]) {
  final at = now ?? DateTime.now();
  final valid = sessions
      .map(validateRecitationSession)
      .whereType<Json>()
      .toList();
  final stem = 'quran-recitations-${localDayKey(at.toIso8601String())}';
  if (format == 'json') {
    return {
      'filename': '$stem.json',
      'mime': 'application/json;charset=utf-8',
      'content': const JsonEncoder.withIndent('  ').convert(_jsNumbers({
        'version': 1,
        'exportedAt': at.toIso8601String(),
        'sessions': valid,
        'progress': _ordered(
            getProgressStats(valid, const [], at), const [
          'confirmedWords', 'completedVerseKeys', 'coveredVerseKeys',
          'completedPages', 'recognizedWords', 'todayRecognizedWords',
          'memorizedVerseKeys', 'completionPercent', 'memorizationPercent',
          'durationSeconds', 'todayDurationSeconds', 'todayConfirmedWords',
          'currentStreak', 'longestStreak', 'activeDays', 'days',
          'sessionCount', 'reviewQueue',
        ]),
        'reviews': getReviewHistory(valid, at),
      })),
    };
  }
  final columns = [
    'session_id', 'kind', 'started_at', 'status', 'listening_seconds',
    'confirmed_words', 'word_key', 'suggestion', 'heard_text',
    'review_state', 'review_after',
  ];
  final rows = <List<Object?>>[columns];
  for (final session in valid) {
    final states = {
      for (final word in getReviewHistory([session], at))
        word['key']: word['state'],
    };
    final base = [
      session['id'],
      session['kind'],
      session['startedAt'],
      session['status'],
      session['durationSeconds'],
      (session['confirmedWordKeys'] as List).length,
    ];
    final reviewWords = (session['reviewWords'] as List).cast<Json>();
    if (reviewWords.isEmpty) rows.add([...base, '', '', '', '', '']);
    for (final word in reviewWords) {
      rows.add([
        ...base,
        word['key'],
        word['issueKind'] ?? word['reason'],
        word['heardText'] ?? '',
        session['kind'] == 'sample' ? 'sample' : states[word['key']] ?? 'open',
        word['reviewAfter'] ?? '',
      ]);
    }
  }
  return {
    'filename': '$stem.csv',
    'mime': 'text/csv;charset=utf-8',
    'content':
        '﻿${rows.map((row) => row.map(_csvCell).join(',')).join('\r\n')}\r\n',
  };
}
