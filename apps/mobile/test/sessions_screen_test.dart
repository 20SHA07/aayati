import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/screens/sessions_screen.dart';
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

Json _session(String id) => {
      'version': 1,
      'id': id,
      'kind': 'recitation',
      'status': 'paused',
      'startedAt': '2026-09-10T08:00:00.000Z',
      'updatedAt': '2026-09-10T08:05:00.000Z',
      'endedAt': null,
      'durationSeconds': 300,
      'memorization': true,
      'startWordKey': '1:1:1',
      'resumeWordKey': '1:3:1',
      'confirmedWordKeys': ['1:1:1', '1:1:2', '1:1:3', '1:1:4'],
      'reviewWords': <Json>[],
      'segments': [
        {
          'id': '$id-seg',
          'startedAt': '2026-09-10T08:00:00.000Z',
          'endedAt': '2026-09-10T08:05:00.000Z',
          'durationSeconds': 300,
          'confirmedWordKeys': ['1:1:1', '1:1:2', '1:1:3', '1:1:4'],
          'memorization': true,
        }
      ],
    };

void main() {
  testWidgets('Sessions screen lists records with progress header',
      (tester) async {
    final store = SessionStore.withStorage(_MemoryStorage());
    store.saveSession(_session('s-1'));
    await tester.pumpWidget(MaterialApp(
      home: SessionsScreen(store: store),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Sessions'), findsOneWidget);
    expect(find.textContaining('1:1:1'), findsWidgets);
    expect(find.text('Resume'), findsOneWidget);
    expect(find.text('unique words'), findsOneWidget);
    // Progress header shows 4 unique confirmed words.
    expect(find.text('4'), findsWidgets);
  });
}
