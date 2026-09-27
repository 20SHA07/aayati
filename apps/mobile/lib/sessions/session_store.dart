import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

/// File-backed [SessionStorage]: one JSON file per record under
/// `<documents>/sessions/<id>.json`, holding either the `{session, owner}`
/// envelope or a tombstone. Writes are atomic (temp file + rename). The id
/// charset (`[a-zA-Z0-9_-]`) is filesystem-safe.
class FileSessionStorage implements SessionStorage {
  FileSessionStorage(this.directory);

  final Directory directory;
  final Map<String, String> _cache = {};
  bool _loaded = false;

  static String _fileName(String key) =>
      '${key.substring(recitationStoragePrefix.length)}.json';

  String _path(String key) => '${directory.path}/${_fileName(key)}';

  void _load() {
    if (_loaded) return;
    _loaded = true;
    if (!directory.existsSync()) {
      directory.createSync(recursive: true);
      return;
    }
    for (final entity in directory.listSync()) {
      if (entity is! File || !entity.path.endsWith('.json')) continue;
      final name = entity.uri.pathSegments.last;
      final id = name.substring(0, name.length - '.json'.length);
      try {
        _cache['$recitationStoragePrefix$id'] = entity.readAsStringSync();
      } catch (_) {
        // A damaged record is left for the store's validation to skip.
      }
    }
  }

  @override
  String? getItem(String key) {
    _load();
    return _cache[key];
  }

  @override
  void setItem(String key, String value) {
    _load();
    directory.createSync(recursive: true);
    final temp = File('${_path(key)}.tmp');
    temp.writeAsStringSync(value);
    temp.renameSync(_path(key));
    _cache[key] = value;
  }

  @override
  void removeItem(String key) {
    _load();
    _cache.remove(key);
    final file = File(_path(key));
    if (file.existsSync()) file.deleteSync();
  }

  @override
  String? key(int index) {
    _load();
    final keys = _cache.keys.toList()..sort();
    return index >= 0 && index < keys.length ? keys[index] : null;
  }

  @override
  int get length {
    _load();
    return _cache.length;
  }
}

/// Wraps the shared [RecitationSessionStore] as a [ChangeNotifier] for the
/// widget tree. Owner is fixed (`mobile`) since storage is not shared with
/// other writers; tombstone/merge semantics come from the shared store.
class SessionStore extends ChangeNotifier {
  SessionStore._(this._store);

  final RecitationSessionStore _store;
  late final void Function() _unsubscribe =
      _store.subscribe(notifyListeners);

  static SessionStore? _instance;

  /// Shared app-wide store; lazily opens `<documents>/sessions/`.
  static Future<SessionStore> open() async {
    final existing = _instance;
    if (existing != null) return existing;
    final documents = await getApplicationDocumentsDirectory();
    final storage = FileSessionStorage(Directory('${documents.path}/sessions'));
    final store = RecitationSessionStore(storage, owner: 'mobile')
      ..initialize();
    return _instance = SessionStore._(store);
  }

  /// Test seam: wrap a store around an arbitrary storage backend.
  factory SessionStore.withStorage(SessionStorage storage,
      {String owner = 'mobile'}) {
    final store = RecitationSessionStore(storage, owner: owner)..initialize();
    return SessionStore._(store);
  }

  SessionStoreSnapshot get snapshot => _store.getSnapshot();
  List<Map<String, dynamic>> get sessions => snapshot.sessions;

  Json? getSession(String id) => _store.getSession(id);
  bool saveSession(Json session) => _store.saveSession(session);
  bool restoreSession(Json session) => _store.restoreSession(session);
  bool removeSession(String id) => _store.removeSession(id);
  bool retryUnsavedSessions() => _store.retryUnsavedSessions();

  /// Undo a deletion: [session] is the record captured before removal.
  bool undoRemove(Json session) => _store.restoreSession(session);

  Json progressStats({DateTime? now}) =>
      getProgressStats(snapshot.sessions, const [], now);

  @override
  void dispose() {
    _unsubscribe();
    super.dispose();
  }
}
