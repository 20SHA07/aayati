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
    // Top bar shows the place; the bottom bar has the mic control.
    expect(find.textContaining('Page 1'), findsOneWidget);
    expect(find.byTooltip('Start recitation'), findsOneWidget);
    await tester.pump();
  });
}
