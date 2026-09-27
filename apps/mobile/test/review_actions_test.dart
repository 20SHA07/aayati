import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/review/review_screen.dart';
import 'package:hifz_mobile/sessions/session_store.dart';
import 'package:recitation_core/recitation_core.dart';

class _MemoryStorage implements SessionStorage {
  final map = <String, String>{};
  @override
  String? getItem(String key) => map[key];
  @override
  void setItem(String key, String value) => map[key] = value;
  @override
  void removeItem(String key) => map.remove(key);
  @override
  String? key(int index) =>
      index < map.length ? (map.keys.toList()..sort())[index] : null;
  @override
  int get length => map.length;
}

Json _flaggedSession() => {
      'version': 1,
      'id': 's-1',
      'kind': 'recitation',
      'status': 'paused',
      'startedAt': '2026-09-10T08:00:00.000Z',
      'updatedAt': '2026-09-10T08:05:00.000Z',
      'endedAt': null,
      'durationSeconds': 300,
      'memorization': true,
      'startWordKey': '1:1:1',
      'resumeWordKey': '1:1:2',
      'confirmedWordKeys': ['1:1:1'],
      'reviewWords': [
        {
          'key': '1:1:2',
          'reason': 'uncertain',
          'issueKind': 'different',
          'heardText': 'اعلم',
          'flaggedAt': '2026-09-10T08:05:00.000Z',
        }
      ],
      'segments': [
        {
          'id': 's-1-seg',
          'startedAt': '2026-09-10T08:00:00.000Z',
          'endedAt': '2026-09-10T08:05:00.000Z',
          'durationSeconds': 300,
          'confirmedWordKeys': ['1:1:1'],
          'memorization': true,
        }
      ],
    };

void main() {
  test('review actions mutate the saved record and undo restores it', () {
    final store = SessionStore.withStorage(_MemoryStorage());
    store.saveSession(_flaggedSession());
    final now = DateTime(2026, 9, 12);
    final history = getReviewHistory(store.sessions, now);
    expect(history.single['key'], '1:1:2');
    expect(history.single['state'], 'open');

    // Schedule tomorrow: the word leaves today's queue.
    final update =
        changeReview(store.sessions.single, '1:1:2', 'tomorrow', now)!;
    store.saveSession(update['session'] as Json);
    expect(
        selectReviews(getReviewHistory(store.sessions, now), 'today',
                'recent', now)
            .where((item) => item['key'] == '1:1:2'),
        isEmpty);

    // Undo restores the open flag.
    final restored = undoReview(
        store.getSession('s-1')!, update['undo'] as Json, now)!;
    store.saveSession(restored);
    expect(
        selectReviews(getReviewHistory(store.sessions, now), 'today',
                'recent', now)
            .map((item) => item['key']),
        contains('1:1:2'));

    // Mark reviewed, then undo again.
    final mark = changeReview(store.getSession('s-1')!, '1:1:2', 'reviewed',
        now)!;
    store.saveSession(mark['session'] as Json);
    expect(getReviewHistory(store.sessions, now).single['state'], 'reviewed');
    store.saveSession(
        undoReview(store.getSession('s-1')!, mark['undo'] as Json, now)!);
    expect(getReviewHistory(store.sessions, now).single['state'], 'open');

    // Dismiss never grants credit and moves the flag out of the queue.
    final dismiss = changeReview(
        store.getSession('s-1')!, '1:1:2', 'dismiss', now)!;
    store.saveSession(dismiss['session'] as Json);
    final item = getReviewHistory(store.sessions, now).single;
    expect(item['state'], 'dismissed');
    expect(item['occurrences'], 1);
  });

  testWidgets('Review screen lists flagged words with actions and undo',
      (tester) async {
    final store = SessionStore.withStorage(_MemoryStorage());
    store.saveSession(_flaggedSession());
    await tester.pumpWidget(MaterialApp(home: ReviewScreen(store: store)));
    await tester.pumpAndSettle();
    expect(find.text('Words to review'), findsOneWidget);
    expect(find.textContaining('1 word to review today'), findsOneWidget);
    expect(find.text('Practice here'), findsOneWidget);
    expect(find.text('Mark reviewed'), findsOneWidget);

    await tester.tap(find.text('Mark reviewed'));
    await tester.pumpAndSettle();
    expect(find.text('Undo'), findsOneWidget);
    final item =
        getReviewHistory(store.sessions, DateTime.now()).single;
    expect(item['state'], 'reviewed');

    await tester.tap(find.text('Undo'));
    await tester.pumpAndSettle();
    expect(getReviewHistory(store.sessions, DateTime.now()).single['state'],
        'open');
  });
}
