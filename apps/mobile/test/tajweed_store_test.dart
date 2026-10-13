// Tests for TajweedStore: validation on load, bag draw/refill/persist and
// score recording, using a temp file via the .at(File) seam.
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/tajweed/tajweed_store.dart';
import 'package:recitation_core/recitation_core.dart';

void main() {
  late Directory dir;
  late File file;

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('tajweed-store-test');
    file = File('${dir.path}/tajweed.json');
  });
  tearDown(() async => dir.delete(recursive: true));

  const scope = {'family': 'all', 'chapterId': 1};
  final candidates =
      tajweedQuestionCandidates({'1:1:1': '[ham_wasl:ٱ]x'}, scope);

  test('starts empty on a missing or damaged file', () {
    final store = TajweedStore.at(file);
    expect(store.scores, isEmpty);
    expect(store.last, isNull);
    file.writeAsStringSync('{oops');
    expect(TajweedStore.at(file).scores, isEmpty);
  });

  test('draw consumes the persisted bag and refills once empty', () {
    final store = TajweedStore.at(file);
    final seen = <String>{};
    for (var i = 0; i < candidates.length; i++) {
      final id = store.drawQuestion(scope, candidates,
          random: Random(7));
      expect(id, isNotNull);
      seen.add(id!);
    }
    expect(seen.length, candidates.length);
    // A fresh store instance sees the persisted remainder and last scope.
    final reloaded = TajweedStore.at(file);
    expect(reloaded.last, scope);
    final again = reloaded.drawQuestion(scope, candidates);
    expect(again, isNotNull);
    expect(candidates, contains(again));
  });

  test('restoreQuestion returns an id to the front of the bag', () {
    final store = TajweedStore.at(file);
    final id = store.drawQuestion(scope, candidates)!;
    store.restoreQuestion(scope, id);
    expect(TajweedStore.at(file).drawQuestion(scope, candidates), id);
  });

  test('draw returns null for an empty candidate list', () {
    final store = TajweedStore.at(file);
    expect(store.drawQuestion(scope, const []), isNull);
    expect(file.existsSync(), isFalse);
  });

  test('recordScore persists per-rule counts', () {
    final store = TajweedStore.at(file);
    store.recordScore('qalaqah', true);
    store.recordScore('qalaqah', false);
    final reloaded = TajweedStore.at(file);
    expect(reloaded.scores['qalaqah']['asked'], 2);
    expect(reloaded.scores['qalaqah']['correct'], 1);
    expect(tajweedAccuracy(reloaded.scores, 'articulation'),
        {'asked': 2, 'correct': 1});
  });

  test('damaged sections of the blob fall back independently', () {
    file.writeAsStringSync(jsonEncode({
      'version': 1,
      'scores': {
        'qalaqah': {'asked': 2, 'correct': 1, 'updatedAt': 'x'},
        'bad': 'oops',
      },
      'bags': {
        'all:1': ['identify:1:1:1:0'],
        'all:2': ['nonsense'],
      },
      'last': {'family': 'nope', 'chapterId': null},
    }));
    final store = TajweedStore.at(file);
    expect(store.scores, isEmpty, reason: 'one bad entry invalidates scores');
    expect(store.last, isNull);
    // The malformed bag is dropped; the valid one survives.
    expect(
        store.drawQuestion(
            {'family': 'all', 'chapterId': 1}, const ['identify:1:1:1:0']),
        'identify:1:1:1:0');
    expect(store.drawQuestion({'family': 'all', 'chapterId': 2}, const []),
        isNull);
  });

  group('guided drill section', () {
    final drillCandidates =
        tajweedDrillCandidates({'1:1:1': '[ham_wasl:ٱ]x'}, scope);

    test('an older file without a drill section loads as empty', () {
      file.writeAsStringSync(jsonEncode({
        'version': 1,
        'scores': {
          'qalaqah': {'asked': 1, 'correct': 1, 'updatedAt': 'x'},
        },
        'bags': {},
        'last': null,
      }));
      final store = TajweedStore.at(file);
      expect(store.drillScores, isEmpty);
      expect(store.scores['qalaqah']['asked'], 1, reason: 'quiz state untouched');
    });

    test('drawDrillWord consumes, refill tops up and append re-queues at the end', () {
      final store = TajweedStore.at(file);
      expect(drillCandidates, ['1:1:1']);
      final first = store.drawDrillWord(scope, drillCandidates, random: Random(3));
      expect(first, '1:1:1');
      // "Again" re-appends the drawn word at the end of the persisted bag.
      store.appendDrillWord(scope, first!);
      expect(store.drawDrillWord(scope, drillCandidates), first,
          reason: 'the re-queued word is next once the bag emptied');
      // A cancelled draw restores to the front; a restore of an already
      // queued key does not duplicate it.
      final second = store.drawDrillWord(scope, drillCandidates)!;
      store.restoreDrillWord(scope, second);
      store.restoreDrillWord(scope, second);
      expect(store.drawDrillWord(scope, drillCandidates), second);
    });

    test('recordDrillScore persists separately from quiz scores', () {
      final store = TajweedStore.at(file);
      store.recordScore('madda_normal', true);
      store.recordDrillScore('madda_normal', false);
      final reloaded = TajweedStore.at(file);
      expect(reloaded.scores['madda_normal']['correct'], 1);
      expect(reloaded.drillScores['madda_normal']['asked'], 1);
      expect(reloaded.drillScores['madda_normal']['correct'], 0);
    });
  });
}
