/// Pure Dart port of `packages/recitation-core/src/tajweed.ts`. Colours are
/// hex strings; Flutter code converts them to `Color` at the widget layer.
library;

import 'sessions.dart' show Json;
import '../quran_word_index.dart' show verseWordCounts;

class TajweedSpan {
  const TajweedSpan({this.rule, required this.text});
  final String? rule;
  final String text;
}

const Map<String, String> tajweedColorHexes = {
  'ham_wasl': '#AAAAAA',
  'slnt': '#AAAAAA',
  'laam_shamsiyah': '#AAAAAA',
  'custom_alef_maksora': '#AAAAAA',
  'madda_normal': '#537FFF',
  'madda_permissible': '#4050FF',
  'madda_necessary': '#000EBC',
  'madda_obligatory': '#2144C1',
  'madda_obligatory_monfasel': '#2144C1',
  'madda_obligatory_mottasel': '#2144C1',
  'qalaqah': '#DD0008',
  'ikhafa': '#9400A8',
  'ikhafa_shafawi': '#D500B7',
  'iqlab': '#26BFFD',
  'idgham_ghunnah': '#169777',
  'idgham_wo_ghunnah': '#169200',
  'idgham_shafawi': '#58B800',
  'idgham_mutajanisayn': '#A1A1A1',
  'idgham_mutaqaribayn': '#A1A1A1',
  'ghunnah': '#FF7E1E',
  // izhar / tafkheem intentionally inherit the surrounding colour.
};

class TajweedLegendEntry {
  const TajweedLegendEntry(this.rule, this.name, this.note);
  final String rule;
  final String name;
  final String note;
}

const List<TajweedLegendEntry> tajweedLegendEntries = [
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
  if (cursor < marked.length) {
    spans.add(TajweedSpan(text: marked.substring(cursor)));
  }
  return spans;
}

class TajweedFamily {
  const TajweedFamily(this.id, this.name, this.rules);
  final String id;
  final String name;
  final List<String> rules;
}

const List<TajweedFamily> tajweedFamilies = [
  TajweedFamily('madd', 'Madd (lengthening)',
      ['madda_normal', 'madda_permissible', 'madda_necessary', 'madda_obligatory']),
  TajweedFamily('nun-sakinah', 'Nūn sākinah & tanwīn',
      ['ikhafa', 'iqlab', 'idgham_ghunnah', 'idgham_wo_ghunnah']),
  TajweedFamily('mim-sakinah', 'Mīm sākinah',
      ['ikhafa_shafawi', 'idgham_shafawi']),
  TajweedFamily('articulation', 'Qalqalah & ghunnah', ['qalaqah', 'ghunnah']),
  TajweedFamily('merging-silent', 'Merging & silent letters', [
    'idgham_mutajanisayn',
    'idgham_mutaqaribayn',
    'ham_wasl',
    'slnt',
    'laam_shamsiyah',
  ]),
];

final List<String> quizzableRules = [
  for (final family in tajweedFamilies) ...family.rules,
];
final Set<String> _quizzable = quizzableRules.toSet();
const _maddaObligatoryVariants = {
  'madda_obligatory_monfasel',
  'madda_obligatory_mottasel',
};

/// Quizzable rule id for a raw markup rule: the obligatory-madd spellings fold
/// into 'madda_obligatory'; custom_alef_maksora and unknown rules are never
/// asked about.
String? quizRule(String? rule) {
  if (rule == null) return null;
  if (_maddaObligatoryVariants.contains(rule)) return 'madda_obligatory';
  return _quizzable.contains(rule) ? rule : null;
}

/// Distinct quizRule() values present in a marked word, in order of first
/// appearance.
List<String> tajweedRulesIn(String marked) {
  final rules = <String>[];
  for (final span in parseTajweed(marked)) {
    final rule = quizRule(span.rule);
    if (rule != null && !rules.contains(rule)) rules.add(rule);
  }
  return rules;
}

/// A quiz scope as a plain map: `{family: 'all'|<id>, chapterId: int|null}`.
String tajweedScopeKey(Json scope) =>
    '${scope['family']}:${scope['chapterId'] ?? 'all'}';

bool _isInt(Object? value) =>
    value is num && value == value.truncateToDouble() && !value.isNaN && !value.isInfinite;

bool validTajweedScope(Object? value) {
  if (value is! Map) return false;
  final family = value['family'];
  final chapterId = value['chapterId'];
  final familyOk = family == 'all' ||
      tajweedFamilies.any((item) => item.id == family);
  final chapterOk = chapterId == null ||
      (_isInt(chapterId) && chapterId >= 1 && chapterId <= 114);
  return familyOk && chapterOk;
}

Set<String> _scopeRules(Json scope) {
  if (scope['family'] == 'all') return _quizzable;
  for (final family in tajweedFamilies) {
    if (family.id == scope['family']) return family.rules.toSet();
  }
  return const {};
}

/// Word keys (canonical order, unique) carrying at least one in-scope
/// quizzable rule — the guided drill's candidate pool.
List<String> tajweedDrillCandidates(Map<String, String> words, Json scope) {
  if (!validTajweedScope(scope)) {
    throw ArgumentError('Choose a valid tajweed scope.');
  }
  final inScope = _scopeRules(scope);
  final chapterId = scope['chapterId'];
  final chapters = chapterId == null
      ? List<int>.generate(verseWordCounts.length, (index) => index + 1)
      : [(chapterId as num).toInt()];
  final candidates = <String>[];
  for (final chapter in chapters) {
    final verses = verseWordCounts[chapter - 1];
    for (var verseId = 1; verseId <= verses.length; verseId++) {
      for (var position = 1; position <= verses[verseId - 1]; position++) {
        final key = '$chapter:$verseId:$position';
        final marked = words[key];
        if (marked != null &&
            tajweedRulesIn(marked).any(inScope.contains)) {
          candidates.add(key);
        }
      }
    }
  }
  return candidates;
}

final _questionId = RegExp(
    r'^(identify):(\d+):(\d+):(\d+):(\d+)$|^(find):(\d+):(\d+):([a-z_0-9-]+)$');

/// Question ids for the scope in canonical order — see the TS source.
List<String> tajweedQuestionCandidates(Map<String, String> words, Json scope) {
  if (!validTajweedScope(scope)) {
    throw ArgumentError('Choose a valid tajweed scope.');
  }
  final inScope = _scopeRules(scope);
  final chapterId = scope['chapterId'];
  final chapters = chapterId == null
      ? List<int>.generate(verseWordCounts.length, (index) => index + 1)
      : [(chapterId as num).toInt()];
  final candidates = <String>[];
  for (final chapter in chapters) {
    final verses = verseWordCounts[chapter - 1];
    for (var verseId = 1; verseId <= verses.length; verseId++) {
      final count = verses[verseId - 1];
      final ayahRules = <String>[];
      for (var position = 1; position <= count; position++) {
        final marked = words['$chapter:$verseId:$position'];
        if (marked == null || marked.isEmpty) continue;
        final spans = parseTajweed(marked);
        for (var spanIndex = 0; spanIndex < spans.length; spanIndex++) {
          final rule = quizRule(spans[spanIndex].rule);
          if (rule != null && inScope.contains(rule)) {
            candidates.add('identify:$chapter:$verseId:$position:$spanIndex');
            if (!ayahRules.contains(rule)) ayahRules.add(rule);
          }
        }
      }
      if (count <= 25) {
        for (final rule in ayahRules) {
          candidates.add('find:$chapter:$verseId:$rule');
        }
      }
    }
  }
  return candidates;
}

double _defaultRandom() =>
    (DateTime.now().microsecondsSinceEpoch % 0x80000000) / 0x80000000;

int _drawIndex(double Function() random, int length) {
  var value = random();
  if (value.isNaN || value.isInfinite) value = 0;
  return (value * length).floor().clamp(0, length - 1);
}

/// Shuffled sample of up to `limit` candidates (partial Fisher-Yates with the
/// same clamping as createSpotTestBag).
List<String> createTajweedQuestionBag(List<String> candidates, int limit,
    [double Function()? random]) {
  if (limit < 1 || limit > 200) {
    throw ArgumentError('Choose a bag size between 1 and 200.');
  }
  final rng = random ?? _defaultRandom;
  final bag = [...candidates];
  final draw = limit < bag.length ? limit : bag.length;
  for (var i = 0; i < draw; i++) {
    final j = i + _drawIndex(rng, bag.length - i);
    final swap = bag[i];
    bag[i] = bag[j];
    bag[j] = swap;
  }
  return bag.sublist(0, draw);
}

bool validTajweedBag(Object? bag, Set<String>? candidates) {
  if (bag is! List) return false;
  final seen = <Object?>{};
  for (final id in bag) {
    if (id is! String ||
        !_questionId.hasMatch(id) ||
        !seen.add(id) ||
        (candidates != null && !candidates.contains(id))) {
      return false;
    }
  }
  return true;
}

String _pick(double Function() random, List<String> pool) =>
    pool.removeAt(_drawIndex(random, pool.length));

List<String> _shuffle(double Function() random, List<String> items) {
  for (var i = items.length - 1; i > 0; i--) {
    final j = _drawIndex(random, i + 1);
    final swap = items[i];
    items[i] = items[j];
    items[j] = swap;
  }
  return items;
}

/// Build a question from its id plus the whole ayah's words (`{key, marked}`
/// maps) in position order. Returns a Json question map.
Json buildTajweedQuestion(String id, List<Json> ayahWords,
    [double Function()? random]) {
  final match = _questionId.firstMatch(id);
  if (match == null) throw ArgumentError('Malformed tajweed question id.');
  final rng = random ?? _defaultRandom;
  if (match[1] == 'identify') {
    final wordKey = '${match[2]}:${match[3]}:${match[4]}';
    final spanIndex = int.parse(match[5]!);
    Json? word;
    for (final item in ayahWords) {
      if (item['key'] == wordKey) word = item;
    }
    final marked = word?['marked'];
    if (marked is! String) {
      throw ArgumentError('The tajweed word is missing.');
    }
    final spans = parseTajweed(marked);
    final answer =
        spanIndex < spans.length ? quizRule(spans[spanIndex].rule) : null;
    if (answer == null) {
      throw ArgumentError('The tajweed span is missing.');
    }
    List<String> familyRules = const [];
    for (final family in tajweedFamilies) {
      if (family.rules.contains(answer)) familyRules = family.rules;
    }
    final sameFamily = familyRules.where((rule) => rule != answer).toList();
    final others = quizzableRules
        .where((rule) => rule != answer && !sameFamily.contains(rule))
        .toList();
    final distractors = <String>[];
    while (distractors.length < 3 && sameFamily.isNotEmpty) {
      distractors.add(_pick(rng, sameFamily));
    }
    while (distractors.length < 3 && others.isNotEmpty) {
      distractors.add(_pick(rng, others));
    }
    final choices = _shuffle(rng, [answer, ...distractors]);
    return {
      'kind': 'identify',
      'id': id,
      'wordKey': wordKey,
      'marked': marked,
      'spanIndex': spanIndex,
      'answer': answer,
      'choices': choices,
    };
  }
  final chapterId = int.parse(match[7]!);
  final verseId = int.parse(match[8]!);
  final rule = match[9]!;
  if (!_quizzable.contains(rule)) {
    throw ArgumentError('The tajweed rule is missing.');
  }
  final answer = [
    for (final word in ayahWords)
      if (word['marked'] is String &&
          tajweedRulesIn(word['marked'] as String).contains(rule))
        word['key'] as String,
  ];
  if (answer.isEmpty) {
    throw ArgumentError('No word in the ayah carries the rule.');
  }
  return {
    'kind': 'find',
    'id': id,
    'chapterId': chapterId,
    'verseId': verseId,
    'rule': rule,
    'words': ayahWords,
    'answer': answer,
  };
}

/// Result: `{correct: bool, missed: [...], extra: [...]}`.
Json checkTajweedAnswer(Json question, Object? answer) {
  final expected = question['kind'] == 'identify'
      ? [question['answer'] as String]
      : (question['answer'] as List).cast<String>();
  final given =
      answer is String ? [answer] : (answer as List).cast<String>();
  final missed = expected.where((value) => !given.contains(value)).toList();
  final extra = given.where((value) => !expected.contains(value)).toList();
  return {'correct': missed.isEmpty && extra.isEmpty, 'missed': missed, 'extra': extra};
}

/// Scores are `Record<rule, {asked, correct, updatedAt}>` Json maps.
Json recordTajweedResult(Json scores, String rule, bool correct, String now) {
  final previous = scores[rule];
  final asked = previous is Map ? (previous['asked'] as num).toInt() : 0;
  final right = previous is Map ? (previous['correct'] as num).toInt() : 0;
  return {
    ...scores,
    rule: {
      'asked': asked + 1,
      'correct': right + (correct ? 1 : 0),
      'updatedAt': now,
    },
  };
}

bool validTajweedScores(Object? value) {
  if (value is! Map) return false;
  for (final entry in value.values) {
    if (entry is! Map) return false;
    final asked = entry['asked'];
    final correct = entry['correct'];
    if (!_isInt(asked) ||
        !_isInt(correct) ||
        (asked as num) < 0 ||
        (correct as num) < 0 ||
        correct > asked ||
        entry['updatedAt'] is! String) {
      return false;
    }
  }
  return true;
}

/// `{asked, correct}` summed over the family's rules ('all' sums everything).
Json tajweedAccuracy(Json scores, String family) {
  final rules = family == 'all'
      ? quizzableRules
      : tajweedFamilies
          .where((item) => item.id == family)
          .expand((item) => item.rules)
          .toList();
  var asked = 0;
  var correct = 0;
  for (final rule in rules) {
    final entry = scores[rule];
    if (entry is Map) {
      asked += (entry['asked'] as num).toInt();
      correct += (entry['correct'] as num).toInt();
    }
  }
  return {'asked': asked, 'correct': correct};
}
