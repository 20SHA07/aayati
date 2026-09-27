// Tajweed parser tests — ported 1:1 from apps/web test-tajweed.mjs.
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/tajweed/tajweed.dart';

void main() {
  test('parses flat [rule:text] spans', () {
    final spans =
        parseTajweed('[ham_wasl:ٱ][madda_normal:ل]رَّحْمَـٰنِ');
    expect(spans.length, 3);
    expect(spans[0].rule, 'ham_wasl');
    expect(spans[0].text, 'ٱ');
    expect(spans[1].rule, 'madda_normal');
    expect(spans[1].text, 'ل');
    expect(spans[2].rule, isNull);
    expect(spans[2].text, 'رَّحْمَـٰنِ');
    expect(spans.map((s) => s.text).join(), 'ٱلرَّحْمَـٰنِ');
  });

  test('unknown rules keep their text (colour falls back at render)', () {
    final spans = parseTajweed('[not_a_rule:ب]سم');
    expect(spans.length, 2);
    expect(spans[0].rule, 'not_a_rule');
    expect(spans[0].text, 'ب');
    // The palette intentionally lacks unknown rules.
    expect(tajweedColors.containsKey('not_a_rule'), isFalse);
  });

  test('malformed/plain markup passes through as one plain span', () {
    for (final raw in ['بسم الله', '[broken', '[]', 'x]y[z']) {
      final spans = parseTajweed(raw);
      expect(spans.map((s) => s.text).join(),
          raw.replaceAll(RegExp(r'\[[a-z_0-9-]*:([^\]]*)\]'), r'$1'),
          reason: raw);
      expect(spans.every((s) => s.rule == null || s.text.isNotEmpty), isTrue);
    }
  });

  test('palette matches the web map exactly', () {
    const expected = {
      'ham_wasl': 0xFFAAAAAA,
      'slnt': 0xFFAAAAAA,
      'laam_shamsiyah': 0xFFAAAAAA,
      'custom_alef_maksora': 0xFFAAAAAA,
      'madda_normal': 0xFF537FFF,
      'madda_permissible': 0xFF4050FF,
      'madda_necessary': 0xFF000EBC,
      'madda_obligatory': 0xFF2144C1,
      'madda_obligatory_monfasel': 0xFF2144C1,
      'madda_obligatory_mottasel': 0xFF2144C1,
      'qalaqah': 0xFFDD0008,
      'ikhafa': 0xFF9400A8,
      'ikhafa_shafawi': 0xFFD500B7,
      'iqlab': 0xFF26BFFD,
      'idgham_ghunnah': 0xFF169777,
      'idgham_wo_ghunnah': 0xFF169200,
      'idgham_shafawi': 0xFF58B800,
      'idgham_mutajanisayn': 0xFFA1A1A1,
      'idgham_mutaqaribayn': 0xFFA1A1A1,
      'ghunnah': 0xFFFF7E1E,
    };
    expect(tajweedColors.length, expected.length);
    for (final entry in expected.entries) {
      expect(tajweedColors[entry.key]?.toARGB32(), entry.value,
          reason: entry.key);
    }
    // izhar/tafkheem intentionally inherit — not in the map.
    expect(tajweedColors.containsKey('izhar'), isFalse);
    expect(tajweedColors.containsKey('tafkheem'), isFalse);
  });

  test('legend mirrors the web list; every legend rule is real', () {
    // The web legend intentionally omits palette aliases
    // (custom_alef_maksora, madda_obligatory_{monfasel,mottasel}).
    const extras = {
      'custom_alef_maksora',
      'madda_obligatory_monfasel',
      'madda_obligatory_mottasel',
    };
    expect(tajweedLegend.length, 17);
    final legendRules = tajweedLegend.map((e) => e.rule).toSet();
    for (final rule in legendRules) {
      expect(tajweedColors.keys, contains(rule), reason: rule);
    }
    for (final rule in tajweedColors.keys) {
      expect(legendRules.contains(rule) || extras.contains(rule), isTrue,
          reason: rule);
    }
  });

  test('TajweedData.fromMap: markupFor/spansFor', () {
    final data = TajweedData.fromMap({'1:1:1': '[ham_wasl:ب]سم'});
    expect(data.markupFor('1:1:1'), '[ham_wasl:ب]سم');
    expect(data.markupFor('9:9:9'), isNull);
    expect(data.spansFor('1:1:1', 'بسم').map((s) => s.text).join(), 'بسم');
    final fallback = data.spansFor('9:9:9', 'plain');
    expect(fallback.length, 1);
    expect(fallback.single.text, 'plain');
  });
}
