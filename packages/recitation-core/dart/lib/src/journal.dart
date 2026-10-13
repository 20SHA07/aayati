// Dart port of packages/recitation-core/src/reader-session.ts
// (ReaderSessionJournal). Sessions are plain JSON maps identical to the web's
// RecitationSession shape; snapshots handed to recordFinal are the aligner's
// toJson() output. Wall-clock values arrive as ISO strings inside
// SessionClock so the journal stays deterministic under replay.
import 'dart:math';

import 'sessions.dart';

/// { iso: ISO-8601 wall clock, monotonicMs: monotonic milliseconds }.
class SessionClock {
  const SessionClock(this.iso, this.monotonicMs);
  final String iso;
  final double monotonicMs;
}

int _order(String a, String b) {
  final aa = a.split(':').map(int.parse).toList();
  final bb = b.split(':').map(int.parse).toList();
  return aa[0] != bb[0]
      ? aa[0] - bb[0]
      : aa[1] != bb[1]
          ? aa[1] - bb[1]
          : aa[2] - bb[2];
}

List<String> _union(List<Iterable<String>> groups) {
  final set = <String>{};
  for (final group in groups) {
    set.addAll(group);
  }
  return set.toList()..sort(_order);
}

/// ISO instant string, matching JS `new Date(ms).toISOString()` output.
String _isoUtc(int ms) =>
    DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true).toIso8601String();

/// Older sessions could advance beyond a skipped word. Preserve that
/// historical evidence, but make an explicit continuation start at the
/// earliest open gap.
String? getRecitationResumeWordKey(Json session) {
  final skipped = (session['reviewWords'] as List)
      .cast<Json>()
      .where((word) =>
          (word['reason'] == 'skipped' || word['issueKind'] != null) &&
          word['resolvedAt'] == null &&
          word['dismissedAt'] == null)
      .map((word) => word['key'] as String)
      .toList()
    ..sort(_order);
  final first = skipped.firstOrNull;
  final resume = session['resumeWordKey'] as String?;
  return first != null && (resume == null || _order(first, resume) < 0)
      ? first
      : resume;
}

/// Owns only confirmed session evidence and a monotonic listening clock.
/// Saving, microphone lifetime, and UI remain with the reader.
class ReaderSessionJournal {
  ReaderSessionJournal({String Function()? randomId})
      : _randomId = randomId ?? _defaultRandomId;

  static String _defaultRandomId() {
    final random = Random.secure();
    final bytes = List<int>.generate(16, (_) => random.nextInt(256));
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return 'seg-$hex';
  }

  Json? _session;
  double? _listeningSince;
  final String Function() _randomId;

  /// Replace the live record with a stored one (deep-copied) and normalize the
  /// resume position. Pass null to clear.
  void restore(Json? session) {
    _session = session == null ? null : jsonCopy(session);
    final current = _session;
    if (current != null) {
      current['resumeWordKey'] = getRecitationResumeWordKey(current);
    }
    _listeningSince = null;
  }

  Json? getSnapshot() => _session == null ? null : jsonCopy(_session!);

  bool get isListening => _listeningSince != null;

  /// Prepare a paused draft before the microphone starts (permission flow).
  Json? prepare(Json options, SessionClock clock) {
    _session = {
      'version': 1,
      'id': options['id'],
      'kind': options['kind'],
      'status': 'paused',
      'startedAt': clock.iso,
      'updatedAt': clock.iso,
      'endedAt': null,
      'durationSeconds': 0,
      'memorization': options['memorization'],
      'startWordKey': options['wordKey'],
      'resumeWordKey': options['wordKey'],
      'confirmedWordKeys': <String>[],
      'reviewWords': <Json>[],
      'segments': <Json>[],
    };
    _listeningSince = null;
    return getSnapshot();
  }

  /// A microphone activation: a fresh session, or a new segment appended to
  /// the restored/kept session when options.resume is true.
  Json? begin(Json options, SessionClock clock) {
    final previous =
        options['resume'] == true && _session?['kind'] == options['kind']
            ? _session
            : null;
    if (previous != null) {
      _session = {
        ...previous,
        'status': 'active',
        'updatedAt': clock.iso,
        'endedAt': null,
        'resumeWordKey': getRecitationResumeWordKey(
            {...previous, 'resumeWordKey': options['wordKey']}),
      };
    } else {
      _session = {
        'version': 1,
        'id': options['sessionId'],
        'kind': options['kind'],
        'status': 'active',
        'startedAt': clock.iso,
        'updatedAt': clock.iso,
        'endedAt': null,
        'durationSeconds': 0,
        'memorization': options['memorization'],
        'startWordKey': options['wordKey'],
        'resumeWordKey': options['wordKey'],
        'confirmedWordKeys': <String>[],
        'reviewWords': <Json>[],
        'segments': <Json>[],
      };
    }
    (_session!['segments'] as List).add({
      'id': options['segmentId'],
      'startedAt': clock.iso,
      'endedAt': null,
      'durationSeconds': 0,
      'confirmedWordKeys': <String>[],
      'memorization': options['memorization'],
      'hintedWordKeys': _union([
        (options['hintedWordKeys'] as List? ?? const [])
            .cast<String>()
            .where((key) => parseWordKey(key) != null)
      ]),
    });
    _listeningSince = clock.monotonicMs;
    return getSnapshot();
  }

  /// Set the detected starting place before the first confirmed phrase. This
  /// preserves the listening clock and any hints already shown. A final
  /// drained after Stop may locate an empty session without restarting its
  /// clock.
  Json? locateStart(String wordKey, SessionClock clock) {
    final current = _session;
    if (parseWordKey(wordKey) == null ||
        current == null ||
        current['kind'] != 'recitation' ||
        (current['segments'] as List).isEmpty ||
        (current['confirmedWordKeys'] as List).isNotEmpty ||
        (current['reviewWords'] as List).isNotEmpty ||
        (current['segments'] as List).any((segment) =>
            ((segment as Json)['confirmedWordKeys'] as List).isNotEmpty)) {
      return null;
    }
    current['startWordKey'] = wordKey;
    current['resumeWordKey'] = wordKey;
    current['updatedAt'] = clock.iso;
    return _listeningSince != null
        ? checkpoint(current['status'] as String, clock)
        : getSnapshot();
  }

  /// Revealing a word never earns unaided-memory credit in this activation.
  Json? recordHints(List<String> keys) {
    final segments = _session?['segments'] as List?;
    if (segments != null && segments.isNotEmpty && _listeningSince != null) {
      final segment = segments.last as Json;
      segment['hintedWordKeys'] = _union([
        (segment['hintedWordKeys'] as List? ?? const []).cast<String>(),
        keys.where((key) => parseWordKey(key) != null),
      ]);
    }
    return getSnapshot();
  }

  /// Call only for a final transcript. Never pass tentative UI matches.
  /// [snapshot] is the aligner's AlignmentSnapshot.toJson().
  Json? recordFinal(Json snapshot, SessionClock clock,
      {bool detectMistakes = true}) {
    if (_listeningSince != null) checkpoint('active', clock);
    final current = _session;
    final segments = current?['segments'] as List?;
    if (current == null || segments == null || segments.isEmpty) {
      return getSnapshot();
    }
    final segment = segments.last as Json;
    // A blocker is not evidence for the words recognized beyond it. The
    // aligner already enforces this; retain the same boundary at the durable
    // save layer.
    // In continue-past-issues mode the words past an issue were genuinely
    // heard, so the issue is informational and bounds nothing.
    final continues = snapshot['continuesPastIssues'] == true;
    final issue = snapshot['issue'] as Json?;
    final issues = (snapshot['issues'] as List?)?.cast<Json>() ??
        (issue != null ? [issue] : const <Json>[]);
    final blockers = <String>[
      if (snapshot['blockedWordKey'] is String)
        snapshot['blockedWordKey'] as String,
      if (issue?['wordKey'] is String) issue!['wordKey'] as String,
    ]..sort(_order);
    final blocked = continues ? null : (blockers.isEmpty ? null : blockers.first);
    final matched = (snapshot['matchedWordKeys'] as List)
        .cast<String>()
        .where((key) => blocked == null || _order(key, blocked) < 0)
        .toList();
    current['confirmedWordKeys'] =
        _union([(current['confirmedWordKeys'] as List).cast<String>(), matched]);
    segment['confirmedWordKeys'] = _union(
        [(segment['confirmedWordKeys'] as List).cast<String>(), matched]);
    final review = <String, Json>{
      for (final word in (current['reviewWords'] as List).cast<Json>())
        word['key'] as String: {...word},
    };
    for (final key in matched) {
      final previous = review[key];
      if (previous != null && previous['resolvedAt'] == null) {
        review[key] = {...previous, 'resolvedAt': clock.iso};
      }
    }
    void flag(String key, String reason, [Json? issue]) {
      if (!detectMistakes || matched.contains(key)) return;
      final previous = review[key];
      final detail = issue != null
          ? {
              'issueKind': issue['kind'],
              'heardText': (issue['heardText'] as String)
                  .substring(0, min(500, (issue['heardText'] as String).length)),
            }
          : const <String, dynamic>{};
      if (previous != null &&
          previous['resolvedAt'] == null &&
          previous['dismissedAt'] == null) {
        review[key] = {
          ...previous,
          if (reason == 'skipped') 'reason': 'skipped',
          ...detail,
        };
        return;
      }
      review[key] = {
        'key': key,
        'reason': reason,
        'flaggedAt': clock.iso,
        ...detail,
      };
    }

    // Older snapshots expose only a generic skipped blocker. New snapshots
    // carry a precise transcript difference; do not relabel an added or
    // different word as skipped because of that compatibility field.
    final issueKeys = issues.map((item) => item['wordKey']).toSet();
    for (final key in (snapshot['skippedWordKeys'] as List).cast<String>()) {
      if (!issueKeys.contains(key)) flag(key, 'skipped');
    }
    if (snapshot['blockedWordKey'] is String &&
        !issueKeys.contains(snapshot['blockedWordKey'])) {
      flag(snapshot['blockedWordKey'] as String, 'skipped');
    }
    for (final item in issues) {
      flag(item['wordKey'] as String,
          item['kind'] == 'skipped' ? 'skipped' : 'uncertain', item);
    }
    // A final that matched a phrase but could not identify its next word
    // leaves that exact forward position for review. Unrelated speech flags
    // nothing.
    if ((snapshot['ignoredTokenCount'] as num) > 0 &&
        matched.isNotEmpty &&
        snapshot['nextWordKey'] is String) {
      flag(snapshot['nextWordKey'] as String, 'uncertain');
    }
    current['reviewWords'] = review.values.toList()
      ..sort((a, b) => _order(a['key'] as String, b['key'] as String));
    if (blocked != null) {
      current['resumeWordKey'] = blocked;
    } else if (matched.isNotEmpty) {
      final confirmed = (snapshot['confirmedWordKeys'] as List).cast<String>();
      final lastForward = confirmed.isEmpty ? null : confirmed.last;
      current['resumeWordKey'] = snapshot['nextWordKey'] ??
          (lastForward != null
              ? getNextWordKey(lastForward)
              : current['resumeWordKey']);
    }
    // Continue mode already resumed at the next expected word; flagging a
    // skipped word for review must not pull the reader back to it.
    if (!continues) {
      current['resumeWordKey'] = getRecitationResumeWordKey(current);
    }
    return checkpoint(current['status'] as String, clock);
  }

  /// Diacritic suggestions attach to words the transcript already confirmed:
  /// the skeleton was heard correctly but the reported vowels disagreed.
  /// These flags never block progression, never silence memory credit, and
  /// resolve when the same word is heard again with agreeing or absent
  /// marks. An open transcript flag (skipped/uncertain) keeps its stronger
  /// reason.
  Json? recordTashkeel(List<Json> reports, SessionClock clock) {
    final current = _session;
    if (current == null || (current['segments'] as List).isEmpty) {
      return getSnapshot();
    }
    final review = <String, Json>{
      for (final word in (current['reviewWords'] as List).cast<Json>())
        word['key'] as String: {...word},
    };
    for (final report in reports) {
      final key = report['key'];
      if (key is! String || parseWordKey(key) == null) continue;
      final previous = review[key];
      final open = previous != null &&
          previous['resolvedAt'] == null &&
          previous['dismissedAt'] == null;
      if (report['correct'] == true) {
        if (open && previous['reason'] == 'tashkeel') {
          review[key] = {...previous, 'resolvedAt': clock.iso};
        }
        continue;
      }
      if (open && previous['reason'] != 'tashkeel') continue;
      final heardText = (report['heardText'] as String? ?? '');
      final sliced =
          heardText.substring(0, min(500, heardText.length));
      review[key] = open
          ? {...previous, 'heardText': sliced}
          : {
              'key': key,
              'reason': 'tashkeel',
              'flaggedAt': clock.iso,
              'heardText': sliced,
            };
    }
    current['reviewWords'] = review.values.toList()
      ..sort((a, b) => _order(a['key'] as String, b['key'] as String));
    return checkpoint(current['status'] as String, clock);
  }

  /// Persist a status checkpoint: accrues monotonic listening time (splitting
  /// at local midnight) and stamps updatedAt/endedAt.
  Json? checkpoint(String status, SessionClock clock) {
    final current = _session;
    if (current == null) return null;
    final segments = current['segments'] as List;
    final last = segments.isEmpty ? null : segments.last as Json;
    if (last != null && _listeningSince != null) {
      var segment = last;
      // Split a continuous activation at local midnight. Monotonic elapsed
      // time prevents clock changes or paused wall time from inflating
      // durations.
      var remainingMs =
          (clock.monotonicMs - _listeningSince!).clamp(0.0, double.infinity);
      var nextMidnight = _nextLocalMidnight(segment['startedAt'] as String);
      var untilMidnight =
          nextMidnight - _msOf(segment['startedAt'] as String);
      while (untilMidnight > 0 && remainingMs >= untilMidnight) {
        segment['durationSeconds'] = [
          segment['durationSeconds'] as num,
          (untilMidnight / 1000).floor()
        ].reduce((a, b) => a > b ? a : b);
        segment['endedAt'] = _isoUtc(nextMidnight);
        _listeningSince = _listeningSince! + untilMidnight;
        remainingMs -= untilMidnight;
        final next = <String, dynamic>{
          'id': _randomId(),
          'startedAt': _isoUtc(nextMidnight),
          'endedAt': null,
          'durationSeconds': 0,
          'confirmedWordKeys': <String>[],
          'memorization':
              segment['memorization'] ?? current['memorization'],
          'hintedWordKeys': [
            ...(segment['hintedWordKeys'] as List? ?? const [])
          ],
        };
        segments.add(next);
        segment = next;
        nextMidnight = _nextLocalMidnight(segment['startedAt'] as String);
        untilMidnight = nextMidnight - _msOf(segment['startedAt'] as String);
      }
      segment['durationSeconds'] = [
        segment['durationSeconds'] as num,
        ((clock.monotonicMs - _listeningSince!).clamp(0.0, double.infinity) /
                1000)
            .floor()
      ].reduce((a, b) => a > b ? a : b);
      if (status != 'active') {
        segment['endedAt'] = clock.iso;
        _listeningSince = null;
      }
    }
    current['status'] = status;
    current['updatedAt'] = clock.iso;
    current['durationSeconds'] = segments.fold<double>(
        0, (sum, item) => sum + ((item as Json)['durationSeconds'] as num));
    current['endedAt'] = status == 'completed' ? clock.iso : null;
    return getSnapshot();
  }

  /// The local midnight strictly after the local day containing [iso].
  static int _nextLocalMidnight(String iso) {
    final local = DateTime.parse(iso).toLocal();
    return DateTime(local.year, local.month, local.day + 1)
        .millisecondsSinceEpoch;
  }

  static int _msOf(String iso) =>
      DateTime.parse(iso).millisecondsSinceEpoch;
}
