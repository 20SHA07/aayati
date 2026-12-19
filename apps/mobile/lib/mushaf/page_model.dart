// Madani Mushaf page model — parsed from packages/quran-data
// assets/quran-pages-v1/<n>.json. Mirrors the schema the web reader uses
// (reader.tsx fetchMushafPage): words carry both the QCF glyph code and the
// canonical Uthmani text; charType 'end' entries are ayah-end markers, not
// recitable words; specialLines are surah headers / basmala rows.
import 'dart:convert';

class MushafWord {
  const MushafWord({
    required this.id,
    required this.position,
    required this.charType,
    this.code,
    required this.text,
    required this.lineNumber,
    required this.chapterId,
    required this.verseId,
    this.fontPage,
  });

  /// Page-file global id (not the canonical word ordinal — use [wordKey]).
  final int id;
  final int position;
  final String charType; // 'word' | 'end'
  final String? code;    // glyph text in the page font (absent for text scripts)
  final String text;     // canonical Uthmani text
  final int lineNumber;  // 1..15
  final int chapterId;
  final int verseId;

  /// Set when the glyph lives in another page's font (tajweed font script).
  final int? fontPage;

  bool get isWord => charType == 'word';
  bool get isEndMarker => charType == 'end';
  String get wordKey => '$chapterId:$verseId:$position';

  factory MushafWord.fromJson(Map<String, dynamic> json) => MushafWord(
        id: (json['id'] as num).toInt(),
        position: (json['position'] as num).toInt(),
        charType: json['charType'] as String,
        code: json['code'] as String?,
        text: json['text'] as String,
        lineNumber: (json['lineNumber'] as num).toInt(),
        chapterId: (json['chapterId'] as num).toInt(),
        verseId: (json['verseId'] as num).toInt(),
        fontPage: (json['fontPage'] as num?)?.toInt(),
      );
}

class MushafSpecialLine {
  const MushafSpecialLine({
    required this.lineNumber,
    required this.kind,
    required this.chapterId,
  });

  final int lineNumber;
  final String kind; // 'surah-header' | 'basmala'
  final int chapterId;

  factory MushafSpecialLine.fromJson(Map<String, dynamic> json) =>
      MushafSpecialLine(
        lineNumber: (json['lineNumber'] as num).toInt(),
        kind: json['kind'] as String,
        chapterId: (json['chapterId'] as num).toInt(),
      );
}

class MushafPage {
  MushafPage({
    required this.pageNumber,
    required this.firstVerse,
    required this.lastVerse,
    required this.words,
    required this.specialLines,
    this.centeredLines,
    this.linesPerPage = 15,
  });

  static const int lineCount = 15;

  final int pageNumber;

  /// Verse references like "1:1" / "1:7".
  final String firstVerse;
  final String lastVerse;
  final List<MushafWord> words;
  final List<MushafSpecialLine> specialLines;

  /// Ayah lines the print centres; when absent the caller falls back to the
  /// qpc-v1 centring table (pages 1–2) or nothing for other scripts.
  final List<int>? centeredLines;
  final int linesPerPage;

  late final Map<int, List<MushafWord>> wordsByLine = () {
    final lines = <int, List<MushafWord>>{};
    for (final word in words) {
      (lines[word.lineNumber] ??= []).add(word);
    }
    return lines;
  }();

  late final Map<int, MushafSpecialLine> specialByLine = {
    for (final line in specialLines) line.lineNumber: line,
  };

  List<MushafWord> get recitableWords =>
      words.where((word) => word.isWord).toList();

  factory MushafPage.fromJson(Map<String, dynamic> json, int expectedPage,
      {int linesPerPage = lineCount}) {
    final pageNumber = (json['pageNumber'] as num).toInt();
    if (pageNumber != expectedPage) {
      throw FormatException(
          'Quran page mismatch: expected $expectedPage, got $pageNumber');
    }
    final words = (json['words'] as List<dynamic>)
        .map((w) => MushafWord.fromJson(w as Map<String, dynamic>))
        .toList();
    for (final word in words) {
      if (word.lineNumber < 1 || word.lineNumber > linesPerPage) {
        throw FormatException('Unexpected Quran page data');
      }
    }
    return MushafPage(
      pageNumber: pageNumber,
      firstVerse: json['firstVerse'] as String,
      lastVerse: json['lastVerse'] as String,
      words: words,
      specialLines: ((json['specialLines'] ?? const []) as List<dynamic>)
          .map((l) => MushafSpecialLine.fromJson(l as Map<String, dynamic>))
          .toList(),
      centeredLines: (json['centeredLines'] as List<dynamic>?)
          ?.map((line) => (line as num).toInt())
          .toList(),
      linesPerPage: linesPerPage,
    );
  }

  factory MushafPage.parse(String json, int expectedPage,
          {int linesPerPage = lineCount}) =>
      MushafPage.fromJson(
          jsonDecode(json) as Map<String, dynamic>, expectedPage,
          linesPerPage: linesPerPage);
}
