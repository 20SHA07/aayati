/// Conservative text alignment, not pronunciation or recitation assessment.
/// Supply Quran words in reading order, beginning at the selected verse. Extend
/// the reference with the adjacent page before it is needed. Each ASR utterance
/// must retain one stable ID across cumulative partials and its single final.
/// Partials are replaceable; only final transcripts confirm canonical words.
/// A hypothesis stops at its first unresolved word. Later words must be heard
/// again after a correction; omitted words are never crossed or filled in.
/// A long word anchored by a neighbouring exact match may be accepted with a
/// bounded spelling difference; everything else still requires exact forms.
/// One clipped or spurious token at the very start of an utterance may be
/// stepped over when the following words re-anchor exactly.
/// A repeated phrase may re-anchor farther back than a single repeated word
/// when several consecutive exact words prove the restart. Partial matches
/// remain replaceable, but a word heard in a partial of this or the previous
/// utterance is never reported skipped or different by a final that the
/// recognizer's forced commit truncated.
///
/// Ported line-by-line from `src/recitation-alignment.ts`.
library;

import 'dart:convert';
import 'dart:math';

import 'package:unorm_dart/unorm_dart.dart' as unorm;

class RecitationReferenceWord {
  final int id;
  final int chapterId;
  final int verseId;
  final int position;
  final String text;

  const RecitationReferenceWord({
    required this.id,
    required this.chapterId,
    required this.verseId,
    required this.position,
    required this.text,
  });

  factory RecitationReferenceWord.fromJson(Map<String, dynamic> json) =>
      RecitationReferenceWord(
        id: (json['id'] as num).toInt(),
        chapterId: (json['chapterId'] as num).toInt(),
        verseId: (json['verseId'] as num).toInt(),
        position: (json['position'] as num).toInt(),
        text: json['text'] as String,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'position': position,
        'chapterId': chapterId,
        'verseId': verseId,
        'text': text,
      };
}

class TranscriptUpdate {
  final String utteranceId;
  final String text;
  final bool isFinal;

  /// This final was ended by a forced cut that can land inside a word, so its
  /// last word may be clipped or garbled. A single unexplained trailing token
  /// is then never reported; the word it stood for is treated as cut.
  final bool hardCut;

  const TranscriptUpdate({
    required this.utteranceId,
    required this.text,
    required this.isFinal,
    this.hardCut = false,
  });

  factory TranscriptUpdate.fromJson(Map<String, dynamic> json) =>
      TranscriptUpdate(
        utteranceId: json['utteranceId'] as String,
        text: json['text'] as String,
        isFinal: json['isFinal'] as bool,
        hardCut: json['hardCut'] == true,
      );

  Map<String, dynamic> toJson() => {
        'utteranceId': utteranceId,
        'text': text,
        'isFinal': isFinal,
        if (hardCut) 'hardCut': true,
      };
}

/// Describes a transcript difference, not a pronunciation or tajweed judgment.
class RecitationIssue {
  /// 'skipped' | 'different' | 'extra'
  final String kind;
  final String wordKey;
  final String heardText;

  const RecitationIssue({
    required this.kind,
    required this.wordKey,
    required this.heardText,
  });

  Map<String, dynamic> toJson() =>
      {'kind': kind, 'wordKey': wordKey, 'heardText': heardText};
}

class AlignmentOptions {
  /// Lookahead used to identify an omitted word, never to cross it. Default: 3.
  /// Zero disables omission classification; progression is always sequential.
  final int? maxSkipWords;

  /// Nearby previously read words available for repetition/correction. Default: 8.
  final int? maxBacktrackWords;

  /// How many clipped or spurious tokens an utterance may open with before the
  /// re-anchoring words, still never a search past unknown leading text.
  /// Skips beyond the first require every skipped token to be a non-reference
  /// word and a stronger anchor of minSkipEvidenceWords + 1 exact words.
  /// Default: 3.
  final int? maxLeadingSkipTokens;

  /// Farther-back previously read words available for a repeat that is anchored
  /// by at least minSkipEvidenceWords consecutive exact words. Default: 40.
  final int? maxPhraseBacktrackWords;

  /// In continuePastIssues mode only, how far ahead of the cursor an utterance
  /// may re-anchor when the recognizer skipped past unrecited words entirely.
  /// The jump needs minSkipEvidenceWords + 1 consecutive exact words at the
  /// landing position and reports every crossed word as skipped on a final.
  /// Default: 24. Zero disables.
  final int? maxFollowJumpWords;

  /// At least this many exact later words are needed to identify an omission. Default: 2.
  final int? minSkipEvidenceWords;

  /// Reject unusually large utterances rather than silently truncate them. Default: 240.
  final int? maxTranscriptTokens;

  /// Accept a token that differs from the expected word by at most this many
  /// edits when anchored by a neighbouring exact match. 0 disables. Default: 2.
  final int? maxNearMatchEdits;

  /// When false (default) a likely omission or substitution holds the position
  /// until the word is heard; when true the word is reported as an issue and
  /// alignment continues with the later exact words.
  final bool? continuePastIssues;

  /// Settle a word before its phrase ends: a word that stayed matched through
  /// this many consecutive distinct partial transcripts of one utterance is
  /// reported in stableWordKeys. Credit is still the final's job; this only
  /// lets a caller show and count words sooner. 0 (default) disables.
  final int? stablePartialUpdates;

  /// Words at the end of the matched run that cannot settle yet, because the
  /// newest words are the ones a later partial is most likely to revise.
  /// Default: 1.
  final int? stableHoldBackWords;

  /// Normalized forms of every canonical word. When provided, a near-match may
  /// also be accepted when the token's distance from the reference form is
  /// made entirely of substitutions between acoustically confused letter
  /// classes and the token is not itself a canonical word. Absent, behaviour
  /// is unchanged.
  final Set<String>? knownWords;

  const AlignmentOptions({
    this.maxSkipWords,
    this.maxBacktrackWords,
    this.maxLeadingSkipTokens,
    this.maxPhraseBacktrackWords,
    this.maxFollowJumpWords,
    this.minSkipEvidenceWords,
    this.maxTranscriptTokens,
    this.maxNearMatchEdits,
    this.continuePastIssues,
    this.stablePartialUpdates,
    this.stableHoldBackWords,
    this.knownWords,
  });
}

class AlignmentSnapshot {
  final String? utteranceId;

  /// All words confirmed by completed utterances in this aligner session.
  final List<String> confirmedWordKeys;

  /// Replaceable exact matches from the current partial, excluding confirmed words.
  final List<String> tentativeWordKeys;

  /// Exact matches from the current utterance, including repeated words.
  final List<String> matchedWordKeys;

  /// Latest match, unfinished prefix, or expected word when held at an uncertainty.
  /// May move back for a repeat; an unresolved omission always takes priority.
  final String? activeWordKey;
  final String? partialWordKey;

  /// Next expected position, including an earlier repeated word needing repair.
  final String? nextWordKey;

  /// Earliest likely omitted word. Partial evidence is replaceable; a final
  /// omission remains blocked until this word is matched in new evidence.
  final String? blockedWordKey;

  /// Compatibility list containing only blockedWordKey, when present.
  final List<String> skippedWordKeys;
  final int ignoredTokenCount;
  final bool uncertain;

  /// Actionable evidence from a final transcript. New partial uncertainty never
  /// creates an issue. A final issue remains until its held word is heard.
  final RecitationIssue? issue;

  /// All final issues of the current or last utterance in reference order.
  final List<RecitationIssue> issues;

  /// True when this aligner continues past issues instead of holding.
  final bool continuesPastIssues;

  /// Words of the open utterance that stayed matched across stablePartialUpdates
  /// partials, excluding confirmed words. Empty when disabled or after a final.
  final List<String> stableWordKeys;

  const AlignmentSnapshot({
    required this.utteranceId,
    required this.confirmedWordKeys,
    required this.tentativeWordKeys,
    required this.matchedWordKeys,
    required this.activeWordKey,
    required this.partialWordKey,
    required this.nextWordKey,
    required this.blockedWordKey,
    required this.skippedWordKeys,
    required this.ignoredTokenCount,
    required this.uncertain,
    required this.issue,
    required this.issues,
    required this.continuesPastIssues,
    required this.stableWordKeys,
  });

  Map<String, dynamic> toJson() => {
        'utteranceId': utteranceId,
        'confirmedWordKeys': confirmedWordKeys,
        'tentativeWordKeys': tentativeWordKeys,
        'matchedWordKeys': matchedWordKeys,
        'activeWordKey': activeWordKey,
        'partialWordKey': partialWordKey,
        'nextWordKey': nextWordKey,
        'blockedWordKey': blockedWordKey,
        'skippedWordKeys': skippedWordKeys,
        'ignoredTokenCount': ignoredTokenCount,
        'uncertain': uncertain,
        'issue': issue?.toJson(),
        'issues': issues.map((item) => item.toJson()).toList(),
        'continuesPastIssues': continuesPastIssues,
        'stableWordKeys': stableWordKeys,
      };
}

class _PreparedWord {
  final RecitationReferenceWord word;
  final String key;
  final Set<String> forms;
  const _PreparedWord(this.word, this.key, this.forms);
}

class _ExactMatch {
  final int referenceCount;
  final int tokenCount;
  const _ExactMatch(this.referenceCount, this.tokenCount);
}

class _AlignmentAttempt {
  final Set<int> matches;
  int? blockedIndex;
  int? activeIndex;
  int? partialIndex;
  int nextCursor;
  int ignoredTokens;
  RecitationIssue? issue;
  List<RecitationIssue> issues;

  /// Reference position where a final stopped with tokens left unexplained.
  int? stopIndex;

  /// A final re-anchored later in its tokens before any ordinary match.
  bool leadingReanchor = false;

  /// Reference position whose word a final left cut off: only a prefix of at
  /// least three letters was heard before the phrase ended.
  int? cutIndex;
  _AlignmentAttempt({
    required this.matches,
    required this.blockedIndex,
    required this.activeIndex,
    required this.partialIndex,
    required this.nextCursor,
    required this.ignoredTokens,
    required this.issue,
    required this.issues,
  });
}

final RegExp _arabicMarks =
    RegExp('[\\u0610-\\u061a\\u064b-\\u065f\\u0670\\u06d6-\\u06ed]');
final RegExp _arabicLetters = RegExp(
    '[^\\u0621-\\u063a\\u0641-\\u064a\\u066e-\\u066f\\u0671-\\u06d3\\u06fa-\\u06fc]');
const List<String> _istiatha = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const List<String> _basmala = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
final List<List<String>> _recitationPreambles = [
  _istiatha,
  [..._istiatha, ..._basmala],
  _basmala,
];

/// Removes vocalization and presentation differences without deleting lexical
/// consonants. In particular, ta marbuta and ha remain distinct.
String normalizeArabic(String text) {
  // These miniature Quran letters are lexical, unlike ordinary vowel/stop
  // signs: dropping the high yeh turns إبراهيم into إبراهم. Keep their
  // consonants before removing the remaining recitation annotations.
  return unorm.nfkc(text.replaceAll('ۧ', 'ي').replaceAll('ۨ', 'ن'))
      .replaceAll(_arabicMarks, '')
      .replaceAll('ـ', '')
      .replaceAll(RegExp('[\\u0623\\u0625\\u0622\\u0671]'), 'ا')
      .replaceAll('ى', 'ي')
      .replaceAll('ی', 'ي')
      .replaceAll('ک', 'ك')
      .replaceAll('ءا', 'ا')
      .replaceAll(_arabicLetters, '');
}

/// Key independent of page boundaries and ASR tokenization.
String referenceWordKey(RecitationReferenceWord word) =>
    '${word.chapterId}:${word.verseId}:${word.position}';

/// Word-key form accepting the canonical triple directly.
String wordKeyOf(int chapterId, int verseId, int position) =>
    '$chapterId:$verseId:$position';

Set<String> orthographicForms(String text) {
  // Uthmani spelling sometimes omits a written alif (العٰلمين), but other
  // dagger alifs retain the modern spelling without expansion (الرحمٰن).
  // Keep both narrowly derived forms instead of deleting all alifs globally.
  // Small waw/yeh after pronoun heh are elongation signs (لهۥ / بهۦ),
  // not extra consonants. Elsewhere their full spelling may be lexical,
  // e.g. داوۥد / يستحيۦ. Derive only forms justified by the actual glyphs;
  // never use edit distance or erase arbitrary waw/yeh from heard text.
  // A final hamza seated on waw before a silent alif is written as a plain
  // hamza in modern spelling: after a dagger alif ـٰٓؤُاْ is ـاء (ٱلضُّعَفَٰٓؤُاْ /
  // الضعفاء), after a fatha ـَؤُاْ is ـأ (ٱلۡمَلَؤُاْ / الملأ). A damma before it
  // keeps the waw seat (ٱمۡرُؤٌاْ / امرؤ), so that ending is not rewritten.
  final expanded = text
      .replaceAllMapped(
          RegExp('(ه[\\u0640\\u064b-\\u065f]*)([\\u06e5\\u06e6])'),
          (match) => match[1]!)
      .replaceAll('ۥ', 'و')
      .replaceAll('ۦ', 'ي');
  final forms = <String>{};
  // A dagger alif over a final alif maqsura (ىٰ) only marks how the ى is read;
  // it is never a written alif. Words that also carry a real one earlier
  // (سكارى, تعالى) need that one expanded and this one not.
  String maqsura(String value) => value.replaceAllMapped(
      RegExp('(\u0649[\u064b-\u065f]*)\u0670'), (match) => match[1]!);
  // Inside a word the same pair is read as a long alif and written as one in
  // modern spelling (هَدَىٰنَا / هدانا).
  String medial(String value) => value.replaceAll(
      RegExp('\u0649[\u064b-\u065f]*\u0670[\u064b-\u065f\u06d6-\u06ed]*(?=[\u0621-\u063a\u0641-\u064a\u0671])'), 'ا');
  for (final source in [text, expanded, maqsura(text), maqsura(expanded), medial(text), medial(expanded)]) {
    final modernWaw =
        source.replaceAll(RegExp('و[\\u064b-\\u065f]*\\u0670'), 'ا');
    final modernHamza = source
        .replaceFirst(
            RegExp('\\u0670\\u0653?\\u0624[\\u064b-\\u065f]*\\u0627[\\u06df\\u0652]?\$'),
            'اء')
        .replaceFirst(
            RegExp('\\u064e\\u0624[\\u064b-\\u065f]*\\u0627[\\u06df\\u0652]?\$'),
            'َأ');
    for (final variant in [
      source,
      modernWaw,
      source.replaceAll('ٰ', 'ا'),
      modernWaw.replaceAll('ٰ', 'ا'),
      modernHamza,
      modernHamza.replaceAll('ٰ', 'ا'),
    ]) {
      forms.add(normalizeArabic(variant));
    }
  }
  // A marked final alif after a fatha is silent when reading on (لَّٰكِنَّا۠ هُوَ),
  // so the word is right without it. Not أَنَا۠: ان is a different common word.
  if (RegExp('\\u064e\\u0627[\\u06e0\\u0652\\u06df][\\u06d6-\\u06dc]*\$').hasMatch(text)) {
    final always = RegExp('^[وف]?انا\$');
    for (final form in forms.toList()) {
      if (form.length > 3 && form.endsWith('ا') && !always.hasMatch(form)) {
        forms.add(form.substring(0, form.length - 1));
      }
    }
  }
  forms.remove('');
  return forms;
}

final RegExp _tokenSeparator = RegExp(
    '[^\\u0621-\\u063a\\u0640-\\u065f\\u0670-\\u06d3\\u06d6-\\u06ed\\u06fa-\\u06fc]+',
    unicode: true);

List<String> transcriptTokens(String text) {
  // Punctuation and foreign text separate words, never glue their neighbors.
  return unorm
      .nfkc(text)
      .split(_tokenSeparator)
      .map(normalizeArabic)
      .where((token) => token.isNotEmpty)
      .toList();
}

int _boundedOption(int? value, int fallback, int minimum, int maximum) {
  if (value == null) return fallback;
  if (value < minimum || value > maximum) {
    throw RangeError(
        'Alignment option must be an integer between $minimum and $maximum');
  }
  return value;
}

/// Optimal-string-alignment edit distance: Levenshtein plus one adjacent
/// transposition. Early exits once the answer provably exceeds the budget.
int _editDistance(String a, String b, int budget) {
  if ((a.length - b.length).abs() > budget) return budget + 1;
  List<int>? previous;
  var current = List<int>.generate(b.length + 1, (j) => j);
  for (var i = 1; i <= a.length; i += 1) {
    final row = <int>[i];
    var rowMin = i;
    for (var j = 1; j <= b.length; j += 1) {
      var cost =
          current[j - 1] + (a.codeUnitAt(i - 1) == b.codeUnitAt(j - 1) ? 0 : 1);
      cost = min(cost, min(current[j] + 1, row[j - 1] + 1));
      if (previous != null &&
          i > 1 &&
          j > 1 &&
          a.codeUnitAt(i - 1) == b.codeUnitAt(j - 2) &&
          a.codeUnitAt(i - 2) == b.codeUnitAt(j - 1)) {
        cost = min(cost, previous[j - 2] + 1);
      }
      row.add(cost);
      rowMin = min(rowMin, cost);
    }
    if (rowMin > budget) return budget + 1;
    previous = current;
    current = row;
  }
  return current[b.length];
}

/// Letter classes the acoustic model confuses; a substitution inside a class
/// costs half an edit. Alef/hamza and yeh variants are already folded by
/// normalizeArabic, so they need no class.
const _confusionGroups = ['قكغخ', 'تط', 'دض', 'ذزظ', 'ثسص', 'حه', 'عء', 'رل'];
final Map<String, int> _confusionClass = () {
  final map = <String, int>{};
  for (var index = 0; index < _confusionGroups.length; index += 1) {
    for (final letter in _confusionGroups[index].split('')) {
      final existing = map[letter];
      if (existing != null && existing != index) {
        throw StateError('Overlapping confusion class: $letter');
      }
      map[letter] = index;
    }
  }
  return map;
}();

/// Levenshtein in half-units: insertion/deletion cost 2, substitution costs 1
/// when both letters share a confusion class and 2 otherwise. Budgets and the
/// early-exit bound are in the same half-units.
int _confusionDistance(String a, String b, int budget) {
  if ((a.length - b.length).abs() * 2 > budget) return budget + 1;
  var previous = List<int>.generate(b.length + 1, (j) => j * 2);
  for (var i = 1; i <= a.length; i += 1) {
    final row = <int>[i * 2];
    var rowMin = i * 2;
    for (var j = 1; j <= b.length; j += 1) {
      final ca = a.substring(i - 1, i);
      final same = ca == b.substring(j - 1, j);
      final sub = same
          ? 0
          : _confusionClass.containsKey(ca) &&
                  _confusionClass[ca] ==
                      _confusionClass[b.substring(j - 1, j)]
              ? 1
              : 2;
      final cost =
          min(previous[j - 1] + sub, min(previous[j] + 2, row[j - 1] + 2));
      row.add(cost);
      rowMin = min(rowMin, cost);
    }
    if (rowMin > budget) return budget + 1;
    previous = row;
  }
  return previous[b.length];
}

int _compareWords(RecitationReferenceWord a, RecitationReferenceWord b) {
  return a.chapterId - b.chapterId != 0
      ? a.chapterId - b.chapterId
      : (a.verseId - b.verseId != 0
          ? a.verseId - b.verseId
          : a.position - b.position);
}

class _Current {
  final String id;
  int baseCursor;
  String signature;
  bool final_;
  _Current(this.id, this.baseCursor, this.signature, this.final_);
}

class QuranTranscriptAligner {
  List<_PreparedWord> _words = [];
  Map<String, int> _keys = {};
  Map<String, Set<int>> _formOwners = {};
  final Set<int> _confirmed = {};
  int? _blockedIndex;
  RecitationIssue? _committedIssue;

  /// Word the last committed final cut off mid-word; valid for the next
  /// utterance only.
  int? _cutIndex;
  final Set<String> _retiredIds = {};
  int _cursor = 0;
  int? _committedActiveIndex;
  _Current? _current;
  _AlignmentAttempt? _attempt;
  Set<int> _partialMatches = {};
  Set<int> _previousPartialMatches = {};
  Map<int, int> _partialStreaks = {};
  Set<int> _stableMatches = {};
  final int _stableUpdates;
  final int _stableHoldBack;
  final int _maxSkip;
  final int _maxBacktrack;
  final int _maxLeadingSkip;
  final int _maxPhraseBacktrack;
  final int _maxFollowJump;
  final int _minSkipEvidence;
  final int _maxTokens;
  final int _maxNearEdits;
  final bool _continuePast;
  final Set<String>? _knownWords;

  QuranTranscriptAligner(List<RecitationReferenceWord> referenceWords,
      [AlignmentOptions options = const AlignmentOptions()])
      : _stableUpdates = _boundedOption(options.stablePartialUpdates, 0, 0, 6),
        _stableHoldBack = _boundedOption(options.stableHoldBackWords, 1, 0, 6),
        _maxSkip = _boundedOption(options.maxSkipWords, 3, 0, 8),
        _maxBacktrack = _boundedOption(options.maxBacktrackWords, 8, 0, 24),
        _maxLeadingSkip =
            _boundedOption(options.maxLeadingSkipTokens, 3, 0, 8),
        _maxPhraseBacktrack =
            _boundedOption(options.maxPhraseBacktrackWords, 40, 0, 120),
        _maxFollowJump =
            _boundedOption(options.maxFollowJumpWords, 24, 0, 60),
        _minSkipEvidence =
            _boundedOption(options.minSkipEvidenceWords, 2, 2, 6),
        _maxTokens = _boundedOption(options.maxTranscriptTokens, 240, 8, 1000),
        _maxNearEdits = _boundedOption(options.maxNearMatchEdits, 2, 0, 2),
        _continuePast = options.continuePastIssues == true,
        _knownWords = options.knownWords {
    addReferenceWords(referenceWords);
  }

  /// Append ordered adjacent-page words; overlapping canonical keys deduplicate.
  /// Adding references never itself confirms or advances a recited word.
  void addReferenceWords(List<RecitationReferenceWord> referenceWords) {
    // Validate the complete extension before committing it. A malformed page
    // must not leave the reference half-appended if its caller retries.
    final prepared = [..._words];
    final keys = Map<String, int>.of(_keys);
    for (final supplied in referenceWords) {
      if (supplied.chapterId < 1 ||
          supplied.chapterId > 114 ||
          supplied.verseId < 1 ||
          supplied.position < 1) {
        throw ArgumentError(
            'Reference words require integer IDs and valid canonical positions');
      }
      final word = supplied;
      final key = referenceWordKey(word);
      final existing = keys[key];
      if (existing != null) {
        if (prepared[existing].word.text != word.text) {
          throw StateError('Conflicting reference text for $key');
        }
        continue;
      }
      final previous = prepared.isEmpty ? null : prepared.last.word;
      if (previous != null && _compareWords(previous, word) >= 0) {
        throw StateError(
            'Reference extensions must remain in Quran reading order');
      }
      final forms = orthographicForms(word.text);
      if (forms.isEmpty) {
        throw ArgumentError('Reference $key contains no Arabic word');
      }
      keys[key] = prepared.length;
      prepared.add(_PreparedWord(word, key, forms));
    }
    final formOwners = <String, Set<int>>{};
    for (var index = 0; index < prepared.length; index += 1) {
      for (final form in prepared[index].forms) {
        formOwners.putIfAbsent(form, () => {}).add(index);
      }
    }
    _keys = keys;
    _words = prepared;
    _formOwners = formOwners;
  }

  AlignmentSnapshot update(TranscriptUpdate update) {
    if (update.utteranceId.isEmpty) {
      throw ArgumentError('A stable utteranceId is required');
    }
    // A final is immutable. Late packets from a retired utterance must not
    // replace newer partials, reopen old text, or confirm it a second time.
    if (_retiredIds.contains(update.utteranceId)) return getSnapshot();
    if (_current?.id != update.utteranceId) {
      if (_current != null) _retiredIds.add(_current!.id);
      final issueIndex = _committedIssue != null && !_continuePast
          ? _keys[_committedIssue!.wordKey]
          : null;
      final baseCursor = <int>[
        _cursor,
        _blockedIndex ?? _cursor,
        issueIndex ?? _cursor,
      ].reduce((a, b) => a < b ? a : b);
      _current =
          _Current(update.utteranceId, baseCursor, '', false);
      _attempt = null;
      _previousPartialMatches = _partialMatches;
      _partialMatches = {};
      _partialStreaks = {};
      _stableMatches = {};
    }
    final tokens = transcriptTokens(update.text);
    final signature = jsonEncode([tokens, update.isFinal]);
    if (signature == _current!.signature) return getSnapshot();
    _current!.signature = signature;
    _current!.final_ = update.isFinal;
    // Refuse excessive input as uncertain; truncation could hide a correction
    // at the end and falsely confirm the beginning of a revised transcript.
    _attempt = tokens.length > _maxTokens
        ? _AlignmentAttempt(
            matches: {},
            blockedIndex: _blockedIndex,
            activeIndex: null,
            partialIndex: null,
            nextCursor: _cursor,
            ignoredTokens: tokens.length,
            issue: _committedIssue,
            issues: [],
          )
        : _align(tokens, _current!.baseCursor, update.isFinal,
            hardCut: update.isFinal && update.hardCut);
    if (update.isFinal) {
      if (_continuePast) {
        // A forced-commit final can drop words its own partials already heard.
        // Rescued words were heard, so they confirm instead of reporting.
        final heard = {..._partialMatches, ..._previousPartialMatches};
        final remaining = _attempt!.issues.where((item) {
          if (item.kind == 'extra') return true;
          final index = _keys[item.wordKey];
          return index == null || !heard.contains(index);
        }).toList();
        if (remaining.length != _attempt!.issues.length) {
          for (final item in _attempt!.issues) {
            if (item.kind == 'extra') continue;
            final index = _keys[item.wordKey];
            if (index != null && heard.contains(index)) {
              _attempt!.matches.add(index);
            }
          }
          _attempt!.issues = remaining;
        }
        // A junk prefix can make the final match nothing at all while this
        // utterance's own partials already anchored cleanly. Retry the final
        // from the earliest token that exact-matches the lowest partial-matched
        // word so ordinary rules handle what follows — a near-match inside the
        // phrase can still confirm and a genuine issue is still reported. If
        // no such token exists or the retry still matches nothing, adopt the
        // partial matches — never a word the final itself flagged — as
        // confirmed evidence, the same rescue as a truncated final above.
        // A final that only re-anchored later in its tokens prefers the same
        // partial-anchored retry, which keeps more of its own words.
        if (_attempt!.matches.isEmpty || _attempt!.leadingReanchor) {
          final partialIndices = _partialMatches
              .where((index) => index >= _current!.baseCursor)
              .toList();
          if (partialIndices.length >= _minSkipEvidence) {
            final lowest =
                partialIndices.reduce((a, b) => a < b ? a : b);
            _AlignmentAttempt? retried;
            var dropped = 0;
            for (var s = 1;
                s <= tokens.length - _minSkipEvidence && retried == null;
                s += 1) {
              if (_exactMatch(lowest, s, tokens) != null) {
                retried = _align(tokens.sublist(s), _current!.baseCursor, true);
                dropped = s;
              }
            }
            if (retried != null && retried.matches.isNotEmpty) {
              retried.ignoredTokens += dropped;
              _attempt = retried;
            } else if (_attempt!.matches.isEmpty) {
              final flagged = _attempt!.issues
                  .map((item) => _keys[item.wordKey])
                  .whereType<int>()
                  .toSet();
              final adopted = partialIndices
                  .where((index) => !flagged.contains(index))
                  .toList();
              if (adopted.length >= _minSkipEvidence) {
                _attempt!.matches.addAll(adopted);
                final furthest =
                    adopted.reduce((a, b) => a > b ? a : b) + 1;
                if (furthest > _attempt!.nextCursor) {
                  _attempt!.nextCursor = furthest;
                }
              }
            }
          }
        }
        // A final that stopped early can still have heard, in this
        // utterance's partials, the words right where it stopped. Adopt the
        // unbroken run of them — never a word the final flagged — when at
        // least minSkipEvidence agree. A word after a gap is left for the
        // overlapping next utterance; the cursor never passes an unheard word.
        final stop = _attempt!.stopIndex;
        if (stop != null && _attempt!.matches.isNotEmpty) {
          final flagged = _attempt!.issues
              .map((item) => _keys[item.wordKey])
              .whereType<int>()
              .toSet();
          var end = stop;
          while (_partialMatches.contains(end) && !flagged.contains(end)) {
            end += 1;
          }
          if (end - stop >= _minSkipEvidence) {
            for (var index = stop; index < end; index += 1) {
              _attempt!.matches.add(index);
            }
            if (end > _attempt!.nextCursor) _attempt!.nextCursor = end;
          }
        }
        _attempt!.issue =
            _attempt!.issues.isEmpty ? null : _attempt!.issues.first;
      }
      for (final index in _attempt!.matches) {
        _confirmed.add(index);
      }
      _blockedIndex = _attempt!.blockedIndex;
      _committedIssue = _attempt!.issue;
      _cutIndex = _attempt!.cutIndex;
      _cursor =
          _cursor > _attempt!.nextCursor ? _cursor : _attempt!.nextCursor;
      if (_attempt!.activeIndex != null && _attempt!.partialIndex == null) {
        _committedActiveIndex = _attempt!.activeIndex;
      }
      _retiredIds.add(update.utteranceId);
    } else {
      _partialMatches.addAll(_attempt!.matches);
      if (_stableUpdates > 0) {
        _trackStableWords(_attempt!.matches.toList()..sort());
      }
    }
    return getSnapshot();
  }

  /// The reciter chose to reveal the held word and move on. Release the hold
  /// without crediting that word: the position moves past it, later speech is
  /// followed again from the next word, and any review flag the journal already
  /// holds for it stays. Does nothing when nothing is held.
  AlignmentSnapshot skipHeldWord() {
    final issueIndex = _committedIssue != null && !_continuePast
        ? _keys[_committedIssue!.wordKey]
        : null;
    final held = _attempt?.blockedIndex ?? _blockedIndex ?? issueIndex;
    if (held == null) return getSnapshot();
    _blockedIndex = null;
    _committedIssue = null;
    if (held + 1 > _cursor) _cursor = held + 1;
    _committedActiveIndex = held;
    _attempt = null;
    final current = _current;
    if (current != null && !current.final_) {
      // The open utterance keeps going: re-align its cumulative text from the next word.
      current.baseCursor = _cursor;
      current.signature = '';
      _partialMatches = {};
      _partialStreaks = {};
      _stableMatches = {};
    }
    return getSnapshot();
  }

  /// One distinct partial: extend the run of each matched word, drop words the
  /// partial no longer matches, and settle those held long enough and early
  /// enough in the matched run. Once settled a word stays until the final.
  void _trackStableWords(List<int> matched) {
    final present = matched.toSet();
    _partialStreaks.removeWhere((index, _) => !present.contains(index));
    for (var position = 0; position < matched.length; position += 1) {
      final index = matched[position];
      final streak = (_partialStreaks[index] ?? 0) + 1;
      _partialStreaks[index] = streak;
      if (streak >= _stableUpdates &&
          matched.length - 1 - position >= _stableHoldBack) {
        _stableMatches.add(index);
      }
    }
  }

  AlignmentSnapshot getSnapshot() {
    final attempt = _attempt;
    final tentative = _current?.final_ ?? false
        ? <int>{}
        : {...(attempt?.matches ?? <int>{})}
            .where((index) => !_confirmed.contains(index))
            .toSet();
    final blockedIndex = attempt != null ? attempt.blockedIndex : _blockedIndex;
    final issue = attempt != null ? attempt.issue : _committedIssue;
    List<String> keysOf(Iterable<int> indices) {
      final sorted = indices.toList()..sort();
      return sorted.map((index) => _words[index].key).toList();
    }

    final issues =
        _continuePast ? (attempt?.issues ?? const <RecitationIssue>[]) : (issue != null ? [issue] : const <RecitationIssue>[]);
    // In continue-past-issues mode a reported word is informational only: it
    // never rewinds the active position or the next expected word.
    final issueIndex =
        issue != null && !_continuePast ? _keys[issue.wordKey] : null;
    final int? activeIndex = blockedIndex ??
        issueIndex ??
        attempt?.partialIndex ??
        attempt?.activeIndex ??
        _committedActiveIndex;
    final forwardCursor = _cursor > (attempt?.nextCursor ?? _cursor)
        ? _cursor
        : (attempt?.nextCursor ?? _cursor);
    final nextCursor = <int>[
      forwardCursor,
      blockedIndex ?? forwardCursor,
      issueIndex ?? forwardCursor,
    ].reduce((a, b) => a < b ? a : b);
    return AlignmentSnapshot(
      utteranceId: _current?.id,
      confirmedWordKeys: keysOf(_confirmed),
      tentativeWordKeys: keysOf(tentative),
      matchedWordKeys: keysOf(attempt?.matches ?? const <int>{}),
      activeWordKey: activeIndex == null
          ? null
          : (activeIndex < _words.length ? _words[activeIndex].key : null),
      partialWordKey: attempt?.partialIndex == null
          ? null
          : (attempt!.partialIndex! < _words.length
              ? _words[attempt.partialIndex!].key
              : null),
      nextWordKey: nextCursor < _words.length ? _words[nextCursor].key : null,
      blockedWordKey: blockedIndex == null ? null : _words[blockedIndex].key,
      skippedWordKeys: _continuePast
          ? issues
              .where((item) => item.kind == 'skipped')
              .map((item) => item.wordKey)
              .toList()
          : (blockedIndex == null ? const <String>[] : keysOf([blockedIndex])),
      ignoredTokenCount: attempt?.ignoredTokens ?? 0,
      uncertain: issue != null ||
          blockedIndex != null ||
          (attempt?.ignoredTokens ?? 0) > 0 ||
          attempt?.partialIndex != null,
      issue: issues.isEmpty
          ? null
          : RecitationIssue(
              kind: issues.first.kind,
              wordKey: issues.first.wordKey,
              heardText: issues.first.heardText),
      issues: issues
          .map((item) => RecitationIssue(
              kind: item.kind,
              wordKey: item.wordKey,
              heardText: item.heardText))
          .toList(),
      continuesPastIssues: _continuePast,
      stableWordKeys: _current?.final_ ?? false
          ? const <String>[]
          : keysOf(_stableMatches.where((index) => !_confirmed.contains(index))),
    );
  }

  Set<String> _joinedReferenceForms(int start, int count) {
    var forms = <String>{''};
    for (var index = start; index < start + count; index += 1) {
      if (index >= _words.length) return {};
      final next = <String>{};
      for (final prefix in forms) {
        for (final form in _words[index].forms) {
          next.add(prefix + form);
        }
      }
      forms = next;
    }
    return forms;
  }

  _ExactMatch? _exactMatch(
      int referenceIndex, int tokenIndex, List<String> tokens) {
    // Prefer ordinary boundaries, but tolerate ASR splitting a clitic or
    // merging up to three adjacent canonical words. Never edit consonants.
    for (var total = 2; total <= 6; total += 1) {
      for (var referenceCount = 1; referenceCount <= 3; referenceCount += 1) {
        final tokenCount = total - referenceCount;
        if (tokenCount < 1 ||
            tokenCount > 3 ||
            tokenIndex + tokenCount > tokens.length ||
            referenceIndex + referenceCount > _words.length) {
          continue;
        }
        if (_joinedReferenceForms(referenceIndex, referenceCount).contains(
            tokens.sublist(tokenIndex, tokenIndex + tokenCount).join(''))) {
          return _ExactMatch(referenceCount, tokenCount);
        }
      }
    }
    return null;
  }

  int _anchorLength(int referenceIndex, int tokenIndex, List<String> tokens) {
    var matched = 0;
    var r = referenceIndex;
    var t = tokenIndex;
    while (t < tokens.length && matched < _minSkipEvidence) {
      final match = _exactMatch(r, t, tokens);
      if (match == null) break;
      matched += match.referenceCount;
      r += match.referenceCount;
      t += match.tokenCount;
    }
    return matched;
  }

  _ExactMatch _consecutiveMatch(
      int referenceIndex, int tokenIndex, List<String> tokens) {
    var r = referenceIndex;
    var t = tokenIndex;
    while (t < tokens.length) {
      final match = _exactMatch(r, t, tokens);
      if (match == null) break;
      r += match.referenceCount;
      t += match.tokenCount;
    }
    return _ExactMatch(r - referenceIndex, t - tokenIndex);
  }

  // A correctly recited long word can still arrive with a slightly wrong
  // spelling. Accept a small edit only when the word is anchored — the
  // previous reference word already matched, or the next word matches exactly
  // — and the token is not itself a different canonical word in the
  // reference. Near matches never feed omission or backtrack evidence.
  _ExactMatch? _nearMatch(int referenceIndex, int tokenIndex,
      List<String> tokens, _AlignmentAttempt result) {
    if (_maxNearEdits == 0) return null;
    final word =
        referenceIndex < _words.length ? _words[referenceIndex] : null;
    final token = tokenIndex < tokens.length ? tokens[tokenIndex] : null;
    if (word == null || token == null) return null;
    final anchored = (referenceIndex > 0 &&
            (_confirmed.contains(referenceIndex - 1) ||
                result.matches.contains(referenceIndex - 1))) ||
        _exactMatch(referenceIndex + 1, tokenIndex + 1, tokens) != null;
    if (!anchored) return null;
    final owners = _formOwners[token];
    if (owners != null && owners.any((index) => index != referenceIndex)) {
      return null;
    }
    for (final form in word.forms) {
      if (token.length < 4 || form.length < 4) continue;
      final budget =
          min(_maxNearEdits, max(form.length, token.length) >= 7 ? 2 : 1);
      if (_editDistance(form, token, budget) <= budget) {
        return _ExactMatch(1, 1);
      }
      // Recognizer confusions inside letter classes are cheaper than real
      // mistakes, but only non-words may use the discount: a token that is
      // itself a canonical word is treated as a genuine substitution.
      final known = _knownWords;
      if (known != null &&
          !known.contains(token) &&
          _confusionDistance(form, token, budget * 2) <= budget * 2) {
        return _ExactMatch(1, 1);
      }
    }
    return null;
  }

  ({int offset, int evidencePosition})? _omissionGap(
      int referenceIndex, int tokenIndex, List<String> tokens,
      [int? beforeIndex]) {
    final before = beforeIndex ?? _words.length;
    final evidencePositions = [tokenIndex];
    if (tokenIndex + 1 < tokens.length &&
        _exactMatch(referenceIndex, tokenIndex + 1, tokens) == null) {
      evidencePositions.add(tokenIndex + 1);
    }
    for (final evidencePosition in evidencePositions) {
      for (var offset = 1;
          offset <= _maxSkip && referenceIndex + offset < before;
          offset += 1) {
        if (_anchorLength(referenceIndex + offset, evidencePosition, tokens) >=
            _minSkipEvidence) {
          return (offset: offset, evidencePosition: evidencePosition);
        }
      }
    }
    return null;
  }

  ({int position, int token})? _laterAnchor(
      int referenceIndex, int tokenIndex, List<String> tokens) {
    final needed = _minSkipEvidence + 1;
    final limit = _words.length < referenceIndex + _maxFollowJump + 1
        ? _words.length
        : referenceIndex + _maxFollowJump + 1;
    for (var token = tokenIndex + 1; token + needed <= tokens.length; token += 1) {
      for (var position = referenceIndex; position < limit; position += 1) {
        if (_consecutiveMatch(position, token, tokens).referenceCount >= needed) {
          return (position: position, token: token);
        }
      }
    }
    return null;
  }

  int? _omissionEvidence(int referenceIndex, int tokenIndex, List<String> tokens,
      [int? beforeIndex]) {
    return _omissionGap(referenceIndex, tokenIndex, tokens, beforeIndex)
        ?.evidencePosition;
  }

  _AlignmentAttempt _align(List<String> tokens, int baseCursor, bool isFinal,
      {bool hardCut = false}) {
    // The forward frontier never loses existing credit. A repair may begin
    // behind it, but cannot consume new words before the held word is heard.
    final result = _AlignmentAttempt(
      matches: {},
      blockedIndex: _blockedIndex,
      activeIndex: null,
      partialIndex: null,
      nextCursor: _cursor,
      ignoredTokens: 0,
      issue: _continuePast ? null : _committedIssue,
      issues: [],
    );
    var r = baseCursor;
    var t = 0;
    while (t < tokens.length) {
      var match = _exactMatch(r, t, tokens);
      final expected = r < _words.length ? _words[r].word : null;
      final chapterStart =
          expected?.verseId == 1 && expected?.position == 1;
      final initialOpening = t == 0 &&
          baseCursor == 0 &&
          _confirmed.isEmpty &&
          result.matches.isEmpty;
      final chapterBoundary = chapterStart &&
          expected!.chapterId != 9 &&
          r > 0 &&
          r == result.nextCursor &&
          _words[r - 1].word.chapterId + 1 == expected.chapterId &&
          (_confirmed.contains(r - 1) || result.matches.contains(r - 1));
      if (match == null &&
          (initialOpening || chapterBoundary) &&
          result.blockedIndex == null &&
          result.issue == null) {
        // Recognized recitation openers are not words of the selected verse.
        // Accept only these complete literal phrases, and only when followed
        // by two exact words at the current position.
        final preambles =
            initialOpening ? _recitationPreambles : [_basmala];
        for (final preamble in preambles) {
          if (chapterStart &&
              expected!.chapterId == 9 &&
              !identical(preamble, _istiatha)) {
            continue;
          }
          var matches = true;
          for (var index = 0; index < preamble.length; index += 1) {
            if (t + index >= tokens.length ||
                tokens[t + index] != preamble[index]) {
              matches = false;
              break;
            }
          }
          if (!matches) continue;
          if (_anchorLength(r, t + preamble.length, tokens) < 2) continue;
          t += preamble.length;
          match = _exactMatch(r, t, tokens);
          break;
        }
      }
      if (match != null && r > 0 && _maxBacktrack > 0) {
        // The next word can also occur in a recently recited phrase. Prefer a
        // known backward phrase only when its exact continuation explains more
        // of this transcript than the forward match. A tie still reads forward;
        // a single repeated word cannot establish this stronger context.
        var best = _consecutiveMatch(r, t, tokens);
        var bestIndex = r;
        if (best.tokenCount < tokens.length - t) {
          final backtrackFloor = max(_maxBacktrack, _maxPhraseBacktrack);
          for (var previous = r - 1;
              previous >= (r - backtrackFloor > 0 ? r - backtrackFloor : 0);
              previous -= 1) {
            final known = _confirmed.contains(previous) ||
                result.matches.contains(previous);
            if (!known) continue;
            final backward = _consecutiveMatch(previous, t, tokens);
            if (backward.referenceCount >= _minSkipEvidence &&
                backward.tokenCount > best.tokenCount) {
              best = backward;
              bestIndex = previous;
            }
          }
        }
        if (bestIndex != r) {
          r = bestIndex;
          match = _exactMatch(r, t, tokens);
        }
      }
      if (match == null) {
        // Repeated/corrected nearby phrases take priority over jumping ahead.
        // A single already-seen word can repeat without consuming a new word.
        final repeatFloor = max(_maxBacktrack, _maxPhraseBacktrack);
        for (var previous = r - 1;
            previous >= (r - repeatFloor > 0 ? r - repeatFloor : 0);
            previous -= 1) {
          final repeated = _exactMatch(previous, t, tokens);
          if (repeated == null) continue;
          final known = _confirmed.contains(previous) ||
              result.matches.contains(previous);
          // Past the near range a repeat needs a known phrase anchored by
          // consecutive exact words; a lone far word is not trusted.
          if (previous < r - _maxBacktrack) {
            if (known &&
                _anchorLength(previous, t, tokens) >= _minSkipEvidence) {
              r = previous;
              match = repeated;
              break;
            }
            continue;
          }
          if (known ||
              _anchorLength(previous, t, tokens) >= _minSkipEvidence) {
            r = previous;
            match = repeated;
            break;
          }
        }
      }
      if (match == null) {
        // A repeat can stop before its old endpoint and resume new speech.
        // Move forward only when that speech actually matches, no repair is
        // pending, and the tokens do not establish an error inside the repeat.
        // An unknown word must retain the repeated position for classification.
        if (r < result.nextCursor &&
            result.blockedIndex == null &&
            result.issue == null) {
          final forward = _exactMatch(result.nextCursor, t, tokens);
          if (forward != null &&
              _omissionEvidence(r, t, tokens, result.nextCursor) == null &&
              _anchorLength(r, t + 1, tokens) < _minSkipEvidence) {
            r = result.nextCursor;
            match = forward;
          }
        }
      }
      if (match == null) match = _nearMatch(r, t, tokens, result);
      if (match == null &&
          t == 0 &&
          tokens.length > 1 &&
          result.matches.isEmpty &&
          _maxLeadingSkip > 0) {
        // A phrase the recognizer cut mid-speech (forced commit plus its carried
        // overlap) can open with clipped or spurious tokens. Step over up to
        // maxLeadingSkip of them — smallest k first — only when the words after
        // clearly re-anchor. For k = 1: at least minSkipEvidence exact words
        // re-reading recently confirmed text, or — for a token that is not
        // itself any reference word — the expected position, possibly as a
        // near match whose follower is exact. Farther back than maxBacktrack
        // the re-read needs one more exact word of evidence, matching the
        // phrase-backtrack rule above. For k >= 2 every skipped token must be
        // non-reference and the anchor needs minSkipEvidence + 1 exact words,
        // at the cursor or at a confirmed position behind. This stays a bounded
        // prefix skip, never a search past unknown leading text.
        var skip = 0;
        final limit =
            _maxLeadingSkip < tokens.length - 1 ? _maxLeadingSkip : tokens.length - 1;
        bool anchoredAt(int index, int k, int needed) =>
            _consecutiveMatch(index, k, tokens).referenceCount >= needed;
        for (var k = 1; k <= limit && skip == 0; k += 1) {
          if (k > 1) {
            var clean = true;
            for (var i = 0; i < k && clean; i += 1) {
              if (_formOwners.containsKey(tokens[i])) clean = false;
            }
            if (!clean) break;
          }
          final needed = k == 1 ? _minSkipEvidence : _minSkipEvidence + 1;
          var behind = false;
          final floor = max(_maxBacktrack, _maxPhraseBacktrack);
          for (var previous = r - 1;
              previous >= (r - floor > 0 ? r - floor : 0) && !behind;
              previous -= 1) {
            final threshold = previous >= r - _maxBacktrack
                ? needed
                : (needed > _minSkipEvidence + 1 ? needed : _minSkipEvidence + 1);
            if (_confirmed.contains(previous) &&
                anchoredAt(previous, k, threshold)) {
              behind = true;
            }
          }
          if (behind) {
            skip = k;
            break;
          }
          if (k == 1) {
            // A clipped expected word may also re-anchor as a near match, but
            // only when the token after it is the next word exactly — a
            // confirmed predecessor alone must not let leading text slide in.
            final nearAnchored = _nearMatch(r, 1, tokens, result) != null &&
                _exactMatch(r + 1, 2, tokens) != null;
            if (!_formOwners.containsKey(tokens[0]) &&
                (anchoredAt(r, 1, _minSkipEvidence) || nearAnchored)) {
              skip = 1;
            } else if (anchoredAt(r, 1, _minSkipEvidence + 1)) {
              // The carried overlap is often a real word — the one before the
              // cut. Step over it too when the expected position then reads
              // on for minSkipEvidence + 1 exact words.
              skip = 1;
            }
          } else if (anchoredAt(r, k, needed)) {
            skip = k;
          }
        }
        if (skip > 0) {
          t = skip;
          continue;
        }
      }
      if (match == null &&
          t == 0 &&
          r == _cutIndex &&
          result.matches.isEmpty &&
          result.issue == null &&
          result.blockedIndex == null) {
        // The previous final was cut inside this word. The new phrase either
        // opens on the words right after it, or opens on the word's leftover
        // pieces (one or two tokens) and then carries on. That is the
        // recognizer's cut, not an omission — count the word. Leftover pieces
        // need one more exact word of proof.
        var remnant = -1;
        for (var k = 0; k <= 2 && remnant < 0; k += 1) {
          final proven = k == 0
              ? _anchorLength(r + 1, 0, tokens) >= _minSkipEvidence
              : _consecutiveMatch(r + 1, k, tokens).referenceCount >=
                  _minSkipEvidence + 1;
          if (proven) remnant = k;
        }
        if (remnant >= 0) {
          result.matches.add(r);
          result.activeIndex = r;
          result.ignoredTokens += remnant;
          t = remnant;
          r += 1;
          if (r > result.nextCursor) result.nextCursor = r;
          continue;
        }
      }
      if (match == null && _continuePast) {
        // The same omission evidence that would hold the position instead
        // reports the word and resumes at the anchor: a wrongly flagged or
        // genuinely missed word stays reviewable while the reciter continues.
        final gap = _omissionGap(r, t, tokens);
        if (gap != null) {
          if (isFinal) {
            result.issues.add(RecitationIssue(
              kind: gap.evidencePosition == t ? 'skipped' : 'different',
              wordKey: _words[r].key,
              heardText: tokens[t],
            ));
            for (var crossed = r + 1; crossed < r + gap.offset; crossed += 1) {
              result.issues.add(RecitationIssue(
                  kind: 'skipped',
                  wordKey: _words[crossed].key,
                  heardText: tokens[t]));
            }
            result.issue = result.issues.isEmpty ? null : result.issues.first;
          }
          r += gap.offset;
          t = gap.evidencePosition;
          continue;
        }
        // One unexpected token before two exact expected words is an added
        // word; in this mode it costs the token, not the following words.
        if (_anchorLength(r, t + 1, tokens) >= _minSkipEvidence) {
          if (isFinal) {
            result.issues.add(RecitationIssue(
                kind: 'extra',
                wordKey: _words[r].key,
                heardText: tokens[t]));
            result.issue = result.issues.isEmpty ? null : result.issues.first;
          }
          t += 1;
          continue;
        }
        // The recognizer can jump past unrecited words entirely — farther than
        // the omission lookahead reaches — leaving the cursor permanently
        // behind in keep-following mode. Re-anchor at the nearest position
        // ahead proven by minSkipEvidence + 1 consecutive exact words, and on
        // a final report every crossed word as skipped so it stays reviewable.
        if (_maxFollowJump > 0) {
          var jumped = false;
          final limit = _words.length < r + _maxFollowJump + 1
              ? _words.length
              : r + _maxFollowJump + 1;
          for (var position = r + _maxSkip + 1;
              position < limit;
              position += 1) {
            if (_consecutiveMatch(position, t, tokens).referenceCount <
                _minSkipEvidence + 1) {
              continue;
            }
            if (isFinal) {
              for (var crossed = r; crossed < position; crossed += 1) {
                result.issues.add(RecitationIssue(
                    kind: 'skipped',
                    wordKey: _words[crossed].key,
                    heardText: tokens[t]));
              }
              result.issue =
                  result.issues.isEmpty ? null : result.issues.first;
            }
            r = position;
            jumped = true;
            break;
          }
          if (jumped) continue;
        }
        // A long forced-commit final can garble adjacent words and then read
        // on cleanly. Rather than discard the rest, step over unexplained
        // tokens to the nearest later token that opens minSkipEvidence + 1
        // consecutive exact words, at or ahead of the cursor within the
        // follow-jump bound. Crossed words are reported; an insertion that
        // crosses no word is an added word, except before any match, where it
        // is usually audio carried over from the previous forced commit.
        if (isFinal && _maxFollowJump > 0) {
          final landing = _laterAnchor(r, t, tokens);
          if (landing != null) {
            if (landing.position == r) {
              if (result.matches.isNotEmpty) {
                result.issues.add(RecitationIssue(
                    kind: 'extra', wordKey: _words[r].key, heardText: tokens[t]));
              }
            } else {
              for (var crossed = r; crossed < landing.position; crossed += 1) {
                result.issues.add(RecitationIssue(
                    kind: crossed == r ? 'different' : 'skipped',
                    wordKey: _words[crossed].key,
                    heardText: tokens[t]));
              }
            }
            result.issue = result.issues.isEmpty ? null : result.issues.first;
            if (result.matches.isEmpty) result.leadingReanchor = true;
            result.ignoredTokens += landing.token - t;
            r = landing.position;
            t = landing.token;
            continue;
          }
        }
      }
      if (match == null && !_continuePast) {
        // Exact later context can establish a likely omission, but cannot
        // advance over it. End this hypothesis at the first unresolved word.
        final evidencePosition = _omissionEvidence(r, t, tokens);
        // A pending final issue owns this repair attempt. A different failed
        // restart must not give its compatibility blocker another position.
        if (evidencePosition != null && result.issue == null) {
          result.blockedIndex = r;
          if (isFinal) {
            result.issue = RecitationIssue(
              kind: evidencePosition == t ? 'skipped' : 'different',
              wordKey: _words[r].key,
              heardText: tokens[t],
            );
          }
        }
        // One unexpected token before two exact expected words is an added
        // word. Those later words provide context only; none earn credit until
        // a fresh retry supplies the held word without the extra token.
        if (isFinal &&
            result.issue == null &&
            _anchorLength(r, t + 1, tokens) >= _minSkipEvidence) {
          result.issue = RecitationIssue(
            kind: 'extra',
            wordKey: _words[r].key,
            heardText: tokens[t],
          );
        }
        // Beyond the single-word lookahead the position would otherwise stay
        // behind in silence while the reciter reads on. Two cases still prove
        // the held word was missed: several words replaced one for one before
        // the text resumes exactly, or the speech reading on from a later
        // position for minSkipEvidence + 1 consecutive exact words. Either
        // holds here with a report; nothing ahead is credited.
        if (isFinal &&
            result.issue == null &&
            result.blockedIndex == null &&
            r < _words.length) {
          String? kind;
          for (var k = 2; k <= _maxSkip && kind == null; k += 1) {
            if (_anchorLength(r + k, t + k, tokens) >= _minSkipEvidence) {
              kind = 'different';
            }
          }
          if (kind == null && _maxFollowJump > 0) {
            final limit = _words.length < r + _maxFollowJump + 1
                ? _words.length
                : r + _maxFollowJump + 1;
            for (var position = r + 1;
                position < limit && kind == null;
                position += 1) {
              if (_consecutiveMatch(position, t, tokens).referenceCount >=
                  _minSkipEvidence + 1) {
                kind = 'skipped';
              }
            }
            if (kind == null) {
              final landing = _laterAnchor(r, t, tokens);
              if (landing != null && landing.position > r) kind = 'different';
            }
          }
          if (kind != null) {
            result.blockedIndex = r;
            result.issue = RecitationIssue(
                kind: kind, wordKey: _words[r].key, heardText: tokens[t]);
          }
        }
      }
      if (match != null) {
        for (var index = r; index < r + match.referenceCount; index += 1) {
          result.matches.add(index);
        }
        result.activeIndex = r + match.referenceCount - 1;
        r += match.referenceCount;
        t += match.tokenCount;
        result.nextCursor =
            result.nextCursor > r ? result.nextCursor : r;
        if (result.blockedIndex != null &&
            result.matches.contains(result.blockedIndex)) {
          result.blockedIndex = null;
        }
        if (_continuePast) {
          // Hearing the flagged word repairs a skipped or substituted report;
          // an extra word is not retracted by the expected word still matching.
          final open = result.issues
              .where((item) =>
                  item.kind == 'extra' ||
                  !result.matches.contains(_keys[item.wordKey]))
              .toList();
          if (open.length != result.issues.length) {
            result.issues = open;
            result.issue = open.isEmpty ? null : open.first;
          }
        } else if (result.issue != null &&
            result.matches.contains(_keys[result.issue!.wordKey])) {
          result.issue = null;
        }
        continue;
      }
      // The unfinished final word may itself be split into several ASR tokens.
      // Treat the complete suffix as replaceable partial evidence without
      // confirming any of that word.
      final prefix = tokens.sublist(t).join('');
      final unfinished = tokens.length - t <= 3 &&
          prefix.length >= 2 &&
          (r < _words.length
              ? _words[r].forms.any(
                  (form) => form.length > prefix.length && form.startsWith(prefix))
              : false);
      if (!isFinal && unfinished) {
        result.partialIndex = r;
      } else {
        result.ignoredTokens += tokens.length - t;
        result.activeIndex = r;
        if (isFinal) result.stopIndex = r;
        // At a phrase ending there may be no later anchor. Two exact words in
        // this utterance and one complete unexpected word still identify the
        // held position. Truncated prefixes and isolated later canonical words
        // remain uncertain; they cannot distinguish a cutoff from an omission.
        var couldBeLaterWord = false;
        for (var index = r + 1; index <= r + _maxSkip; index += 1) {
          if (_exactMatch(index, t, tokens) != null) {
            couldBeLaterWord = true;
            break;
          }
        }
        // A word cut off at the phrase end: a heard prefix of three letters or
        // more, or on a hard cut one unexplained token standing where it was.
        final garbledByCut = hardCut &&
            tokens.length - t == 1 &&
            !couldBeLaterWord &&
            result.blockedIndex == null &&
            result.issue == null;
        if (isFinal &&
            r < _words.length &&
            ((unfinished && prefix.length >= 3) || garbledByCut)) {
          result.cutIndex = r;
        }
        if (isFinal &&
            result.issue == null &&
            !unfinished &&
            !hardCut &&
            r < _words.length &&
            tokens.length - t == 1 &&
            result.matches.length >= _minSkipEvidence &&
            !couldBeLaterWord) {
          final newIssue = RecitationIssue(
            kind: 'different',
            wordKey: _words[r].key,
            heardText: tokens[t],
          );
          if (_continuePast) {
            result.issues.add(newIssue);
            result.issue = result.issues.isEmpty ? null : result.issues.first;
          } else {
            result.issue = newIssue;
          }
        }
      }
      break;
    }
    return result;
  }
}
