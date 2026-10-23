// Dart port of packages/recitation-core/src/tashkeel.ts
// Diacritic (tashkeel) comparison for words the aligner already matched.
//
// The recognizer reports harakat only on some tokens. A word is graded only
// on the letters where the heard text actually carries a vocalic mark — an
// unmarked heard letter is silence, not a claim. Flags therefore mean
// "the engine heard different vowels", never "a vowel was missing".
import 'package:unorm_dart/unorm_dart.dart' as unorm;

import 'sessions.dart' show Json;

final RegExp _arabicMark =
    RegExp('[\\u0610-\\u061a\\u064b-\\u065f\\u0670\\u06d6-\\u06ed]');
final RegExp _arabicLetter = RegExp(
    '[\\u0621-\\u063a\\u0641-\\u064a\\u066e-\\u066f\\u0671-\\u06d3\\u06fa-\\u06fc]');
// The marks that carry vowel/sound information worth grading: tanween,
// harakat, shaddah, sukun, maddah and hamza above/below. Dagger alif (ٰ),
// small-letter annotations (ٖ-ٟ) and pause signs (ۖ+) are orthographic or
// recitation-cue marks, not vowel choices, and are never compared.
final RegExp _gradedMark = RegExp('[\\u064b-\\u0655]');
// The Uthmani script writes sukun as ۡ (U+06DF small high rounded zero) and
// tanween as small cues — ٖ (U+0656 implied kasra) and ٗ (U+0657 implied
// fatha) — all outside the graded range. They denote pronounced vowels the
// recognizer reports as ordinary harakat, so fold them onto the plain marks
// before comparing; otherwise canonical "no mark" wrongly flags correct ASR.
const Map<String, String> _markEquivalents = {'ۡ': 'ْ', 'ٖ': 'ٍ', 'ٗ': 'ً'};

class TashkeelLetter {
  TashkeelLetter(this.letter, this.marks, this.raw);
  final String letter;
  final List<String> marks;
  String raw;
  Json toJson() => {'letter': letter, 'marks': marks, 'raw': raw};
}

class TashkeelMarkDiff {
  const TashkeelMarkDiff({
    required this.letterIndex,
    required this.letter,
    required this.expected,
    required this.heard,
  });
  final int letterIndex;
  final String letter;
  final List<String> expected;
  final List<String> heard;
  Json toJson() => {
        'letterIndex': letterIndex,
        'letter': letter,
        'expected': expected,
        'heard': heard,
      };

  factory TashkeelMarkDiff.fromJson(Json json) => TashkeelMarkDiff(
        letterIndex: (json['letterIndex'] as num).toInt(),
        letter: json['letter'] as String,
        expected: (json['expected'] as List).cast<String>(),
        heard: (json['heard'] as List).cast<String>(),
      );
}

class TashkeelWordReport {
  const TashkeelWordReport({
    required this.wordKey,
    required this.heardText,
    required this.diffs,
    required this.gradedLetters,
  });
  final String wordKey;
  final String heardText;
  final List<TashkeelMarkDiff> diffs;
  final int gradedLetters;
  Json toJson() => {
        'wordKey': wordKey,
        'heardText': heardText,
        'diffs': diffs.map((d) => d.toJson()).toList(),
        'gradedLetters': gradedLetters,
      };

  factory TashkeelWordReport.fromJson(Json json) => TashkeelWordReport(
        wordKey: json['wordKey'] as String,
        heardText: json['heardText'] as String,
        diffs: (json['diffs'] as List)
            .map((d) => TashkeelMarkDiff.fromJson((d as Map).cast<String, dynamic>()))
            .toList(),
        gradedLetters: (json['gradedLetters'] as num).toInt(),
      );
}

String _normalizeLetter(String char) {
  return unorm
      .nfkc(char)
      .replaceAll(RegExp('[\\u0623\\u0625\\u0622\\u0671]'), 'ا')
      .replaceAll('ى', 'ي')
      .replaceAll('ی', 'ي')
      .replaceAll('ک', 'ك');
}

/// Split text into letters with the marks attached to each. Non-Arabic
/// characters are dropped so merged or split ASR tokens still form one
/// continuous letter stream.
List<TashkeelLetter> decomposeWord(String text) {
  final letters = <TashkeelLetter>[];
  for (final rune in unorm.nfkc(text).runes) {
    final raw = String.fromCharCode(rune);
    if (_arabicMark.hasMatch(raw)) {
      final letter = letters.lastOrNull;
      if (letter != null) {
        letter.marks.add(unorm.nfkc(raw));
        letter.raw += raw;
      }
    } else if (_arabicLetter.hasMatch(raw)) {
      letters.add(TashkeelLetter(_normalizeLetter(raw), <String>[], raw));
    }
  }
  return letters;
}

List<String> _gradedMarks(List<String> marks) => marks
    .where((mark) =>
        _gradedMark.hasMatch(mark) || _markEquivalents.containsKey(mark))
    .map((mark) => _markEquivalents[mark] ?? mark)
    .toList()
  ..sort();

bool _sameMarks(List<String> a, List<String> b) {
  if (a.length != b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

/// The orthographic spellings the aligner accepts, kept with their marks.
/// Mirrors orthographicForms(): Uthmani spellings that omit a written alif
/// get a modern expansion; the dagger alif itself is a mark and stays
/// ungraded.
List<List<TashkeelLetter>> _decomposedForms(String text) {
  final modernWaw =
      text.replaceAll(RegExp('و[\\u064b-\\u065f]*\\u0670'), 'ا');
  final variants = [
    text,
    modernWaw,
    text.replaceAll('ٰ', 'ا'),
    modernWaw.replaceAll('ٰ', 'ا'),
  ];
  final forms = <String, List<TashkeelLetter>>{};
  for (final variant in variants) {
    final letters = decomposeWord(variant);
    final skeleton = letters.map((letter) => letter.letter).join();
    if (skeleton.isNotEmpty && !forms.containsKey(skeleton)) {
      forms[skeleton] = letters;
    }
  }
  return forms.values.toList();
}

/// Earliest contiguous occurrence of the skeleton at or after [from].
int _findRun(
    List<TashkeelLetter> heard, List<TashkeelLetter> skeleton, int from) {
  for (var start = from;
      start + skeleton.length <= heard.length;
      start += 1) {
    var index = 0;
    while (index < skeleton.length &&
        heard[start + index].letter == skeleton[index].letter) {
      index += 1;
    }
    if (index == skeleton.length) return start;
  }
  return -1;
}

/// Grade each supplied word against the heard text, in reference order.
/// Words are the canonical reference words the aligner confirmed; the heard
/// text is the raw final transcript (diacritics intact). Reports cover every
/// word whose letter skeleton was found; `gradedLetters` distinguishes real
/// evidence from a silent engine.
List<TashkeelWordReport> gradeTashkeel(
    List<Json> words, String heardText) {
  final heard = decomposeWord(heardText);
  final reports = <TashkeelWordReport>[];
  var cursor = 0;
  for (final word in words) {
    _BestRun? best;
    for (final form in _decomposedForms(word['text'] as String)) {
      final start = _findRun(heard, form, cursor);
      if (start != -1 && (best == null || start < best.start)) {
        best = _BestRun(start, form);
      }
    }
    if (best == null) continue;
    final diffs = <TashkeelMarkDiff>[];
    var graded = 0;
    final heardOut = StringBuffer();
    for (var index = 0; index < best.letters.length; index += 1) {
      final heardLetter = heard[best.start + index];
      heardOut.write(heardLetter.raw);
      final heardMarks = _gradedMarks(heardLetter.marks);
      if (heardMarks.isNotEmpty) graded += 1;
      final expectedMarks = _gradedMarks(best.letters[index].marks);
      // Flag only contradictory evidence: a written mark the engine heard
      // differently or partially dropped. A mark the engine adds where the
      // canonical letter carries none is ASR notation (it emits sukun and
      // tanween liberally on unwritten letters) — not a pronunciation claim.
      if (expectedMarks.isNotEmpty &&
          heardMarks.isNotEmpty &&
          !_sameMarks(expectedMarks, heardMarks)) {
        diffs.add(TashkeelMarkDiff(
          letterIndex: index,
          letter: best.letters[index].letter,
          expected: expectedMarks,
          heard: heardMarks,
        ));
      }
    }
    reports.add(TashkeelWordReport(
      wordKey: word['key'] as String,
      heardText: heardOut.toString(),
      diffs: diffs,
      gradedLetters: graded,
    ));
    cursor = best.start + best.letters.length;
  }
  return reports;
}

class _BestRun {
  const _BestRun(this.start, this.letters);
  final int start;
  final List<TashkeelLetter> letters;
}

/// Short human-readable summary of a report's diffs, e.g. "م: ِ → َ".
String describeTashkeelDiffs(TashkeelWordReport report) {
  return report.diffs
      .map((diff) =>
          '${diff.letter}: ${diff.expected.isEmpty ? '∅' : diff.expected.join()} → ${diff.heard.join()}')
      .join('، ');
}
