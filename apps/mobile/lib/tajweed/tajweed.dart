// Tajweed colouring for the Unicode reading mode. Data is the generated
// packages/quran_data/assets/tajweed-v1.json: words keyed "c:v:p" with
// `[rule:text]` tokens (see apps/web/app/tajweed.ts — the palette and markup
// are copied 1:1 so both apps colour identically). Loaded lazily once.
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class TajweedSpan {
  const TajweedSpan({this.rule, required this.text});
  final String? rule;
  final String text;
}

/// Tarteel/quran.com conventional palette — identical to the web map.
const tajweedColors = <String, Color>{
  'ham_wasl': Color(0xFFAAAAAA),
  'slnt': Color(0xFFAAAAAA),
  'laam_shamsiyah': Color(0xFFAAAAAA),
  'custom_alef_maksora': Color(0xFFAAAAAA),
  'madda_normal': Color(0xFF537FFF),
  'madda_permissible': Color(0xFF4050FF),
  'madda_necessary': Color(0xFF000EBC),
  'madda_obligatory': Color(0xFF2144C1),
  'madda_obligatory_monfasel': Color(0xFF2144C1),
  'madda_obligatory_mottasel': Color(0xFF2144C1),
  'qalaqah': Color(0xFFDD0008),
  'ikhafa': Color(0xFF9400A8),
  'ikhafa_shafawi': Color(0xFFD500B7),
  'iqlab': Color(0xFF26BFFD),
  'idgham_ghunnah': Color(0xFF169777),
  'idgham_wo_ghunnah': Color(0xFF169200),
  'idgham_shafawi': Color(0xFF58B800),
  'idgham_mutajanisayn': Color(0xFFA1A1A1),
  'idgham_mutaqaribayn': Color(0xFFA1A1A1),
  'ghunnah': Color(0xFFFF7E1E),
  // izhar / tafkheem intentionally inherit the surrounding colour.
};

class TajweedLegendEntry {
  const TajweedLegendEntry(this.rule, this.name, this.note);
  final String rule;
  final String name;
  final String note;
}

const tajweedLegend = <TajweedLegendEntry>[
  TajweedLegendEntry('ham_wasl', 'Hamzat al-wasl',
      'Silent connecting alif — drop it when joining from the previous word.'),
  TajweedLegendEntry('slnt', 'Silent letter', 'Written but not pronounced.'),
  TajweedLegendEntry('laam_shamsiyah', 'Shamsiyyah lām',
      'The lām of al- merges into a sun letter.'),
  TajweedLegendEntry('madda_normal', 'Natural madd', 'Two-beat lengthening.'),
  TajweedLegendEntry('madda_permissible', 'Permissible madd',
      'May be held two or four beats.'),
  TajweedLegendEntry('madda_necessary', 'Necessary madd',
      'Held about six beats.'),
  TajweedLegendEntry('madda_obligatory', 'Obligatory madd',
      'Held four to five beats.'),
  TajweedLegendEntry('qalaqah', 'Qalqalah', 'Echoing bounce on ق ط ب ج د.'),
  TajweedLegendEntry('ikhafa', 'Ikhfā’',
      'Nūn sākinah hidden with nasal sound.'),
  TajweedLegendEntry('ikhafa_shafawi', 'Ikhfā’ shafawī',
      'Mīm sākinah hidden before ب.'),
  TajweedLegendEntry('iqlab', 'Iqlāb', 'Nūn sākinah turns to mīm before ب.'),
  TajweedLegendEntry('idgham_ghunnah', 'Idghām with ghunnah',
      'Merge with nasal sound into ي ن م و.'),
  TajweedLegendEntry('idgham_wo_ghunnah', 'Idghām without ghunnah',
      'Merge without nasal sound into ل ر.'),
  TajweedLegendEntry('idgham_shafawi', 'Idghām shafawī',
      'Mīm sākinah merges into another mīm.'),
  TajweedLegendEntry('idgham_mutajanisayn', 'Idghām mutajānisayn',
      'Letters of the same articulation point merge.'),
  TajweedLegendEntry('idgham_mutaqaribayn', 'Idghām mutaqāribayn',
      'Nearby letters merge.'),
  TajweedLegendEntry('ghunnah', 'Ghunnah',
      'Two-beat nasal sound on ن or م shaddah.'),
];

final _markupPattern = RegExp(r'\[([a-z_0-9-]+):([^\]]*)\]');

/// Parse `[rule:text]` markup into flat spans. Unknown/malformed markup is
/// returned as plain text rather than breaking the word.
List<TajweedSpan> parseTajweed(String marked) {
  final spans = <TajweedSpan>[];
  var cursor = 0;
  for (final match in _markupPattern.allMatches(marked)) {
    if (match.start > cursor) {
      spans.add(TajweedSpan(text: marked.substring(cursor, match.start)));
    }
    spans.add(TajweedSpan(rule: match[1], text: match[2]!));
    cursor = match.end;
  }
  if (cursor < marked.length) spans.add(TajweedSpan(text: marked.substring(cursor)));
  return spans;
}

Map<String, String> _parseTajweedFile(String raw) {
  final data = jsonDecode(raw) as Map<String, dynamic>;
  final words = data['words'];
  if (words is! Map<String, dynamic>) return const {};
  return words.map((key, value) => MapEntry(key, value as String));
}

/// Lazily-loaded tajweed word markup (3.2 MB; parsed off the UI isolate).
class TajweedData {
  TajweedData._(this._words);

  final Map<String, String> _words;
  static Future<TajweedData>? _request;

  String? markupFor(String wordKey) => _words[wordKey];

  List<TajweedSpan> spansFor(String wordKey, String plain) {
    final marked = _words[wordKey];
    return marked == null ? [TajweedSpan(text: plain)] : parseTajweed(marked);
  }

  /// For tests: build directly from a markup map.
  @visibleForTesting
  factory TajweedData.fromMap(Map<String, String> words) =>
      TajweedData._(words);

  static Future<TajweedData> load() {
    return _request ??= () async {
      try {
        final raw = await rootBundle
            .loadString('packages/quran_data/assets/tajweed-v1.json');
        return TajweedData._(await compute(_parseTajweedFile, raw));
      } catch (_) {
        return TajweedData._(const {});
      }
    }();
  }
}
