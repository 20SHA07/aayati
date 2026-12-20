import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/prefs.dart';
import 'package:hifz_mobile/screens/verse_sheet.dart';

void main() {
  testWidgets('shows a verse word by word and moves to the next', (tester) async {
    await tester.binding.setSurfaceSize(const Size(400, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: VerseSheet(
          prefs: AppPrefs.at(File('build/verse_sheet_prefs.json')),
          chapterId: 1,
          verseId: 2,
          onRecite: (_) {},
          onSelectVerse: (_, _) {},
        ),
      ),
    ));
    // The bundled files load on real I/O, which the fake clock does not drive.
    Future<void> settle() async {
      for (var i = 0; i < 6; i++) {
        await tester.runAsync(
            () => Future<void>.delayed(const Duration(milliseconds: 250)));
        await tester.pump();
      }
    }

    await settle();
    expect(find.text('Al-Fatihah · Ayah 2'), findsOneWidget);
    expect(find.text('All praises and thanks'), findsOneWidget);
    expect(find.text('of the universe'), findsOneWidget);

    await tester.tap(find.text('Next'));
    await settle();
    expect(find.text('Al-Fatihah · Ayah 3'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
