import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/mushaf/page_model.dart';
import 'package:hifz_mobile/mushaf/page_view.dart';

const _assets = '../../packages/quran-data/assets';

MushafPage _load(int page) => MushafPage.parse(
    File('$_assets/quran-pages-v1/$page.json').readAsStringSync(), page);

void main() {
  group('MushafPage model', () {
    test('page 1 parses: 2 lines of words + surah header', () {
      final page = _load(1);
      expect(page.pageNumber, 1);
      expect(page.specialByLine[1]?.kind, 'surah-header');
      expect(page.specialByLine[1]?.chapterId, 1);
      expect(page.words.length, 36);
      expect(page.recitableWords.length,
          page.words.where((w) => w.charType == 'word').length);
      // Line 2: 4 basmala words + the ayah-end marker.
      expect(page.wordsByLine[2]!.length, 5);
      expect(page.wordsByLine[2]!.last.isEndMarker, isTrue);
      expect(page.recitableWords.first.wordKey, '1:1:1');
    });

    test('page 2 parses and every word has a line in range', () {
      final page = _load(2);
      expect(page.pageNumber, 2);
      for (final word in page.words) {
        expect(word.lineNumber, inInclusiveRange(1, 15));
      }
      expect(page.recitableWords.isNotEmpty, isTrue);
    });

    test('page 604 parses with 3 surah headers + basmalas', () {
      final page = _load(604);
      expect(page.pageNumber, 604);
      expect(
          page.specialLines.where((l) => l.kind == 'surah-header').length, 3);
      expect(page.specialLines.where((l) => l.kind == 'basmala').length, 3);
      expect(page.wordsByLine.keys.toSet(),
          containsAll({3, 4, 7, 8, 9, 12, 13, 14, 15}));
    });

    test('rejects a page whose number does not match', () {
      expect(
          () => MushafPage.parse(
              File('$_assets/quran-pages-v1/1.json').readAsStringSync(), 604),
          throwsFormatException);
    });
  });

  testWidgets('page view renders 15 line rows and all tokens',
      (tester) async {
    final page = _load(604);
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: MushafPageView(page: page),
      ),
    ));
    for (var line = 1; line <= 15; line++) {
      expect(find.byKey(Key('line-$line')), findsOneWidget,
          reason: 'line $line');
    }
    expect(
        find.byWidgetPredicate((w) =>
            w.key != null &&
            w.key.toString().startsWith("[<'word-")),
        findsNWidgets(page.recitableWords.length));
    // Ayah markers render but are never word-keyed.
    expect(find.byKey(const Key('word-114:6:1')), findsOneWidget);
  });
}
