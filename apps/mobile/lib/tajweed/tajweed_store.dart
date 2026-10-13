// Persisted tajweed-quiz state — the mobile counterpart of the web
// `hifz-tajweed-v1` localStorage blob. One file holds per-rule scores, one
// pending question bag per scope, and the last used scope. Loads validate and
// fall back to empty; write failures are silent, like the spot bag.
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

class TajweedStore {
  TajweedStore(this._file);

  final File _file;
  Json _scores = {};
  final Map<String, List<String>> _bags = {};
  Json? _last;
  Json _drillScores = {};
  final Map<String, List<String>> _drillBags = {};
  bool _loaded = false;

  static const int bagLimit = 40;
  static const int drillBagLimit = 20;

  /// Drill bags hold canonical word keys (`chapter:verse:position`), not
  /// question ids — a separate, simpler validator.
  static final _wordKey = RegExp(r'^\d+:\d+:\d+$');

  static bool _validWordKeyBag(Object? bag) {
    return bag is List &&
        bag.length == bag.toSet().length &&
        bag.every((key) => key is String && _wordKey.hasMatch(key));
  }

  static Future<TajweedStore> open() async {
    final documents = await getApplicationDocumentsDirectory();
    return TajweedStore(File('${documents.path}/tajweed.json'));
  }

  /// Test seam.
  factory TajweedStore.at(File file) => TajweedStore(file);

  void _load() {
    if (_loaded) return;
    _loaded = true;
    try {
      final decoded = jsonDecode(_file.readAsStringSync());
      if (decoded is! Map || decoded['version'] != 1) return;
      if (validTajweedScores(decoded['scores'])) {
        _scores = (decoded['scores'] as Map).cast<String, dynamic>();
      }
      final bags = decoded['bags'];
      if (bags is Map) {
        bags.forEach((key, value) {
          if (validTajweedBag(value, null)) {
            _bags[key as String] = (value as List).cast<String>();
          }
        });
      }
      if (validTajweedScope(decoded['last'])) {
        _last = (decoded['last'] as Map).cast<String, dynamic>();
      }
      // The drill section was added later — older files simply have none.
      final drill = decoded['drill'];
      if (drill is Map) {
        if (validTajweedScores(drill['scores'])) {
          _drillScores = (drill['scores'] as Map).cast<String, dynamic>();
        }
        final drillBags = drill['bags'];
        if (drillBags is Map) {
          drillBags.forEach((key, value) {
            if (_validWordKeyBag(value)) {
              _drillBags[key as String] = (value as List).cast<String>();
            }
          });
        }
      }
    } catch (_) {
      // Missing or damaged file — bags refill on demand.
    }
  }

  void _save() {
    try {
      _file.writeAsStringSync(jsonEncode({
        'version': 1,
        'scores': _scores,
        'bags': _bags,
        'last': _last,
        'drill': {'scores': _drillScores, 'bags': _drillBags},
      }));
    } catch (_) {
      // The next session may repeat questions if storage is unavailable.
    }
  }

  Json get scores {
    _load();
    return _scores;
  }

  /// The last scope the quiz ran with, if any.
  Json? get last {
    _load();
    return _last;
  }

  /// Draws the next question id for [scope], refilling a shuffled bag when
  /// empty. The draw is persisted immediately. [restoreQuestion] is for
  /// cancelled or never-started questions only — ids that fail to build are
  /// bad data and stay consumed.
  String? drawQuestion(Json scope, List<String> candidates, {Random? random}) {
    _load();
    final key = tajweedScopeKey(scope);
    var bag = _bags[key] ?? const <String>[];
    final candidateSet = candidates.toSet();
    if (!validTajweedBag(bag, candidateSet) || bag.isEmpty) {
      if (candidates.isEmpty) return null;
      bag = createTajweedQuestionBag(
          candidates, bagLimit, random == null ? null : () => random.nextDouble());
    }
    final id = bag.first;
    _bags[key] = bag.sublist(1);
    _last = Map<String, dynamic>.from(scope);
    _save();
    return id;
  }

  /// Returns a drawn question id to the front of its bag — for questions that
  /// were cancelled or never started, not for ids that failed to build.
  void restoreQuestion(Json scope, String id) {
    _load();
    final key = tajweedScopeKey(scope);
    _bags[key] = [id, ...(_bags[key] ?? const <String>[])];
    _save();
  }

  /// Records a per-rule result and persists the updated scores.
  void recordScore(String rule, bool correct) {
    _load();
    _scores = recordTajweedResult(
        _scores, rule, correct, DateTime.now().toIso8601String());
    _save();
  }

  // ---- guided drill -------------------------------------------------------

  /// The drill's self-assessment scores (kept separate from the quiz's).
  Json get drillScores {
    _load();
    return _drillScores;
  }

  /// Draws the next word key for [scope], refilling a shuffled drill bag when
  /// empty or stale. Mirrors [drawQuestion]; `last` stays the quiz's field.
  String? drawDrillWord(Json scope, List<String> candidates, {Random? random}) {
    _load();
    final key = tajweedScopeKey(scope);
    var bag = _drillBags[key] ?? const <String>[];
    final candidateSet = candidates.toSet();
    if (!_validWordKeyBag(bag) ||
        bag.any((id) => !candidateSet.contains(id)) ||
        bag.isEmpty) {
      if (candidates.isEmpty) return null;
      bag = createTajweedQuestionBag(
          candidates, drillBagLimit, random == null ? null : () => random.nextDouble());
    }
    final id = bag.first;
    _drillBags[key] = bag.sublist(1);
    _save();
    return id;
  }

  /// Returns a drawn word key to the front of its drill bag — for a word that
  /// was cancelled or never shown, not for markup that failed to render.
  void restoreDrillWord(Json scope, String id) {
    _load();
    final key = tajweedScopeKey(scope);
    if (_drillBags[key]?.contains(id) ?? false) return;
    _drillBags[key] = [id, ...(_drillBags[key] ?? const <String>[])];
    _save();
  }

  /// Re-queues a word key at the END of its drill bag (the "Again" path). A
  /// key already queued is left in place so the bag stays unique.
  void appendDrillWord(Json scope, String id) {
    _load();
    final key = tajweedScopeKey(scope);
    final bag = _drillBags[key] ?? const <String>[];
    if (bag.contains(id)) return;
    _drillBags[key] = [...bag, id];
    _save();
  }

  /// Records a drill self-assessment per rule and persists the scores.
  void recordDrillScore(String rule, bool correct) {
    _load();
    _drillScores = recordTajweedResult(
        _drillScores, rule, correct, DateTime.now().toIso8601String());
    _save();
  }
}
