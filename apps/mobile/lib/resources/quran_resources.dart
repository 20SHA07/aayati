// Translation/tafsir downloads — the mobile counterpart of
// apps/web/app/quran-resources.ts. The corpora are too large to bundle, so
// the app fetches them from the web dev server (which serves
// packages/quran-data/assets via the Vite plugin) or from a bucket/CDN set
// with --dart-define=QURAN_RESOURCES_URL. Fetched JSON is cached under
// <documents>/resources/<same relative path>; the cache is read first and
// the network second, so downloaded content works offline.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

class TranslationEntry {
  const TranslationEntry({
    required this.id,
    required this.name,
    required this.language,
    required this.languageName,
    required this.license,
    required this.file,
  });

  final String id;
  final String name;
  final String language;
  final String languageName;
  final String license;
  final String file;

  factory TranslationEntry.fromJson(Map<String, dynamic> json) =>
      TranslationEntry(
        id: json['id'] as String,
        name: json['name'] as String? ?? json['id'] as String,
        language: json['language'] as String? ?? '',
        languageName: json['languageName'] as String? ?? '',
        license: json['license'] as String? ?? '',
        file: json['file'] as String? ?? 'translations/${json['id']}.json',
      );
}

class TafsirEntry {
  const TafsirEntry({
    required this.id,
    required this.name,
    required this.language,
    required this.languageName,
    required this.license,
    required this.path,
  });

  final String id;
  final String name;
  final String language;
  final String languageName;
  final String license;
  final String path;

  factory TafsirEntry.fromJson(Map<String, dynamic> json) => TafsirEntry(
        id: json['id'] as String,
        name: json['name'] as String? ?? json['id'] as String,
        language: json['language'] as String? ?? '',
        languageName: json['languageName'] as String? ?? '',
        license: json['license'] as String? ?? '',
        path: json['path'] as String? ?? 'tafsir/${json['id']}',
      );
}

class QuranResources extends ChangeNotifier {
  QuranResources({http.Client? client, this._cacheDir})
      : _client = client ?? http.Client();

  /// Shared instance used by the reader/settings. Tests construct their own.
  static final QuranResources instance = QuranResources();

  /// Base URL serving `translations/` and `tafsir/`; must end with a slash.
  /// Defaults to the web dev server on the Android emulator loopback — the
  /// same host as the voice pack, minus its `offline-recitation/` path.
  static const defaultBaseUrl = String.fromEnvironment('QURAN_RESOURCES_URL',
      defaultValue: 'http://10.0.2.2:3000/');

  final http.Client _client;
  final Directory? _cacheDir;

  String baseUrl = defaultBaseUrl;

  Future<List<TranslationEntry>>? _translationCatalog;
  Future<List<TafsirEntry>>? _tafsirCatalog;

  /// Eagerly downloaded a translation so it is available offline.
  Future<void> downloadTranslation(String id) => _json(translationPath(id));

  Future<void> downloadTafsirChapter(String id, int chapter) =>
      _json(tafsirChapterPath(id, chapter));

  static String translationPath(String id) => 'translations/$id.json';
  static String tafsirChapterPath(String id, int chapter) =>
      'tafsir/$id/$chapter.json';

  Future<Directory> _dir() async =>
      _cacheDir ??
      Directory(
          '${(await getApplicationDocumentsDirectory()).path}/resources');

  Future<File> _file(String rel) async =>
      File('${(await _dir()).path}/$rel');

  Future<bool> isDownloaded(String relativePath) async =>
      (await _file(relativePath)).exists();

  Future<void> remove(String relativePath) async {
    final file = await _file(relativePath);
    if (await file.exists()) await file.delete();
  }

  /// Cache-first JSON read: returns the decoded body, or null when neither
  /// the cache nor the network produced it.
  Future<dynamic> _json(String rel) async {
    final file = await _file(rel);
    try {
      if (await file.exists()) {
        return jsonDecode(await file.readAsString());
      }
    } catch (_) {
      // Damaged cache entry — fall through to the network and rewrite it.
    }
    try {
      final res = await _client.get(Uri.parse('$baseUrl$rel'));
      if (res.statusCode == 200) {
        await file.parent.create(recursive: true);
        await file.writeAsString(res.body);
        return jsonDecode(res.body);
      }
    } catch (_) {
      // Offline / dev server down — caller falls back to null → UI message.
    }
    return null;
  }

  /// Catalogs are fetched at most once per app run.
  Future<List<TranslationEntry>> translationCatalog() =>
      _translationCatalog ??= _loadTranslationCatalog();

  Future<List<TafsirEntry>> tafsirCatalog() =>
      _tafsirCatalog ??= _loadTafsirCatalog();

  Future<List<TranslationEntry>> _loadTranslationCatalog() async {
    final json = await _json('translations/catalog.json');
    final list = json is Map ? json['translations'] : null;
    if (list is! List) return const [];
    return [
      for (final item in list)
        if (item is Map)
          TranslationEntry.fromJson(item.cast<String, dynamic>()),
    ];
  }

  Future<List<TafsirEntry>> _loadTafsirCatalog() async {
    final json = await _json('tafsir/catalog.json');
    final list = json is Map ? json['tafsirs'] : null;
    if (list is! List) return const [];
    return [
      for (final item in list)
        if (item is Map) TafsirEntry.fromJson(item.cast<String, dynamic>()),
    ];
  }

  /// Whole-translation file (`translations/<id>.json`, field `chapters`):
  /// 114 chapter arrays of verse strings. Null when unavailable.
  Future<List<List<String>>?> translation(String id) async {
    final json = await _json(translationPath(id));
    final chapters = json is Map ? json['chapters'] : null;
    if (chapters is! List) return null;
    return [
      for (final chapter in chapters)
        if (chapter is List)
          [for (final verse in chapter) '$verse']
        else
          const <String>[],
    ];
  }

  /// One tafsir chapter (`tafsir/<id>/<chapter>.json`, field `ayahs`):
  /// sanitized HTML strings, one per ayah.
  Future<List<String>?> tafsirChapter(String id, int chapter) async {
    final json = await _json(tafsirChapterPath(id, chapter));
    final ayahs = json is Map ? json['ayahs'] : null;
    if (ayahs is! List) return null;
    return [for (final ayah in ayahs) '$ayah'];
  }
}

/// Dependency-free HTML → plain text for tafsir bodies. Block-level tags
/// become newlines, the rest of the tags are dropped, and the named entities
/// used by the corpus are unescaped (&amp; last so `&amp;lt;` stays "&lt;").
String stripHtml(String html) {
  var out = html.replaceAll(
      RegExp(r'<\s*br\s*/?\s*>', caseSensitive: false), '\n');
  out = out.replaceAll(
      RegExp(r'</\s*(p|div|h[1-4]|li|ul|ol|blockquote)\s*>',
          caseSensitive: false),
      '\n');
  out = out.replaceAll(RegExp(r'<[^>]*>'), '');
  out = out
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&amp;', '&');
  return out.replaceAll(RegExp(r'\n{3,}'), '\n\n').trim();
}
