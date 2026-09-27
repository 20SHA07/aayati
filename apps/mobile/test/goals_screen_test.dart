import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/goals/goals_store.dart';
import 'package:hifz_mobile/screens/goals_screen.dart';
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

/// One memorization session covering 1:1 (4 words — a complete verse).
Json _session() => {
      'version': 1,
      'id': 's-1',
      'kind': 'recitation',
      'status': 'completed',
      'startedAt': DateTime.now().toIso8601String(),
      'updatedAt': DateTime.now().toIso8601String(),
      'endedAt': DateTime.now().toIso8601String(),
      'durationSeconds': 60,
      'memorization': true,
      'startWordKey': '1:1:1',
      'resumeWordKey': '1:1:4',
      'confirmedWordKeys': ['1:1:1', '1:1:2', '1:1:3', '1:1:4'],
      'reviewWords': <Json>[],
      'segments': [
        {
          'id': 's-1-seg',
          'startedAt': DateTime.now().toIso8601String(),
          'endedAt': DateTime.now().toIso8601String(),
          'durationSeconds': 60,
          'confirmedWordKeys': ['1:1:1', '1:1:2', '1:1:3', '1:1:4'],
          'memorization': true,
        }
      ],
    };

void main() {
  testWidgets('Goals screen shows shared progress accounting and creates a '
      'goal', (tester) async {
    final dir = Directory.systemTemp.createTempSync('goals_test');
    final goals = GoalsStore.at(File('${dir.path}/goals.json'));
    final sessions = SessionStore.withStorage(_MemoryStorage());
    sessions.saveSession(_session());
    goals.add({
      'id': 'g-1',
      'name': 'Daily verse',
      'action': 'memorize',
      'pages': 1,
      'frequency': 1,
      'unit': 'verses',
      'interval': 'day',
      'range': 'quran',
      'startAt': DateTime.now()
          .subtract(const Duration(hours: 1))
          .toIso8601String(),
      'strict': false,
      'recitation': true,
      'offPlatform': false,
    });

    await tester.pumpWidget(MaterialApp(
        home: GoalsScreen(goals: goals, sessions: sessions)));
    await tester.pumpAndSettle();
    expect(find.text('Goals'), findsOneWidget);
    expect(find.text('Daily verse'), findsOneWidget);
    // The memorization session completed verse 1:1 → 1/1 verses this period.
    expect(find.textContaining('verses this period'), findsOneWidget);

    // Create a second goal through the dialog.
    await tester.tap(find.text('New goal'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.byWidgetPredicate(
            (w) => w is TextField && w.decoration?.labelText == 'Intention'),
        'Review Baqarah');
    await tester.pumpAndSettle();
    expect(find.text('Create'), findsOneWidget);
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();
    expect(goals.goals.length, 2);
    expect(goals.goals.last['name'], 'Review Baqarah');
    expect(find.text('Review Baqarah'), findsOneWidget);
  });
}
