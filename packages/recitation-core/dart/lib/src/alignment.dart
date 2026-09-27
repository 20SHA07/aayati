/// Conservative text alignment, not pronunciation or recitation assessment.
/// Supply Quran words in reading order, beginning at the selected verse. Extend
/// the reference with the adjacent page before it is needed. Each ASR utterance
/// must retain one stable ID across cumulative partials and its single final.
/// Partials are replaceable; only final transcripts confirm canonical words.
/// A hypothesis stops at its first unresolved word. Later words must be heard
/// again after a correction; omitted words are never crossed or filled in.
/// A long word anchored by a neighbouring exact match may be accepted with a
/// bounded spelling difference; everything else still requires exact forms.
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

  const TranscriptUpdate({
    required this.utteranceId,
    required this.text,
    required this.isFinal,
  });

  factory TranscriptUpdate.fromJson(Map<String, dynamic> json) =>
      TranscriptUpdate(
        utteranceId: json['utteranceId'] as String,
        text: json['text'] as String,
        isFinal: json['isFinal'] as bool,
      );

  Map<String, dynamic> toJson() =>
      {'utteranceId': utteranceId, 'text': text, 'isFinal': isFinal};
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

  /// At least this many exact later words are needed to identify an omission. Default: 2.
  final int? minSkipEvidenceWords;

  /// Reject unusually large utterances rather than silently truncate them. Default: 240.
  final int? maxTranscriptTokens;

  /// Accept a token that differs from the expected word by at most this many
  /// edits when anchored by a neighbouring exact match. 0 disables. Default: 2.
  final int? maxNearMatchEdits;

  const AlignmentOptions({
    this.maxSkipWords,
    this.maxBacktrackWords,
    this.minSkipEvidenceWords,
    this.maxTranscriptTokens,
    this.maxNearMatchEdits,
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
  _AlignmentAttempt({
    required this.matches,
    required this.blockedIndex,
    required this.activeIndex,
    required this.partialIndex,
    required this.nextCursor,
    required this.ignoredTokens,
    required this.issue,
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
  return unorm.nfkc(text)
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
  final modernWaw =
      text.replaceAll(RegExp('و[\\u064b-\\u065f]*\\u0670'), 'ا');
  final forms = <String>{
    ...[
      text,
      modernWaw,
      text.replaceAll('ٰ', 'ا'),
      modernWaw.replaceAll('ٰ', 'ا'),
    ].map(normalizeArabic)
  };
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

int _compareWords(RecitationReferenceWord a, RecitationReferenceWord b) {
  return a.chapterId - b.chapterId != 0
      ? a.chapterId - b.chapterId
      : (a.verseId - b.verseId != 0
          ? a.verseId - b.verseId
          : a.position - b.position);
}

class _Current {
  final String id;
  final int baseCursor;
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
  final Set<String> _retiredIds = {};
  int _cursor = 0;
  int? _committedActiveIndex;
  _Current? _current;
  _AlignmentAttempt? _attempt;
  final int _maxSkip;
  final int _maxBacktrack;
  final int _minSkipEvidence;
  final int _maxTokens;
  final int _maxNearEdits;

  QuranTranscriptAligner(List<RecitationReferenceWord> referenceWords,
      [AlignmentOptions options = const AlignmentOptions()])
      : _maxSkip = _boundedOption(options.maxSkipWords, 3, 0, 8),
        _maxBacktrack = _boundedOption(options.maxBacktrackWords, 8, 0, 24),
        _minSkipEvidence =
            _boundedOption(options.minSkipEvidenceWords, 2, 2, 6),
        _maxTokens = _boundedOption(options.maxTranscriptTokens, 240, 8, 1000),
        _maxNearEdits = _boundedOption(options.maxNearMatchEdits, 2, 0, 2) {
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
      final issueIndex =
          _committedIssue != null ? _keys[_committedIssue!.wordKey] : null;
      final baseCursor = <int>[
        _cursor,
        _blockedIndex ?? _cursor,
        issueIndex ?? _cursor,
      ].reduce((a, b) => a < b ? a : b);
      _current =
          _Current(update.utteranceId, baseCursor, '', false);
      _attempt = null;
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
          )
        : _align(tokens, _current!.baseCursor, update.isFinal);
    if (update.isFinal) {
      for (final index in _attempt!.matches) {
        _confirmed.add(index);
      }
      _blockedIndex = _attempt!.blockedIndex;
      _committedIssue = _attempt!.issue;
      _cursor =
          _cursor > _attempt!.nextCursor ? _cursor : _attempt!.nextCursor;
      if (_attempt!.activeIndex != null && _attempt!.partialIndex == null) {
        _committedActiveIndex = _attempt!.activeIndex;
      }
      _retiredIds.add(update.utteranceId);
    }
    return getSnapshot();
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

    final issueIndex = issue != null ? _keys[issue.wordKey] : null;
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
      skippedWordKeys:
          blockedIndex == null ? const [] : keysOf([blockedIndex]),
      ignoredTokenCount: attempt?.ignoredTokens ?? 0,
      uncertain: issue != null ||
          blockedIndex != null ||
          (attempt?.ignoredTokens ?? 0) > 0 ||
          attempt?.partialIndex != null,
      issue: issue == null
          ? null
          : RecitationIssue(
              kind: issue.kind,
              wordKey: issue.wordKey,
              heardText: issue.heardText),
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
    }
    return null;
  }

  int? _omissionEvidence(int referenceIndex, int tokenIndex, List<String> tokens,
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
          return evidencePosition;
        }
      }
    }
    return null;
  }

  _AlignmentAttempt _align(
      List<String> tokens, int baseCursor, bool isFinal) {
    // The forward frontier never loses existing credit. A repair may begin
    // behind it, but cannot consume new words before the held word is heard.
    final result = _AlignmentAttempt(
      matches: {},
      blockedIndex: _blockedIndex,
      activeIndex: null,
      partialIndex: null,
      nextCursor: _cursor,
      ignoredTokens: 0,
      issue: _committedIssue,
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
          for (var previous = r - 1;
              previous >= (r - _maxBacktrack > 0 ? r - _maxBacktrack : 0);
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
        for (var previous = r - 1;
            previous >= (r - _maxBacktrack > 0 ? r - _maxBacktrack : 0);
            previous -= 1) {
          final repeated = _exactMatch(previous, t, tokens);
          if (repeated == null) continue;
          final known = _confirmed.contains(previous) ||
              result.matches.contains(previous);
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
      if (match == null) {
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
        if (result.issue != null &&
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
        if (isFinal &&
            result.issue == null &&
            !unfinished &&
            r < _words.length &&
            tokens.length - t == 1 &&
            result.matches.length >= _minSkipEvidence &&
            !couldBeLaterWord) {
          result.issue = RecitationIssue(
            kind: 'different',
            wordKey: _words[r].key,
            heardText: tokens[t],
          );
        }
      }
      break;
    }
    return result;
  }
}
