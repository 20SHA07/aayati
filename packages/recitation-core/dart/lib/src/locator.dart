/// Ported line-by-line from `src/recitation-locator.ts`.
library;

import 'package:unorm_dart/unorm_dart.dart' as unorm;

import '../quran_word_index.dart';
import 'alignment.dart';

class RecitationLocation {
  final String wordKey;
  final String endWordKey;
  final int wordCount;

  /// One final containing only the heard tokens that exactly located this
  /// passage. Consolidation preserves words split by an ASR endpoint. No Quran
  /// text is added.
  final List<TranscriptUpdate> replay;

  /// Includes rejected attempts, so late packets cannot reopen them after
  /// locking.
  final List<String> consumedUtteranceIds;

  /// True when the lock came from a partial transcript: its utterance is not
  /// consumed, so its own final still reaches the aligner afterward.
  final bool? provisional;

  const RecitationLocation({
    required this.wordKey,
    required this.endWordKey,
    required this.wordCount,
    required this.replay,
    required this.consumedUtteranceIds,
    this.provisional,
  });

  Map<String, dynamic> toJson() => {
        'wordKey': wordKey,
        'endWordKey': endWordKey,
        'wordCount': wordCount,
        'replay': replay.map((item) => item.toJson()).toList(),
        'consumedUtteranceIds': consumedUtteranceIds,
        if (provisional != null) 'provisional': provisional,
      };
}

class RecitationLocatorSnapshot {
  /// 'listening' | 'ambiguous' | 'not-found' | 'located'
  final String status;
  final RecitationLocation? match;

  const RecitationLocatorSnapshot({required this.status, this.match});

  Map<String, dynamic> toJson() => {
        'status': status,
        if (match != null) 'match': match!.toJson(),
      };
}

class _PreparedCorpus {
  final List<Set<String>> forms;
  final List<String> keys;
  final Map<String, List<int>> firstForms;
  final Set<int> chapterStarts;
  final int maxFormLength;
  const _PreparedCorpus({
    required this.forms,
    required this.keys,
    required this.firstForms,
    required this.chapterStarts,
    required this.maxFormLength,
  });
}

class _Candidate {
  final int start;
  final int end;
  final List<String> tokens;
  const _Candidate(this.start, this.end, this.tokens);
}

final Expando<_PreparedCorpus> _prepared = Expando('_prepared');
const int _minWords = 3;
// A partial may lock the position only on this many exactly matched words —
// far above any ambiguous common phrase.
const int _partialMinWords = 5;
const int _maxTokens = 240;
// Retain all accepted IDs rather than evicting old ones and allowing a replay.
// An extraordinary four-thousand-final search requires a new microphone start.
const int _maxFinals = 4096;
const List<String> _istiatha = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const List<String> _basmala = ['بسم', 'الله', 'الرحمن', 'الرحيم'];

final RegExp _tokenSeparator = RegExp(
    '[^\\u0621-\\u063a\\u0640-\\u065f\\u0670-\\u06d3\\u06d6-\\u06ed\\u06fa-\\u06fc]+',
    unicode: true);
final RegExp _anyLetter = RegExp(r'\p{L}', unicode: true);
final RegExp _nonArabicStrip =
    RegExp(r'\p{Script=Arabic}|\u0640', unicode: true);

List<String> _tokenize(String text) {
  return unorm
      .nfkc(text)
      .split(_tokenSeparator)
      .map(normalizeArabic)
      .where((token) => token.isNotEmpty)
      .toList();
}

_PreparedCorpus _prepare(List<String> corpus) {
  final existing = _prepared[corpus];
  if (existing != null) return existing;
  final keys = <String>[];
  final chapterStarts = <int>{};
  for (var chapter = 0; chapter < verseWordCounts.length; chapter++) {
    if (chapter > 0 && chapter != 8) chapterStarts.add(keys.length);
    final verses = verseWordCounts[chapter];
    for (var verse = 0; verse < verses.length; verse++) {
      for (var position = 1; position <= verses[verse]; position++) {
        keys.add('${chapter + 1}:${verse + 1}:$position');
      }
    }
  }
  if (corpus.length != keys.length) {
    throw StateError(
        'Starting-position search requires the complete Quran word reference');
  }
  final firstForms = <String, List<int>>{};
  var maxFormLength = 0;
  final forms = <Set<String>>[];
  for (var ordinal = 0; ordinal < corpus.length; ordinal++) {
    final text = corpus[ordinal];
    final wordForms = orthographicForms(text);
    if (wordForms.isEmpty) {
      throw ArgumentError('Quran reference words must contain Arabic text');
    }
    for (final form in wordForms) {
      if (form.length > maxFormLength) maxFormLength = form.length;
      (firstForms[form] ??= []).add(ordinal);
    }
    forms.add(wordForms);
  }
  final result = _PreparedCorpus(
    forms: forms,
    keys: keys,
    firstForms: firstForms,
    chapterStarts: chapterStarts,
    maxFormLength: maxFormLength,
  );
  _prepared[corpus] = result;
  return result;
}

Set<String> _joinedForms(
    List<Set<String>> forms, int start, int count) {
  var values = <String>{''};
  for (var index = start; index < start + count; index++) {
    if (index >= forms.length) return {};
    final word = forms[index];
    final next = <String>{};
    for (final prefix in values) {
      for (final form in word) {
        next.add(prefix + form);
      }
    }
    values = next;
  }
  return values;
}

class _Step {
  final int words;
  final int tokens;
  const _Step(this.words, this.tokens);
}

/// Same exact split/join allowance as the local aligner. No edit distance,
/// substring recovery, dropped consonants, or omitted Quran words.
List<_Step> _steps(List<Set<String>> forms, int reference,
    List<String> tokens, int token) {
  final result = <_Step>[];
  for (var total = 2; total <= 6; total++) {
    for (var words = 1; words <= 3; words++) {
      final consumed = total - words;
      if (consumed < 1 ||
          consumed > 3 ||
          token + consumed > tokens.length ||
          reference + words > forms.length) {
        continue;
      }
      if (_joinedForms(forms, reference, words)
          .contains(tokens.sublist(token, token + consumed).join(''))) {
        result.add(_Step(words, consumed));
      }
    }
  }
  return result;
}

/// This is never a general token skip. The complete path before this position
/// has matched every canonical word, placing it at an adjacent chapter's start.
/// Keep the same literal four tokens and two-word anchor as the local aligner.
int? _boundaryOpener(_PreparedCorpus corpus, int start, int reference,
    List<String> tokens, int token) {
  if (reference <= start || !corpus.chapterStarts.contains(reference)) {
    return null;
  }
  for (var index = 0; index < _basmala.length; index++) {
    if (token + index >= tokens.length ||
        tokens[token + index] != _basmala[index]) {
      return null;
    }
  }
  final after = token + _basmala.length;
  var nextReference = reference;
  var nextToken = after;
  while (nextToken < tokens.length && nextReference - reference < 2) {
    final step = _steps(corpus.forms, nextReference, tokens, nextToken)
        .firstOrNull;
    if (step == null) return null;
    nextReference += step.words;
    nextToken += step.tokens;
  }
  return nextReference - reference >= 2 ? after : null;
}

class _State {
  final int reference;
  final int token;
  const _State(this.reference, this.token);
}

Set<int> _completeEnds(
    _PreparedCorpus corpus, int start, List<String> tokens) {
  final ends = <int>{};
  final stack = [_State(start, 0)];
  final seen = <String>{};
  while (stack.isNotEmpty) {
    final state = stack.removeLast();
    final key = '${state.reference}:${state.token}';
    if (seen.contains(key)) continue;
    seen.add(key);
    if (state.token == tokens.length) {
      ends.add(state.reference);
      continue;
    }
    final matches = _steps(corpus.forms, state.reference, tokens, state.token);
    for (final step in matches) {
      stack.add(
          _State(state.reference + step.words, state.token + step.tokens));
    }
    if (matches.isEmpty) {
      final after =
          _boundaryOpener(corpus, start, state.reference, tokens, state.token);
      if (after != null) {
        stack.add(_State(state.reference, after));
      }
    }
  }
  return ends;
}

int? _greedyEnd(_PreparedCorpus corpus, int start, List<String> tokens) {
  var reference = start;
  var token = 0;
  while (token < tokens.length) {
    final step =
        _steps(corpus.forms, reference, tokens, token).firstOrNull;
    if (step == null) {
      final after = _boundaryOpener(corpus, start, reference, tokens, token);
      if (after == null) return null;
      token = after;
      continue;
    }
    reference += step.words;
    token += step.tokens;
  }
  return reference;
}

class _PhraseOptions {
  final List<List<String>> options;
  final bool openerOnly;
  const _PhraseOptions(this.options, this.openerOnly);
}

/// Whole standard openers only. Their partial spelling remains unlocated;
/// arbitrary speech before a Quran phrase is never silently discarded.
_PhraseOptions _phraseOptions(List<String> tokens) {
  var remaining = tokens;
  final original = tokens;
  for (final opener in [_istiatha, _basmala]) {
    final joined = remaining.join('');
    final expected = opener.join('');
    if (joined.isNotEmpty && expected.startsWith(joined)) {
      return _PhraseOptions(const [], true);
    }
    var consumed = 0;
    var prefix = '';
    for (final token in remaining) {
      prefix += token;
      consumed++;
      if (prefix == expected) {
        remaining = remaining.sublist(consumed);
        break;
      }
      if (!expected.startsWith(prefix)) break;
    }
  }
  if (identical(remaining, original)) {
    return _PhraseOptions([original], false);
  }
  // Preserve canonical Basmala credit when the complete heard phrase matches
  // Al-Fatiha or An-Naml. An istiatha can never be canonical reference text.
  final options = [remaining];
  var withoutIstiatha = original;
  var consumed = 0;
  var prefix = '';
  final istiathaJoined = _istiatha.join('');
  for (final token in original) {
    prefix += token;
    consumed++;
    if (prefix == istiathaJoined) {
      withoutIstiatha = original.sublist(consumed);
      break;
    }
    if (!istiathaJoined.startsWith(prefix)) break;
  }
  // TS compares references here, and `remaining` is a fresh slice at this
  // point, so the unshift happens unconditionally — even when the content
  // equals `remaining`. Preserve that duplicate-producing behaviour.
  options.insert(0, withoutIstiatha);
  return _PhraseOptions(options, remaining.isEmpty);
}

/// Used only until a new recitation finds its first exact, unique phrase.
/// The object never relocates after locking; create another for a new session.
/// Partials are intentionally not remembered: a corrected final replaces them.
class QuranRecitationLocator {
  final _PreparedCorpus _corpus;
  final Set<String> _accepted = {};
  List<String> _buffer = [];
  RecitationLocatorSnapshot _snapshot =
      const RecitationLocatorSnapshot(status: 'listening');

  QuranRecitationLocator(List<String> corpus) : _corpus = _prepare(corpus);

  RecitationLocatorSnapshot getSnapshot() {
    final match = _snapshot.match;
    return RecitationLocatorSnapshot(
      status: _snapshot.status,
      match: match == null
          ? null
          : RecitationLocation(
              wordKey: match.wordKey,
              endWordKey: match.endWordKey,
              wordCount: match.wordCount,
              replay: match.replay
                  .map((item) => TranscriptUpdate(
                      utteranceId: item.utteranceId,
                      text: item.text,
                      isFinal: item.isFinal))
                  .toList(),
              consumedUtteranceIds: [...match.consumedUtteranceIds],
              provisional: match.provisional,
            ),
    );
  }

  RecitationLocatorSnapshot accept(TranscriptUpdate update) {
    if (update.utteranceId.isEmpty) {
      throw ArgumentError(
          'A stable utterance ID, text, and final status are required');
    }
    if (_snapshot.status == 'located' ||
        _accepted.contains(update.utteranceId)) {
      return getSnapshot();
    }
    if (!update.isFinal) {
      // A partial may lock early so the highlight does not wait for a phrase
      // final. It only looks at complete tokens — the last one is often
      // clipped mid-word — and only a strong unique match locks; anything
      // weaker simply leaves the listening snapshot untouched.
      if (_snapshot.status != 'listening' &&
          _snapshot.status != 'ambiguous') {
        return getSnapshot();
      }
      if (update.text.length > _maxTokens * 200 ||
          _anyLetter.hasMatch(
              unorm.nfkc(update.text).replaceAll(_nonArabicStrip, ''))) {
        return getSnapshot();
      }
      final tokens = _tokenize(update.text);
      if (tokens.length > _maxTokens) return getSnapshot();
      if (tokens.isNotEmpty) tokens.removeLast();
      if (tokens.isEmpty) return getSnapshot();
      final attempt = _locate([..._buffer, ...tokens], update.utteranceId);
      final attemptMatch = attempt.match;
      if (attempt.status == 'located' &&
          attemptMatch != null &&
          attemptMatch.wordCount >= _partialMinWords) {
        _snapshot = RecitationLocatorSnapshot(
          status: 'located',
          match: RecitationLocation(
            wordKey: attemptMatch.wordKey,
            endWordKey: attemptMatch.endWordKey,
            wordCount: attemptMatch.wordCount,
            replay: _provisionalReplay(
                attemptMatch, tokens.length, update.utteranceId),
            consumedUtteranceIds: [..._accepted],
            provisional: true,
          ),
        );
      }
      return getSnapshot();
    }
    if (_accepted.length >= _maxFinals) {
      _snapshot = const RecitationLocatorSnapshot(status: 'not-found');
      return getSnapshot();
    }
    _accepted.add(update.utteranceId);
    if (update.text.length > _maxTokens * 200 ||
        _anyLetter.hasMatch(
            unorm.nfkc(update.text).replaceAll(_nonArabicStrip, ''))) {
      _buffer = [];
      _snapshot = const RecitationLocatorSnapshot(status: 'not-found');
      return getSnapshot();
    }
    final tokens = _tokenize(update.text);
    if (tokens.isEmpty) return getSnapshot();
    if (tokens.length > _maxTokens) {
      _buffer = [];
      _snapshot = const RecitationLocatorSnapshot(status: 'not-found');
      return getSnapshot();
    }
    final previous = _buffer;
    _buffer = previous.length + tokens.length <= _maxTokens
        ? [...previous, ...tokens]
        : tokens;
    _snapshot = _locate(_buffer, update.utteranceId);
    if (_snapshot.status == 'not-found' &&
        previous.isNotEmpty &&
        !identical(_buffer, tokens)) {
      // A later completed utterance may restart a failed attempt. Never slice
      // within an utterance to turn unrelated surrounding speech into a match.
      _buffer = tokens;
      _snapshot = _locate(tokens, update.utteranceId);
    }
    return getSnapshot();
  }

  /// Phrases that were already final stay final. Folding them into the partial
  /// would lose them: its own final, which follows, repeats only its own words.
  List<TranscriptUpdate> _provisionalReplay(
      RecitationLocation match, int partialTokens, String utteranceId) {
    final text = match.replay[0].text;
    final tokens = text.split(' ');
    final count =
        tokens.length > partialTokens ? tokens.length - partialTokens : 0;
    final earlier = tokens.sublist(0, count);
    // A word split between the two can only be read from the joined text.
    if (earlier.isEmpty ||
        _accepted.isEmpty ||
        _greedyEnd(_corpus, _corpus.keys.indexOf(match.wordKey), earlier) ==
            null) {
      return [
        TranscriptUpdate(utteranceId: utteranceId, text: text, isFinal: false)
      ];
    }
    return [
      TranscriptUpdate(
          utteranceId: _accepted.last, text: earlier.join(' '), isFinal: true),
      TranscriptUpdate(
          utteranceId: utteranceId,
          text: tokens.sublist(count).join(' '),
          isFinal: false),
    ];
  }

  RecitationLocatorSnapshot _locate(List<String> tokens, String utteranceId) {
    final phrase = _phraseOptions(tokens);
    if (phrase.openerOnly) {
      return const RecitationLocatorSnapshot(status: 'listening');
    }
    final candidates = <_Candidate>[];
    for (final option in phrase.options) {
      final starts = <int>{};
      final prefix =
          option.sublist(0, option.length < 3 ? option.length : 3).join('');
      final strippedBasmala = tokens
          .sublist(0, tokens.length - option.length)
          .join('')
          .endsWith(_basmala.join(''));
      for (var length = 1;
          length <=
              (prefix.length < _corpus.maxFormLength
                  ? prefix.length
                  : _corpus.maxFormLength);
          length++) {
        for (final ordinal
            in _corpus.firstForms[prefix.substring(0, length)] ??
                const <int>[]) {
          starts.add(ordinal);
        }
      }
      for (final start in starts) {
        if (_corpus.keys[start] == '9:1:1' && strippedBasmala) continue;
        for (final end in _completeEnds(_corpus, start, option)) {
          candidates.add(_Candidate(start, end, option));
        }
      }
    }
    // Stripped and canonical opener interpretations ending at the same word
    // identify the same passage. Prefer the earliest fully heard canonical word.
    final passages = <String, _Candidate>{};
    for (final candidate in candidates) {
      passages['${candidate.start}:${candidate.end}'] = candidate;
    }
    if (phrase.options.length > 1) {
      for (final candidate in passages.values.toList()) {
        // The TS live map iterator skips entries removed by earlier rounds.
        if (!passages.containsKey('${candidate.start}:${candidate.end}')) {
          continue;
        }
        for (final earlier in passages.values.toList()) {
          if (earlier.end != candidate.end ||
              earlier.start >= candidate.start ||
              earlier.tokens.length <= candidate.tokens.length) {
            continue;
          }
          final prefixLength =
              earlier.tokens.length - candidate.tokens.length;
          if (earlier.tokens.sublist(0, prefixLength).join('') ==
                  _basmala.join('') &&
              earlier.tokens.sublist(prefixLength).join(' ') ==
                  candidate.tokens.join(' ')) {
            passages.remove('${candidate.start}:${candidate.end}');
            break;
          }
        }
      }
    }
    if (passages.isEmpty) {
      return const RecitationLocatorSnapshot(status: 'not-found');
    }
    if (passages.values
        .every((candidate) => candidate.end - candidate.start < _minWords)) {
      return const RecitationLocatorSnapshot(status: 'listening');
    }
    if (passages.length > 1) {
      return const RecitationLocatorSnapshot(status: 'ambiguous');
    }
    final candidate = passages.values.first;
    // A globally exact alternative tokenization must also replay under the
    // local aligner's deterministic preference before any words are credited.
    if (_greedyEnd(_corpus, candidate.start, candidate.tokens) !=
        candidate.end) {
      return const RecitationLocatorSnapshot(status: 'not-found');
    }
    return RecitationLocatorSnapshot(
      status: 'located',
      match: RecitationLocation(
        wordKey: _corpus.keys[candidate.start],
        endWordKey: _corpus.keys[candidate.end - 1],
        wordCount: candidate.end - candidate.start,
        replay: [
          TranscriptUpdate(
              utteranceId: utteranceId,
              text: candidate.tokens.join(' '),
              isFinal: true)
        ],
        consumedUtteranceIds: [..._accepted],
      ),
    );
  }
}
