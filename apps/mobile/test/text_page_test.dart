// Quran Text reading mode: flowing RTL text page with tajweed colours and
// recitation-state background tints.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/mushaf/page_model.dart';
import 'package:hifz_mobile/mushaf/page_view.dart' show RecitationWordState;
import 'package:hifz_mobile/mushaf/text_page_view.dart';
import 'package:hifz_mobile/tajweed/tajweed.dart';

MushafPage _load(int page) => MushafPage.parse(
    File('../../packages/quran-data/assets/quran-pages-v1/$page.json')
        .readAsStringSync(),
    page);

void main() {
  testWidgets('text mode renders word.text with coloured tajweed spans',
      (tester) async {
    final page = _load(1);
    final tajweed = TajweedData.fromMap({
      '1:1:1': '[ham_wasl:بِ][madda_normal:سْمِ]',
    });
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: MushafTextPage(
          page: page,
          tajweed: tajweed,
          tajweedOn: true,
          wordState: (key) =>
              key == '1:1:1' ? RecitationWordState.confirmed : RecitationWordState.none,
        ),
      ),
    ));
    final wordFinder = find.byKey(const Key('text-word-1:1:1'));
    expect(wordFinder, findsOneWidget);
    final rich = tester.widget<RichText>(wordFinder);
    final children = (rich.text as TextSpan).children!;
    // Two markup spans — each a different tajweed colour.
    expect(children.length, 2);
    final first = children[0].style?.color;
    final second = children[1].style?.color;
    expect(first, tajweedColors['ham_wasl']);
    expect(second, tajweedColors['madda_normal']);
    expect(first, isNot(second));
    // Markup text is rendered verbatim (tajweed-v1 markup uses the same
    // canonical codepoints as word.text).
    final plain = children.fold<String>(
        '', (acc, span) => acc + (span as TextSpan).text!);
    expect(plain, 'بِسْمِ');
    // The confirmed-state background tint survives around coloured spans.
    final container = tester.widget<Container>(find.ancestor(
        of: wordFinder, matching: find.byType(Container)));
    expect((container.decoration! as BoxDecoration).color, isNotNull);
  });

  testWidgets('text mode without tajweed renders one plain span',
      (tester) async {
    final page = _load(1);
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(body: MushafTextPage(page: page)),
    ));
    final rich =
        tester.widget<RichText>(find.byKey(const Key('text-word-1:1:1')));
    expect((rich.text as TextSpan).children!.length, 1);
  });

  testWidgets('listening word gets the blue listening tint', (tester) async {
    final page = _load(1);
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
          body: MushafTextPage(page: page, listeningKey: '1:1:1')),
    ));
    final container = tester.widget<Container>(find.ancestor(
        of: find.byKey(const Key('text-word-1:1:1')),
        matching: find.byType(Container)));
    expect((container.decoration! as BoxDecoration).color,
        MushafTextPage.listeningTint);
  });
}
