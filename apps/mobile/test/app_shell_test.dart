// Milestone-3 tests: home derivations (ayah-of-day determinism), unified
// prefs persistence, memorization marks, manual-session validation, settings
// toggles, and navigation-shell smoke.
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:recitation_core/recitation_core.dart';

import 'package:hifz_mobile/goals/goals_store.dart';
import 'package:hifz_mobile/main.dart';
import 'package:hifz_mobile/memorization/memorization_store.dart';
import 'package:hifz_mobile/prefs.dart';
import 'package:hifz_mobile/screens/home_screen.dart';
import 'package:hifz_mobile/sessions/session_store.dart';
import 'package:hifz_mobile/stores/manual_sessions.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ayah of the day', () {
    test('is deterministic per local date and a valid c:v reference', () {
      final now = DateTime(2026, 9, 27, 12, 30);
      expect(ayahOfDayKey(now), ayahOfDayKey(DateTime(2026, 9, 27, 23, 59)));
      expect(ayahOfDayKey(now),
          isNot(ayahOfDayKey(DateTime(2026, 9, 28, 0, 1))));
      expect(verseOrdinal(ayahOfDayKey(now)), isNotNull);
    });
  });

  group('AppPrefs (prefs.json)', () {
    test('toggles and enums persist across reopen', () async {
      final file =
          File('${Directory.systemTemp.createTempSync().path}/prefs.json');
      final prefs = AppPrefs.at(file);
      prefs.theme = AppTheme.dark;
      prefs.tajweedColors = true;
      prefs.rawMicrophone = true;
      prefs.hiddenVerses = false;
      prefs.listeningSpeed = 1.25;
      prefs.language = 'العربية';
      prefs.save();

      final reloaded = AppPrefs.at(file);
      await reloaded.load();
      expect(reloaded.theme, AppTheme.dark);
      expect(reloaded.tajweedColors, isTrue);
      expect(reloaded.rawMicrophone, isTrue);
      expect(reloaded.hiddenVerses, isFalse);
      expect(reloaded.listeningSpeed, 1.25);
      expect(reloaded.language, 'العربية');
    });

    test('a missing or damaged file keeps the web defaults', () async {
      final file =
          File('${Directory.systemTemp.createTempSync().path}/prefs.json');
      file.writeAsStringSync('{not json');
      final prefs = AppPrefs.at(file);
      await prefs.load();
      expect(prefs.theme, AppTheme.auto);
      expect(prefs.hiddenVerses, isTrue);
      expect(prefs.autoFindStart, isTrue);
    });
  });

  group('MemorizationStore', () {
    test('marks persist, clamp to the verse total, and feed the %', () {
      final file = File(
          '${Directory.systemTemp.createTempSync().path}/memorization.json');
      final store = MemorizationStore.at(file);
      store.setMark('Chapter (114)', 1, 7, total: 7);
      // Clamped to the caller-supplied chapter total.
      store.setMark('Chapter (114)', 2, 9999, total: 286);
      expect(store.markFor('Chapter (114)', 1), 7);
      expect(store.markFor('Chapter (114)', 2), 286);
      expect(store.memorizationPercent, closeTo((7 + 286) / 6236 * 100, 1e-9));

      final reopened = MemorizationStore.at(file);
      expect(reopened.markFor('Chapter (114)', 1), 7);
    });
  });

  group('ManualSessionStore', () {
    test('shared validation rejects future dates and bad ranges', () {
      final file = File(
          '${Directory.systemTemp.createTempSync().path}/manual.json');
      final store = ManualSessionStore.at(file);
      Json base() => {
            'id': 'manual-x',
            'duration': 10,
            'startVerse': '1:1',
            'endVerse': '1:7',
            'startedAt': '2000-01-01T00:00:00.000',
            'memory': false,
          };
      expect(store.add(base()), isTrue);
      // Future date rejected.
      final future = base()
        ..['id'] = 'manual-future'
        ..['startedAt'] = DateTime.now()
            .add(const Duration(days: 1))
            .toIso8601String();
      expect(store.add(future), isFalse);
      // Duration above 1440 min rejected.
      final long = base()
        ..['id'] = 'manual-long'
        ..['duration'] = 2000;
      expect(store.add(long), isFalse);
      // Inverted range rejected.
      final inverted = base()
        ..['id'] = 'manual-inv'
        ..['startVerse'] = '1:7'
        ..['endVerse'] = '1:1';
      expect(store.add(inverted), isFalse);
      expect(store.sessions.length, 1);

      // Undo path: remove + restore round-trips the record.
      final removed = store.remove('manual-x');
      expect(removed, isNotNull);
      expect(store.sessions, isEmpty);
      store.restore(removed!);
      expect(store.sessions.length, 1);
    });
  });

  testWidgets('navigation shell renders the five tabs', (tester) async {
    // path_provider is used by the singleton stores — point it at a temp dir.
    final dir = Directory.systemTemp.createTempSync();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
      const MethodChannel('plugins.flutter.io/path_provider'),
      (call) async => switch (call.method) {
        'getApplicationDocumentsDirectory' ||
        'getTemporaryDirectory' =>
          dir.path,
        _ => dir.path,
      },
    );
    // The singleton stores do real file I/O, which only runs outside the
    // fake-async zone — open them first so the widget sees cached instances.
    await tester.runAsync(() async {
      await AppPrefs.open();
      await SessionStore.open();
      await GoalsStore.open();
      await ManualSessionStore.open();
      await MemorizationStore.open();
    });
    await tester.pumpWidget(const HifzApp());
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(find.text('Home'), findsWidgets);
    expect(find.text('Goals'), findsWidgets);
    expect(find.text('Memorize'), findsOneWidget);
    expect(find.text('Activity'), findsOneWidget);
    expect(find.text('Sessions'), findsOneWidget);
  });
}
