import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/sessions/session_store.dart';
import 'package:recitation_core/recitation_core.dart';

const _iso = '2026-09-10T08:00:00.000Z';

Json _session({
  String id = 's-1',
  String status = 'paused',
  String kind = 'recitation',
  int durationSeconds = 0,
  List<String> words = const [],
}) =>
    {
      'version': 1,
      'id': id,
      'kind': kind,
      'status': status,
      'startedAt': _iso,
      'updatedAt': '2026-09-10T08:01:00.000Z',
      'endedAt': null,
      'durationSeconds': durationSeconds,
      'memorization': true,
      'startWordKey': '1:1:1',
      'resumeWordKey': '1:1:1',
      'confirmedWordKeys': words,
      'reviewWords': <Json>[],
      'segments': <Json>[
        {
          'id': '$id-seg',
          'startedAt': _iso,
          'endedAt': durationSeconds > 0 ? '2026-09-10T08:01:00.000Z' : null,
          'durationSeconds': durationSeconds,
          'confirmedWordKeys': words,
          'memorization': true,
        }
      ],
    };

class _MemoryStorage implements SessionStorage {
  final map = <String, String>{};
  @override
  String? getItem(String key) => map[key];
  @override
  void setItem(String key, String value) => map[key] = value;
  @override
  void removeItem(String key) => map.remove(key);
  @override
  String? key(int index) =>
      index < map.length ? (map.keys.toList()..sort())[index] : null;
  @override
  int get length => map.length;
}

void main() {
  test('round-trip: saved session is listed and readable', () {
    final store = SessionStore.withStorage(_MemoryStorage());
    expect(store.saveSession(_session()), isTrue);
    expect(store.sessions.length, 1);
    expect(store.getSession('s-1')?['startWordKey'], '1:1:1');
  });

  test('sample sessions are stored but excluded from progress', () {
    final store = SessionStore.withStorage(_MemoryStorage());
    store.saveSession(_session(
        id: 'live',
        status: 'completed',
        durationSeconds: 60,
        words: const ['1:1:1', '1:1:2']));
    store.saveSession(_session(
        id: 'sample',
        kind: 'sample',
        durationSeconds: 60,
        words: const ['1:1:3', '1:1:4']));
    final stats = store.progressStats(
        now: DateTime.parse('2026-09-10T20:00:00.000Z'));
    expect(stats['sessionCount'], 1);
  });

  test('a damaged record file is skipped, others still load', () {
    final dir = Directory.systemTemp.createTempSync('session-store-test');
    addTearDown(() => dir.deleteSync(recursive: true));
    final storage = FileSessionStorage(dir);
    storage.setItem('$recitationStoragePrefix good-1', '{"bad":');
    // Valid record written through the same backend.
    final store = SessionStore.withStorage(storage);
    expect(store.saveSession(_session()), isTrue);
    // Reopen a fresh store over the same directory: damaged file skipped.
    final reopened = SessionStore.withStorage(FileSessionStorage(dir));
    expect(reopened.sessions.length, 1);
    expect(reopened.snapshot.storageError, contains('damaged'));
  });

  test('tombstone wins: delete blocks re-save, undo restores', () {
    final store = SessionStore.withStorage(_MemoryStorage());
    final session = _session();
    expect(store.saveSession(session), isTrue);
    expect(store.removeSession('s-1'), isTrue);
    expect(store.sessions, isEmpty);
    // A stale writer must not resurrect the record…
    expect(store.saveSession(session), isFalse);
    // …but an explicit undo may.
    expect(store.undoRemove(session), isTrue);
    expect(store.sessions.length, 1);
  });

  test('records are written as one JSON file per session id', () {
    final dir = Directory.systemTemp.createTempSync('session-store-files');
    addTearDown(() => dir.deleteSync(recursive: true));
    final store = SessionStore.withStorage(FileSessionStorage(dir));
    store.saveSession(_session());
    final file = File('${dir.path}/s-1.json');
    expect(file.existsSync(), isTrue);
    // No leftover temp files after the atomic rename.
    expect(
        dir.listSync().where((e) => e.path.endsWith('.tmp')), isEmpty);
  });
}
