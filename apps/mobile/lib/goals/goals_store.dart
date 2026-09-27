// Local goal storage + shared accounting. Goals live in
// `<documents>/goals.json` as `{version:1, goals:[...]}` using the shared
// SavedGoal field names; progress comes from recitation_core's
// getGoalProgress over the stored recitation sessions.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

class GoalsStore extends ChangeNotifier {
  GoalsStore._(this._file);

  final File _file;
  List<Json> _goals = const [];
  bool _loaded = false;

  static Future<GoalsStore> open() async {
    final documents = await getApplicationDocumentsDirectory();
    return GoalsStore._(File('${documents.path}/goals.json'));
  }

  /// Test seam: a store over an arbitrary file (e.g. a temp file).
  @visibleForTesting
  factory GoalsStore.at(File file) => GoalsStore._(file);

  void _load() {
    if (_loaded) return;
    _loaded = true;
    try {
      final decoded = jsonDecode(_file.readAsStringSync());
      if (decoded is Map && decoded['goals'] is List) {
        _goals = (decoded['goals'] as List)
            .whereType<Map>()
            .map((g) => Json.of(g.cast<String, dynamic>()))
            .toList();
      }
    } catch (_) {
      _goals = const [];
    }
  }

  void _save() {
    try {
      _file.writeAsStringSync(
          jsonEncode({'version': 1, 'goals': _goals}));
    } catch (_) {
      // Optional persistence; the in-memory list still works.
    }
  }

  List<Json> get goals {
    _load();
    return List.unmodifiable(_goals);
  }

  /// Adds [goal] (a SavedGoal-shaped map). `id` is assigned when absent.
  void add(Json goal) {
    _load();
    final record = Json.of(goal);
    record['id'] ??= 'goal-${DateTime.now().millisecondsSinceEpoch}';
    _goals = [..._goals, record];
    _save();
    notifyListeners();
  }

  void update(Json goal) {
    _load();
    _goals = [
      for (final item in _goals) item['id'] == goal['id'] ? Json.of(goal) : item,
    ];
    _save();
    notifyListeners();
  }

  void remove(String id) {
    _load();
    _goals = _goals.where((goal) => goal['id'] != id).toList();
    _save();
    notifyListeners();
  }

  /// Shared goal accounting for [sessions] (sample sessions are already
  /// excluded inside getGoalProgress).
  Json progress(Json goal, List<Json> sessions, [DateTime? now]) =>
      getGoalProgress(goal, sessions, const [], now);
}
