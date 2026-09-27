// Self-reported memorization marks — the mobile counterpart of the web's
// `hifz-memorization-v1` localStorage map. Marks are the user's own
// assessment, independent per group (Chapter (114) / Juz (30) / Hizb (60));
// the headline percentage counts chapter verse marks over the 6,236-verse
// Quran exactly like `useMemorizationPercentage`.
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

const memorizationGroups = ['Chapter (114)', 'Juz (30)', 'Hizb (60)'];

class MemorizationStore extends ChangeNotifier {
  MemorizationStore._(this._file);

  final File _file;
  Map<String, int> _marks = const {};
  bool _loaded = false;

  static MemorizationStore? _instance;

  static Future<MemorizationStore> open() async {
    final existing = _instance;
    if (existing != null) return existing;
    final documents = await getApplicationDocumentsDirectory();
    return _instance =
        MemorizationStore._(File('${documents.path}/memorization.json'));
  }

  /// Test seam: a store over an arbitrary file.
  @visibleForTesting
  factory MemorizationStore.at(File file) => MemorizationStore._(file);

  void _load() {
    if (_loaded) return;
    _loaded = true;
    try {
      final decoded = jsonDecode(_file.readAsStringSync());
      final marks = decoded is Map ? decoded['marks'] : decoded;
      if (marks is Map) {
        _marks = marks.map((key, value) =>
            MapEntry('$key', value is num ? value.toInt() : 0));
      }
    } catch (_) {
      _marks = const {};
    }
  }

  void _save() {
    try {
      _file.writeAsStringSync(jsonEncode({'version': 1, 'marks': _marks}));
    } catch (_) {
      // Optional persistence.
    }
  }

  /// Marks keyed `'<group>-<id>'`, identical to the web record.
  Map<String, int> get marks {
    _load();
    return Map.unmodifiable(_marks);
  }

  int markFor(String group, int id) {
    _load();
    return _marks['$group-$id'] ?? 0;
  }

  void setMark(String group, int id, int count, {int total = 0}) {
    _load();
    final clamped = max(0, total > 0 ? min(total, count) : count);
    _marks = {..._marks, '$group-$id': clamped};
    _save();
    notifyListeners();
  }

  /// Headline percentage: chapter marks (verses) over the 6,236-verse Quran.
  /// Juz/Hizb marks are independent and do not feed this figure (web parity).
  double get memorizationPercent {
    _load();
    var verses = 0;
    for (var id = 1; id <= 114; id++) {
      final total = verseWordCounts[id - 1].length;
      verses += min(total, max(0, markFor('Chapter (114)', id)));
    }
    return verses / 6236 * 100;
  }
}
