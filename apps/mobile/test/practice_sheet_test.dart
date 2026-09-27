import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/practice/practice_sheet.dart';
import 'package:hifz_mobile/practice/spot_bag.dart';

SpotBagStore _bags() {
  final dir = Directory.systemTemp.createTempSync('practice_sheet_test');
  return SpotBagStore(File('${dir.path}/bags.json'));
}

/// Opens the sheet; [onResult] receives what the sheet popped.
Future<void> _open(WidgetTester tester,
    {required void Function(PracticeRequest?) onResult}) async {
  await tester.pumpWidget(MaterialApp(
    home: Builder(
      builder: (context) => Scaffold(
        body: ElevatedButton(
          onPressed: () async {
            onResult(await showPracticeSheet(
              context,
              chapterId: 112,
              verseId: 1,
              bags: _bags(),
              onListeningWord: (_) {},
            ));
          },
          child: const Text('open'),
        ),
      ),
    ),
  ));
  await tester.tap(find.text('open'));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('the sheet returns a practice request for a valid range',
      (tester) async {
    PracticeRequest? result;
    await _open(tester, onResult: (r) => result = r);
    expect(find.text('Practise from memory'), findsOneWidget);
    expect(find.text('Test me'), findsOneWidget);
    expect(find.text('Listen and repeat'), findsOneWidget);

    await tester.enterText(
        find.byWidgetPredicate(
            (w) => w is TextField && w.decoration?.labelText == 'To verse'),
        '4');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Practise from memory'));
    await tester.pumpAndSettle();
    expect(result, isNotNull);
    expect(result!.range,
        {'chapterId': 112, 'firstVerse': 1, 'lastVerse': 4});
    expect(result!.test, isFalse);
  });

  testWidgets('an inverted range disables the action buttons', (tester) async {
    PracticeRequest? result;
    await _open(tester, onResult: (r) => result = r);
    await tester.enterText(
        find.byWidgetPredicate((w) =>
            w is TextField &&
            (w.decoration?.labelText ?? '').startsWith('From verse')),
        '4');
    await tester.pumpAndSettle();
    expect(
        find.textContaining('Choose verses from 1 to 4'), findsOneWidget);
    final button = tester.widget<OutlinedButton>(
        find.ancestor(
            of: find.text('Practise from memory'),
            matching: find.byType(OutlinedButton)));
    expect(button.onPressed, isNull);
    expect(result, isNull);
  });
}
