import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/prefs.dart';
import 'package:hifz_mobile/screens/reader_screen.dart';

void main() {
  testWidgets('reader screen renders mushaf scaffold', (tester) async {
    final prefs = AppPrefs.at(
        File('${Directory.systemTemp.createTempSync().path}/prefs.json'));
    await tester.pumpWidget(
        MaterialApp(home: ReaderScreen(prefs: prefs)));
    expect(find.byType(ReaderScreen), findsOneWidget);
    // Bottom bar: page indicator and mic control are present.
    expect(find.text('Page 1'), findsOneWidget);
    await tester.pump();
  });
}
