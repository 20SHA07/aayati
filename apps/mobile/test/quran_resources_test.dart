import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/resources/quran_resources.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  group('QuranResources', () {
    late Directory cacheDir;

    setUp(() async {
      cacheDir = await Directory.systemTemp.createTemp('resources-test');
    });

    tearDown(() async {
      if (await cacheDir.exists()) await cacheDir.delete(recursive: true);
    });

    test('reads a cached translation without touching the network', () async {
      final body = jsonEncode({
        'id': 'tanzil-en-sahih',
        'chapters': [
          ['cached verse']
        ]
      });
      File(
          '${cacheDir.path}/translations/tanzil-en-sahih.json')
        ..createSync(recursive: true)
        ..writeAsStringSync(body);
      var requests = 0;
      final resources = QuranResources(
        cacheDir: cacheDir,
        client: MockClient((_) async {
          requests++;
          return http.Response('unreachable', 500);
        }),
      );
      final chapters =
          await resources.translation('tanzil-en-sahih');
      expect(requests, 0);
      expect(chapters![0][0], 'cached verse');
    });

    test('fetches over the network once, then serves from the cache',
        () async {
      var requests = 0;
      final resources = QuranResources(
        cacheDir: cacheDir,
        client: MockClient((request) async {
          requests++;
          expect(request.url.toString(),
              'http://10.0.2.2:3000/tafsir/en-tafsir-mokhtasar/1.json');
          return http.Response(
              jsonEncode({
                'id': 'en-tafsir-mokhtasar',
                'chapter': 1,
                'ayahs': ['<p>tafsir one</p>']
              }),
              200);
        }),
      );
      final first =
          await resources.tafsirChapter('en-tafsir-mokhtasar', 1);
      expect(first, ['<p>tafsir one</p>']);
      expect(requests, 1);
      expect(
          await resources.isDownloaded(
              QuranResources.tafsirChapterPath(
                  'en-tafsir-mokhtasar', 1)),
          isTrue);
      // Second read comes from the cache — no further request.
      final second =
          await resources.tafsirChapter('en-tafsir-mokhtasar', 1);
      expect(second, first);
      expect(requests, 1);
      await resources.remove(
          QuranResources.tafsirChapterPath('en-tafsir-mokhtasar', 1));
      expect(
          await resources.isDownloaded(
              QuranResources.tafsirChapterPath(
                  'en-tafsir-mokhtasar', 1)),
          isFalse);
    });

    test('catalogs are fetched at most once per run; offline → empty',
        () async {
      var requests = 0;
      final resources = QuranResources(
        cacheDir: cacheDir,
        client: MockClient((_) async {
          requests++;
          return http.Response('down', 503);
        }),
      );
      expect(await resources.translationCatalog(), isEmpty);
      expect(await resources.translationCatalog(), isEmpty);
      expect(requests, 1);
    });
  });

  group('stripHtml', () {
    test('converts block tags to newlines and strips the rest', () {
      expect(
          stripHtml('<h2 class="title">T</h2><p>one<br>two</p><div>three</div>'),
          'T\none\ntwo\nthree');
    });

    test('unescapes the corpus entities', () {
      expect(
          stripHtml('a &amp; b &lt;c&gt; &quot;q&quot; &#39;s&#39;'),
          'a & b <c> "q" \'s\'');
      expect(stripHtml('&amp;lt;'), '&lt;');
    });
  });
}
