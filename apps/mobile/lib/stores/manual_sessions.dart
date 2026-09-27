// Manually reported practice (off-app recitation) — the mobile counterpart of
// the web's `hifz-sessions-v1` list. Records use the same ManualSession shape
// and are counted by the shared `_manualWords`/activities rules in
// recitation_core (1–1440 min, startedAt valid and not in the future, verse
// range valid and ordered).
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

typedef ManualSession = Json;

/// Verse position for ordering `c:v` keys (chapter-major).
int? verseOrdinal(String key) {
  final parts = key.split(':');
  if (parts.length != 2) return null;
  final chapter = int.tryParse(parts[0]);
  final verse = int.tryParse(parts[1]);
  if (chapter == null ||
      verse == null ||
      chapter < 1 ||
      chapter > verseWordCounts.length ||
      verse < 1 ||
      verse > verseWordCounts[chapter - 1].length) {
    return null;
  }
  var ordinal = 0;
  for (var c = 0; c < chapter - 1; c++) {
    ordinal += verseWordCounts[c].length;
  }
  return ordinal + verse;
}

/// Validates a ManualSession the same way the shared `_manualWords` does
/// before it contributes to coverage.
bool validManualSession(Json session, {DateTime? now}) {
  now ??= DateTime.now();
  final duration = session['duration'];
  final startedAt = session['startedAt'];
  final at = startedAt is String ? DateTime.tryParse(startedAt) : null;
  if (duration is! num ||
      duration != duration.truncateToDouble() ||
      duration < 1 ||
      duration > 24 * 60 ||
      session['memory'] is! bool ||
      at == null ||
      at.millisecondsSinceEpoch > now.millisecondsSinceEpoch) {
    return false;
  }
  final first = verseOrdinal(session['startVerse'] as String? ?? '');
  final last = verseOrdinal(session['endVerse'] as String? ?? '');
  return first != null && last != null && last >= first;
}

class ManualSessionStore extends ChangeNotifier {
  ManualSessionStore._(this._file);

  final File _file;
  List<Json> _sessions = const [];
  bool _loaded = false;

  static ManualSessionStore? _instance;

  static Future<ManualSessionStore> open() async {
    final existing = _instance;
    if (existing != null) return existing;
    final documents = await getApplicationDocumentsDirectory();
    return _instance =
        ManualSessionStore._(File('${documents.path}/manual-sessions.json'));
  }

  /// Test seam: a store over an arbitrary file.
  @visibleForTesting
  factory ManualSessionStore.at(File file) => ManualSessionStore._(file);

  void _load() {
    if (_loaded) return;
    _loaded = true;
    try {
      final decoded = jsonDecode(_file.readAsStringSync());
      final list = decoded is Map ? decoded['sessions'] : decoded;
      if (list is List) {
        _sessions = list
            .whereType<Map>()
            .map((s) => Json.of(s.cast<String, dynamic>()))
            .toList();
      }
    } catch (_) {
      _sessions = const [];
    }
  }

  void _save() {
    try {
      _file.writeAsStringSync(
          jsonEncode({'version': 1, 'sessions': _sessions}));
    } catch (_) {
      // Optional persistence.
    }
  }

  /// Newest first (matches the web's `hifz-sessions-v1` ordering).
  List<Json> get sessions {
    _load();
    return List.unmodifiable(_sessions);
  }

  /// Returns false (leaving the list unchanged) when [session] fails the
  /// shared validation — callers surface a message instead of saving.
  bool add(Json session) {
    _load();
    if (!validManualSession(session)) return false;
    _sessions = [session, ..._sessions];
    _save();
    notifyListeners();
    return true;
  }

  /// Removes the record and returns it (for snackbar undo).
  Json? remove(String id) {
    _load();
    Json? removed;
    _sessions = _sessions.where((session) {
      if (session['id'] == id) {
        removed = session;
        return false;
      }
      return true;
    }).toList();
    if (removed == null) return null;
    _save();
    notifyListeners();
    return removed;
  }

  void restore(Json session) {
    _load();
    _sessions = [session, ..._sessions]
      ..sort((a, b) =>
          (b['startedAt'] as String).compareTo(a['startedAt'] as String));
    _save();
    notifyListeners();
  }
}
