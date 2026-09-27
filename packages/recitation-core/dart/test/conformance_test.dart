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

AlignmentOptions _options(Object? value) {
  final map = (value ?? const <String, dynamic>{}) as Map<String, dynamic>;
  return AlignmentOptions(
    maxSkipWords: (map['maxSkipWords'] as num?)?.toInt(),
    maxBacktrackWords: (map['maxBacktrackWords'] as num?)?.toInt(),
    minSkipEvidenceWords: (map['minSkipEvidenceWords'] as num?)?.toInt(),
    maxTranscriptTokens: (map['maxTranscriptTokens'] as num?)?.toInt(),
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
        (_inflate(args[0]) as List<dynamic>).cast<String>(),
        args[1] as String,
        args.length > 2 ? args[2] as String? : null,
      );
    case 'QuranRecitationLocator':
      return QuranRecitationLocator(
          (_inflate(args[0]) as List<dynamic>).cast<String>());
  }
  throw StateError('unknown class $className');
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
    switch (name) {
      case 'normalizeArabic':
        actual = normalizeArabic(args[0] as String);
      case 'orthographicForms':
        actual = orthographicForms(args[0] as String).toList();
      case 'referenceWordKey':
        final word = args[0] as Map<String, dynamic>;
        actual = wordKeyOf((word['chapterId'] as num).toInt(),
            (word['verseId'] as num).toInt(), (word['position'] as num).toInt());
      case 'referenceOrdinal':
        actual = referenceOrdinal(args[0] as String);
      default:
        fail('$label: unknown function');
    }
    expect(jsonDecode(jsonEncode(actual)), equals(record['result']),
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
  });
}
