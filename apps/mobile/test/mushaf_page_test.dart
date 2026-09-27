import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/mushaf/mushaf_script.dart';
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

  group('MushafScript manifest', () {
    test('bundled manifest registers qpc-v1 with its existing asset paths', () {
      final manifest = jsonDecode(
          File('$_assets/mushaf-manifest.json').readAsStringSync())
          as Map<String, dynamic>;
      final scripts = (manifest['scripts'] as List<dynamic>)
          .map((item) => MushafScript.fromJson(item as Map<String, dynamic>))
          .toList();
      final registry = MushafManifest(
          scripts: scripts, defaultId: manifest['default'] as String);
      final script = registry.resolve('qpc-v1');
      expect(script.isGlyph, isTrue);
      expect(script.pages, 604);
      expect(script.linesPerPage, 15);
      expect(script.pageAsset(1),
          'packages/quran_data/assets/quran-pages-v1/1.json');
      expect(script.fontAsset(1),
          'packages/quran_data/assets/quran-fonts/v1/p1.woff2');
      expect(script.familyFor(1), 'qcf-p1');
      // Unknown ids and a null selection resolve to the default script.
      expect(registry.resolve('missing').id, 'qpc-v1');
      expect(registry.resolve(null).id, 'qpc-v1');
    });

    test('a text script resolves a single shared font and family', () {
      const script = MushafScript(
          id: 'indopak-15',
          name: 'IndoPak 15-line',
          kind: 'text',
          pages: 604,
          linesPerPage: 15,
          pagesPath: 'quran-pages-indopak-15',
          fontsPath: 'quran-fonts/indopak-15',
          fontFile: 'indopak.ttf',
          fontFamily: 'indopak-15-text');
      expect(script.isGlyph, isFalse);
      expect(script.fontAsset(7),
          'packages/quran_data/assets/quran-fonts/indopak-15/indopak.ttf');
      expect(script.familyFor(7), 'indopak-15-text');
      expect(script.familyFor(99), 'indopak-15-text');
    });
  });

  testWidgets('a text-kind page renders word.text without glyph codes',
      (tester) async {
    final page = MushafPage.parse(jsonEncode({
      'pageNumber': 1,
      'firstVerse': '1:1',
      'lastVerse': '1:1',
      'words': [
        {
          'id': 1,
          'position': 1,
          'charType': 'word',
          'text': 'بِسْمِ',
          'lineNumber': 1,
          'chapterId': 1,
          'verseId': 1,
        },
      ],
      'specialLines': [],
    }), 1, linesPerPage: 13);
    expect(page.linesPerPage, 13);
    expect(page.words.single.code, isNull);
    const script = MushafScript(
        id: 'indopak-15',
        name: 'IndoPak 15-line',
        kind: 'text',
        pages: 604,
        linesPerPage: 13,
        pagesPath: 'quran-pages-indopak-15',
        fontsPath: 'quran-fonts/indopak-15',
        fontFamily: 'indopak-15-text');
    await tester.pumpWidget(MaterialApp(
        home: Scaffold(
            body: MushafPageView(
                page: page, script: script, fontFamily: 'indopak-15-text'))));
    final word =
        tester.widget<Text>(find.byKey(const Key('word-1:1:1')));
    expect(word.data, 'بِسْمِ');
    expect(word.style?.fontFamily, 'indopak-15-text');
    for (var line = 1; line <= 13; line++) {
      expect(find.byKey(Key('line-$line')), findsOneWidget,
          reason: 'line $line');
    }
  });
}
