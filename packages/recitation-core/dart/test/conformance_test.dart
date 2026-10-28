/// Replays the recorded TypeScript behaviour fixtures
/// (`../fixtures/conformance/*.jsonl.gz`) against this Dart port. Regenerate
/// them with `node --experimental-strip-types test/record-conformance.mjs`
/// in `packages/recitation-core` whenever the TS sources change.
library;

import 'dart:convert';
import 'dart:io';

import 'package:recitation_core/recitation_core.dart';
import 'package:test/test.dart';

final String _assetsDir = '../../quran-data/assets';

late final List<String> _referenceWords =
    loadRecitationReference(File('$_assetsDir/quran-reference-v1.json')
        .readAsStringSync());

late final Map<String, String> _tajweedWords =
    ((jsonDecode(File('$_assetsDir/tajweed-v1.json').readAsStringSync())
            as Map<String, dynamic>)['words'] as Map<String, dynamic>)
        .cast<String, String>();

// ordinal -> (chapterId, verseId, position), built once from the generated index
late final List<List<int>> _spans = () {
  final spans = <List<int>>[];
  for (var chapter = 0; chapter < verseWordCounts.length; chapter++) {
    for (var verse = 0;
        verse < verseWordCounts[chapter].length;
        verse++) {
      for (var position = 1;
          position <= verseWordCounts[chapter][verse];
          position++) {
        spans.add([chapter + 1, verse + 1, position]);
      }
    }
  }
  return spans;
}();

// Page word objects are compressed to id lists; rebuild them on demand by
// scanning page files. Page word ids are contiguous per page but do not match
// the reference ordinals, so find the page by scanning.
final Map<int, Map<String, dynamic>> _pageWordById = {};
int _nextPage = 1;

Map<String, dynamic> _pageWord(int id) {
  while (!_pageWordById.containsKey(id)) {
    final file = File('$_assetsDir/quran-pages-v1/$_nextPage.json');
    if (!file.existsSync()) {
      fail('page word id $id not found in any scanned page');
    }
    final page = jsonDecode(file.readAsStringSync()) as Map<String, dynamic>;
    for (final word in page['words'] as List<dynamic>) {
      final map = word as Map<String, dynamic>;
      _pageWordById[(map['id'] as num).toInt()] = map;
    }
    _nextPage++;
  }
  return _pageWordById[id]!;
}

Object? _inflate(Object? value) {
  if (value is Map<String, dynamic>) {
    if (value.containsKey('@wordsAsset')) return _referenceWords;
    if (value.containsKey('@tajweedAsset')) return _tajweedWords;
    if (value.containsKey('@refWords')) {
      final startId = (value['startId'] as num).toInt();
      final count = (value['count'] as num).toInt();
      return List<RecitationReferenceWord>.generate(count, (i) {
        final span = _spans[startId - 1 + i];
        return RecitationReferenceWord(
          id: startId + i,
          chapterId: span[0],
          verseId: span[1],
          position: span[2],
          text: _referenceWords[startId - 1 + i],
        );
      });
    }
    if (value.containsKey('@pageWordIds')) {
      return (value['@pageWordIds'] as List<dynamic>)
          .map((id) => RecitationReferenceWord.fromJson(
              _pageWord((id as num).toInt())))
          .toList();
    }
    // An uncompressed word object (reference- or page-file shape).
    if (value.containsKey('id') &&
        value.containsKey('chapterId') &&
        value.containsKey('verseId') &&
        value.containsKey('position') &&
        value.containsKey('text')) {
      return RecitationReferenceWord.fromJson(value);
    }
    return value;
  }
  if (value is List) {
    return value.map(_inflate).toList();
  }
  return value;
}

List<RecitationReferenceWord> _wordList(Object? value) =>
    (_inflate(value) as List<dynamic>).cast<RecitationReferenceWord>();

// Compressed tokens may also appear in recorded *results* (e.g. `take`
// returning a whole page of words). Inflate them to their raw JSON shape for
// comparison against the actual toJson output.
Object? _inflateExpected(Object? value) {
  if (value is Map<String, dynamic>) {
    if (value.containsKey('@wordsAsset')) return _referenceWords;
    if (value.containsKey('@tajweedAsset')) return _tajweedWords;
    if (value.containsKey('@refWords')) {
      final startId = (value['startId'] as num).toInt();
      final count = (value['count'] as num).toInt();
      return List<Map<String, dynamic>>.generate(count, (i) {
        final span = _spans[startId - 1 + i];
        return {
          'id': startId + i,
          'chapterId': span[0],
          'verseId': span[1],
          'position': span[2],
          'text': _referenceWords[startId - 1 + i],
        };
      });
    }
    if (value.containsKey('@pageWordIds')) {
      return (value['@pageWordIds'] as List<dynamic>)
          .map((id) => _pageWord((id as num).toInt()))
          .toList();
    }
    return value.map((k, v) => MapEntry(k, _inflateExpected(v)));
  }
  if (value is List) {
    return value.map(_inflateExpected).toList();
  }
  return value;
}

TranscriptUpdate _update(Object? value) =>
    TranscriptUpdate.fromJson(value as Map<String, dynamic>);

Set<String>? _stringSet(Object? value) {
  if (value is! Map) return null;
  if (value['@set'] is List) {
    return {for (final item in value['@set'] as List) item as String};
  }
  if (value['@knownWordsAsset'] is String) {
    return _knownWords;
  }
  return null;
}

// The recorded whole-Quran vocabulary is the orthographic forms of the
// canonical asset — see the '@knownWordsAsset' marker in conformance-hook.mjs.
late final Set<String> _knownWords = {
  for (final word in _referenceWords) ...orthographicForms(word),
};

AlignmentOptions _options(Object? value) {
  final map = (value ?? const <String, dynamic>{}) as Map<String, dynamic>;
  return AlignmentOptions(
    maxSkipWords: (map['maxSkipWords'] as num?)?.toInt(),
    maxBacktrackWords: (map['maxBacktrackWords'] as num?)?.toInt(),
    maxLeadingSkipTokens: (map['maxLeadingSkipTokens'] as num?)?.toInt(),
    maxPhraseBacktrackWords:
        (map['maxPhraseBacktrackWords'] as num?)?.toInt(),
    maxFollowJumpWords: (map['maxFollowJumpWords'] as num?)?.toInt(),
    minSkipEvidenceWords: (map['minSkipEvidenceWords'] as num?)?.toInt(),
    maxTranscriptTokens: (map['maxTranscriptTokens'] as num?)?.toInt(),
    maxNearMatchEdits: (map['maxNearMatchEdits'] as num?)?.toInt(),
    continuePastIssues: map['continuePastIssues'] as bool?,
    stablePartialUpdates: (map['stablePartialUpdates'] as num?)?.toInt(),
    stableHoldBackWords: (map['stableHoldBackWords'] as num?)?.toInt(),
    knownWords: _stringSet(map['knownWords']),
  );
}

Object _construct(String className, List<dynamic> args) {
  switch (className) {
    case 'QuranTranscriptAligner':
      return QuranTranscriptAligner(
        _wordList(args[0]),
        args.length > 1 ? _options(args[1]) : const AlignmentOptions(),
      );
    case 'RecitationReferenceWindow':
      return RecitationReferenceWindow(
        _corpus(args[0]),
        args[1] as String,
        args.length > 2 ? args[2] as String? : null,
      );
    case 'QuranRecitationLocator':
      return QuranRecitationLocator(_corpus(args[0]));
    case 'ReaderSessionJournal':
      // The recorder pins crypto.randomUUID to rec-1, rec-2, …; mirror it.
      return ReaderSessionJournal(randomId: () => 'rec-${++_uuidSeq}');
  }
  throw StateError('unknown class $className');
}

int _uuidSeq = 0;

// Ctor args arrive already inflated. The locator caches its prepared index
// per corpus List instance (Expando), so the shared `_referenceWords` object
// must be passed through as-is; re-inflating or wrapping it would re-index all
// 77k words on every construction.
List<String> _corpus(Object? value) =>
    value is List<String> ? value : (value as List).cast<String>().toList();

SessionClock _clock(Object? value) {
  final map = value as Map<String, dynamic>;
  return SessionClock(
      map['iso'] as String, (map['monotonicMs'] as num).toDouble());
}

DateTime? _date(Object? value) =>
    value == null ? null : DateTime.parse(value as String);

Object? _invokeFunction(String name, List<dynamic> args) {
  switch (name) {
    case 'normalizeArabic':
      return normalizeArabic(args[0] as String);
    case 'orthographicForms':
      return orthographicForms(args[0] as String).toList();
    case 'referenceWordKey':
      final word = args[0] as Map<String, dynamic>;
      return wordKeyOf((word['chapterId'] as num).toInt(),
          (word['verseId'] as num).toInt(), (word['position'] as num).toInt());
    case 'referenceOrdinal':
      return referenceOrdinal(args[0] as String);
    case 'parseWordKey':
      final parsed = parseWordKey(args[0] as String);
      return parsed == null
          ? null
          : {
              'chapterId': parsed.chapterId,
              'verseId': parsed.verseId,
              'position': parsed.position,
            };
    case 'getNextWordKey':
      return getNextWordKey(args[0] as String);
    case 'getWordPage':
      return getWordPage(args[0] as String);
    case 'compareWordKeys':
      return compareWordKeys(args[0] as String, args[1] as String);
    case 'getVerseWordKeys':
      return getVerseWordKeys(args[0] as String);
    case 'localDayKey':
      return localDayKey(args[0] as String);
    case 'getSessionStats':
      return getSessionStats(args[0] as Json);
    case 'getSessionPracticeMode':
      return getSessionPracticeMode(args[0] as Json);
    case 'validateRecitationSession':
      return validateRecitationSession(args[0]);
    case 'recoverInterruptedSession':
      return recoverInterruptedSession(args[0] as Json);
    case 'getReviewHistory':
      return getReviewHistory((args[0] as List).cast<Json>(), _date(args[1]));
    case 'getProgressStats':
      return getProgressStats((args[0] as List).cast<Json>(),
          (args[1] as List).cast<Json>(), _date(args[2]));
    case 'getProgressStatsForPeriod':
      return getProgressStatsForPeriod(
          (args[0] as List).cast<Json>(),
          (args[1] as List).cast<Json>(),
          _date(args[2])!,
          _date(args[3]));
    case 'getGoalProgress':
      return getGoalProgress(
          args[0] as Json,
          (args[1] as List).cast<Json>(),
          (args[2] as List).cast<Json>(),
          _date(args[3]));
    case 'getRecitationResumeWordKey':
      return getRecitationResumeWordKey(args[0] as Json);
    case 'selectReviews':
      return selectReviews((args[0] as List).cast<Json>(),
          args[1] as String, args[2] as String, _date(args[3]));
    case 'changeReview':
      return changeReview(args[0] as Json, args[1] as String,
          args[2] as String, _date(args[3]));
    case 'undoReview':
      return undoReview(
          args[0] as Json, args[1] as Json, _date(args[2]));
    case 'createRecitationExport':
      return createRecitationExport((args[0] as List).cast<Json>(),
          args[1] as String, _date(args[2]));
    case 'validPracticeRange':
      return validPracticeRange(args[0] as Json);
    case 'wordInPracticeRange':
      return wordInPracticeRange(args[0] as Json, args[1] as Json);
    case 'practiceEndWordKey':
      return practiceEndWordKey(args[0] as Json);
    case 'buildListeningQueue':
      return buildListeningQueue(args[0] as Json);
    case 'recitationAudioUrl':
      return recitationAudioUrl((args[0] as num).toInt(),
          (args[1] as num).toInt(), args[2] as String);
    case 'createSpotTestBag':
      // args[1] is the recorded draw stream from the injected RNG.
      final draws = (args[1] as List).cast<num>().iterator;
      return createSpotTestBag(args[0] as Json, () {
        if (!draws.moveNext()) {
          throw StateError('conformance draws exhausted');
        }
        return draws.current.toDouble();
      });
    case 'nextHintWordKeys':
      return nextHintWordKeys((args[0] as List).cast<String>(),
          (args[1] as List).cast<String>().toSet(), args[2] as String?,
          args[3] as bool);
    case 'isPracticeReciter':
      return isPracticeReciter(args[0] as String);
    case 'isPracticeSpeed':
      return isPracticeSpeed((args[0] as num).toDouble());
    case 'validSpotBag':
      return validSpotBag(args[0], args[1] as Json);
    case 'goalBounds':
      return goalBounds(args[0] as Json);
    case 'goalQuantity':
      return goalQuantity(args[0] as Json);
    case 'goalScheduleValid':
      return goalScheduleValid(args[0] as Json);
    case 'rangeName':
      return rangeName(args[0] as String?);
    case 'quizRule':
      return quizRule(args[0] as String?);
    case 'tajweedRulesIn':
      return tajweedRulesIn(args[0] as String);
    case 'tajweedQuestionCandidates':
      return tajweedQuestionCandidates(
          _inflate(args[0]) as Map<String, String>, args[1] as Json);
    case 'tajweedDrillCandidates':
      return tajweedDrillCandidates(
          _inflate(args[0]) as Map<String, String>, args[1] as Json);
    case 'createTajweedQuestionBag':
      // args[2] is the recorded draw stream from the injected RNG.
      final bagDraws = (args[2] as List).cast<num>().iterator;
      return createTajweedQuestionBag(
          (args[0] as List).cast<String>(), (args[1] as num).toInt(), () {
        if (!bagDraws.moveNext()) {
          throw StateError('conformance draws exhausted');
        }
        return bagDraws.current.toDouble();
      });
    case 'buildTajweedQuestion':
      final questionDraws = (args[2] as List).cast<num>().iterator;
      return buildTajweedQuestion(
          args[0] as String, (args[1] as List).cast<Json>(), () {
        if (!questionDraws.moveNext()) {
          throw StateError('conformance draws exhausted');
        }
        return questionDraws.current.toDouble();
      });
    case 'checkTajweedAnswer':
      return checkTajweedAnswer(args[0] as Json, args[1]);
    case 'recordTajweedResult':
      return recordTajweedResult(args[0] as Json, args[1] as String,
          args[2] as bool, args[3] as String);
    case 'tajweedAccuracy':
      return tajweedAccuracy(args[0] as Json, args[1] as String);
    case 'validTajweedScores':
      return validTajweedScores(args[0]);
    case 'tajweedScopeKey':
      return tajweedScopeKey(args[0] as Json);
    case 'validTajweedScope':
      return validTajweedScope(args[0]);
    case 'validTajweedBag':
      return validTajweedBag(
          args[0], (args[1] as List?)?.cast<String>().toSet());
    case 'decomposeWord':
      return decomposeWord(args[0] as String);
    case 'gradeTashkeel':
      return gradeTashkeel(
          (args[0] as List).map((w) => (w as Map).cast<String, dynamic>()).toList(),
          args[1] as String);
    case 'describeTashkeelDiffs':
      return describeTashkeelDiffs(
          TashkeelWordReport.fromJson(args[0] as Json));
  }
  fail('unknown function $name');
}

Object? _invoke(Object instance, String method, List<dynamic> args) {
  if (instance is QuranTranscriptAligner) {
    switch (method) {
      case 'update':
        return instance.update(_update(args[0]));
      case 'addReferenceWords':
        instance.addReferenceWords(_wordList(args[0]));
        return null;
      case 'getSnapshot':
        return instance.getSnapshot();
      case 'skipHeldWord':
        return instance.skipHeldWord();
    }
  }
  if (instance is RecitationReferenceWindow) {
    if (method == 'take') {
      return instance.take(args[0] as String?);
    }
  }
  if (instance is QuranRecitationLocator) {
    switch (method) {
      case 'accept':
        return instance.accept(_update(args[0]));
      case 'getSnapshot':
        return instance.getSnapshot();
    }
  }
  if (instance is ReaderSessionJournal) {
    switch (method) {
      case 'restore':
        instance.restore(args[0] as Json?);
        return null;
      case 'getSnapshot':
        return instance.getSnapshot();
      case 'prepare':
        return instance.prepare(args[0] as Json, _clock(args[1]));
      case 'begin':
        return instance.begin(args[0] as Json, _clock(args[1]));
      case 'locateStart':
        return instance.locateStart(args[0] as String, _clock(args[1]));
      case 'recordHints':
        return instance.recordHints((args[0] as List).cast<String>());
      case 'recordFinal':
        return instance.recordFinal(args[0] as Json, _clock(args[1]),
            detectMistakes: args.length > 2 ? args[2] as bool : true);
      case 'recordTashkeel':
        return instance.recordTashkeel(
            (args[0] as List).cast<Json>(), _clock(args[1]));
      case 'checkpoint':
        return instance.checkpoint(args[0] as String, _clock(args[1]));
    }
  }
  throw StateError('unknown call ${instance.runtimeType}.$method');
}

Object? _jsonable(Object? result) {
  if (result is AlignmentSnapshot || result is RecitationLocatorSnapshot) {
    return (result as dynamic).toJson();
  }
  if (result is List) {
    return result
        .map((w) => w is RecitationReferenceWord ? w.toJson() : w)
        .toList();
  }
  return result;
}

void _replayFixture(String name) {
  final file = File('../fixtures/conformance/$name.jsonl.gz');
  final lines = utf8
      .decode(GZipCodec().decode(file.readAsBytesSync()))
      .split('\n')
      .where((line) => line.isNotEmpty);
  final instances = <int, Object>{};
  var callIndex = 0;
  for (final line in lines) {
    final record = jsonDecode(line) as Map<String, dynamic>;
    callIndex++;
    if (record.containsKey('function')) {
      // Web session functions recorded through the app shims.
      final functionName = record['function'] as String;
      final functionArgs =
          (record['args'] as List).map(_inflate).toList();
      final functionLabel =
          '$name #$callIndex $functionName(${jsonEncode(functionArgs)})';
      final expectedRaw = record['result'];
      if (expectedRaw is Map<String, dynamic> &&
          expectedRaw.containsKey('@throws')) {
        // The JS call threw; the recorded message follows the error class
        // name. Dart ports throw ArgumentError subclasses — require a throw
        // carrying the same message text.
        try {
          _invokeFunction(functionName, functionArgs);
        } catch (error) {
          final message = (expectedRaw['@throws'] as String)
              .replaceFirst(RegExp(r'^[A-Za-z]+Error: '), '');
          expect('$error'.contains(message), isTrue,
              reason: '$functionLabel threw $error');
          continue;
        }
        fail('$functionLabel did not throw');
      }
      Object? functionResult;
      // ignore: dead_code

      try {
        functionResult = _invokeFunction(functionName, functionArgs);
      } catch (error) {
        fail('$functionLabel threw $error');
      }
      expect(jsonDecode(jsonEncode(functionResult)),
          equals(_inflateExpected(record['result'])),
          reason: functionLabel);
      continue;
    }
    final id = (record['i'] as num).toInt();
    if (record.containsKey('ctor')) {
      instances[id] =
          _construct(record['ctor'] as String, (record['args'] as List)
              .map(_inflate)
              .toList());
      continue;
    }
    final label =
        '$name #$callIndex instance $id ${record['class']}.${record['method']}';
    Object? actual;
    try {
      actual = _invoke(instances[id]!, record['method'] as String,
          (record['args'] as List).map(_inflate).toList());
    } catch (error) {
      fail('$label threw $error');
    }
    expect(jsonDecode(jsonEncode(_jsonable(actual))),
        equals(_inflateExpected(record['result'])),
        reason: label);
  }
}

void _replayFunctions() {
  final file = File('../fixtures/conformance/functions.jsonl.gz');
  final lines = utf8
      .decode(GZipCodec().decode(file.readAsBytesSync()))
      .split('\n')
      .where((line) => line.isNotEmpty);
  var callIndex = 0;
  for (final line in lines) {
    final record = jsonDecode(line) as Map<String, dynamic>;
    callIndex++;
    final name = record['function'] as String;
    final args = record['args'] as List<dynamic>;
    final label = 'functions #$callIndex $name(${jsonEncode(args)})';
    Object? actual;
    try {
      actual = _invokeFunction(name, args);
    } catch (error) {
      fail('$label threw $error');
    }
    expect(jsonDecode(jsonEncode(actual)),
        equals(_inflateExpected(record['result'])),
        reason: label);
  }
}

void main() {
  group('recorded TypeScript conformance', () {
    test('pure functions', _replayFunctions);
    test('recitation-alignment', () => _replayFixture('recitation-alignment'));
    test('recitation-locator', () => _replayFixture('recitation-locator'));
    test('recitation-recorded-transcripts',
        () => _replayFixture('recitation-recorded-transcripts'));
    test('recitation-reference', () => _replayFixture('recitation-reference'));
    test('reader-session journal', () => _replayFixture('reader-session'));
    test('recitation-sessions functions',
        () => _replayFixture('recitation-sessions'));
    test('review-management functions',
        () => _replayFixture('review-management'));
    test('practice-tools functions', () => _replayFixture('practice-tools'));
    test('reader-practice functions', () => _replayFixture('reader-practice'));
    test('tashkeel', () => _replayFixture('tashkeel'));
  });
}
