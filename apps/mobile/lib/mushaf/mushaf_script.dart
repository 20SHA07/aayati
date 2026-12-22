// Pluggable mushaf script registry, mirroring apps/web/app/mushaf-scripts.ts.
// Reads packages/quran_data/assets/mushaf-manifest.json; falls back to the
// bundled qpc-v1 definition when the manifest is missing or malformed. The
// selected script id persists as a small file in the app documents directory.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

class MushafScript {
  const MushafScript({
    required this.id,
    required this.name,
    required this.kind,
    required this.pages,
    required this.linesPerPage,
    required this.pagesPath,
    required this.fontsPath,
    this.fontFile,
    this.fontFamilyPrefix,
    this.fontFamily,
    this.edition,
    this.stripColour = false,
  });

  final String id;
  final String name;

  /// 'glyph' (per-page fonts, word.code) or 'text' (one font, word.text).
  final String kind;
  final int pages;
  final int linesPerPage;
  final String pagesPath;
  final String fontsPath;
  final String? fontFile;
  final String? fontFamilyPrefix;
  final String? fontFamily;
  final String? edition;

  /// Load the page fonts without their colour table: the tajweed fonts then
  /// draw the newer 1441H print in plain ink.
  final bool stripColour;

  bool get isGlyph => kind == 'glyph';

  /// Glyphs carry their own tajweed colours; text `color` does not reach them.
  bool get hasColorFont => id == 'qpc-v4-tajweed';

  String pageAsset(int page) =>
      'packages/quran_data/assets/$pagesPath/$page.json';
  /// Null for text scripts with no bundled font — the renderer then uses the
  /// system Naskh/Nastaliq stack (see MushafPageView).
  String? fontAsset(int page) => isGlyph
      ? 'packages/quran_data/assets/$fontsPath/p$page.woff2'
      : (fontFile == null
          ? null
          : 'packages/quran_data/assets/$fontsPath/$fontFile');
  String familyFor(int page) =>
      isGlyph ? '${fontFamilyPrefix ?? '$id-p'}$page' : (fontFamily ?? '$id-text');

  factory MushafScript.fromJson(Map<String, dynamic> json) => MushafScript(
        id: json['id'] as String,
        name: json['name'] as String? ?? json['id'] as String,
        kind: json['kind'] as String,
        pages: (json['pages'] as num?)?.toInt() ?? 604,
        linesPerPage: (json['linesPerPage'] as num?)?.toInt() ?? 15,
        pagesPath: json['pagesPath'] as String,
        fontsPath:
            json['fontsPath'] as String? ?? 'quran-fonts/${json['id']}',
        fontFile: json['fontFile'] as String?,
        fontFamilyPrefix: json['fontFamilyPrefix'] as String?,
        fontFamily: json['fontFamily'] as String?,
        edition: json['edition'] as String?,
      );
}

/// The newer Madani print. It reuses the tajweed pages and fonts, so it costs
/// no extra download; only the phone app offers it.
const newPrintScript = MushafScript(
  id: 'qpc-v4',
  name: 'Madani (1441H) — newer print',
  kind: 'glyph',
  pages: 604,
  linesPerPage: 15,
  pagesPath: 'quran-pages-v4-tajweed',
  fontsPath: 'quran-fonts/v4-tajweed',
  fontFamilyPrefix: 'qcf4p-p',
  stripColour: true,
);

const fallbackScript = MushafScript(
  id: 'qpc-v1',
  name: 'Madani (Uthman Taha 1405H) — QPC V1',
  kind: 'glyph',
  pages: 604,
  linesPerPage: 15,
  pagesPath: 'quran-pages-v1',
  fontsPath: 'quran-fonts/v1',
  fontFamilyPrefix: 'qcf-p',
);

class MushafManifest {
  const MushafManifest({required this.scripts, required this.defaultId});
  final List<MushafScript> scripts;
  final String defaultId;

  static const fallback = MushafManifest(scripts: [fallbackScript], defaultId: 'qpc-v1');

  MushafScript resolve(String? id) => scripts.firstWhere(
      (script) => script.id == id,
      orElse: () => scripts.firstWhere((script) => script.id == defaultId,
          orElse: () => scripts.first));

  static Future<MushafManifest> load() async {
    try {
      final raw = await rootBundle
          .loadString('packages/quran_data/assets/mushaf-manifest.json');
      final json = jsonDecode(raw) as Map<String, dynamic>;
      final scripts = (json['scripts'] as List<dynamic>? ?? [])
          .map((item) => MushafScript.fromJson(item as Map<String, dynamic>))
          .toList();
      if (scripts.isEmpty) return fallback;
      if (scripts.any((s) => s.id == 'qpc-v4-tajweed')) {
        return MushafManifest(
            scripts: [newPrintScript, ...scripts],
            defaultId: newPrintScript.id);
      }
      return MushafManifest(
          scripts: scripts, defaultId: json['default'] as String? ?? scripts.first.id);
    } catch (_) {
      return fallback;
    }
  }
}

Future<File> _selectionFile() async =>
    File('${(await getApplicationDocumentsDirectory()).path}/mushaf-script.txt');

Future<MushafScript> loadSelectedScript() async {
  final manifest = await MushafManifest.load();
  try {
    final id = (await (await _selectionFile()).readAsString()).trim();
    return manifest.resolve(id.isEmpty ? null : id);
  } catch (_) {
    return manifest.resolve(null);
  }
}

Future<void> saveSelectedScript(String id) async {
  try {
    await (await _selectionFile()).writeAsString(id);
  } catch (_) {
    // Optional persistence; selection still applies for this session.
  }
}
