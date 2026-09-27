// Persisted shuffled spot-test bags — the mobile counterpart of the web
// reader's `hifz-spot-bag-v1:<range>` localStorage entries. A bag covers the
// selected verse range exactly once before refilling; a cancelled or failed
// test can return its verse so the question is not consumed.
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:path_provider/path_provider.dart';
import 'package:recitation_core/recitation_core.dart';

class SpotBagStore {
  SpotBagStore(this._file);

  final File _file;
  final Map<String, List<int>> _bags = {};
  bool _loaded = false;

  static Future<SpotBagStore> open() async {
    final documents = await getApplicationDocumentsDirectory();
    return SpotBagStore(File('${documents.path}/spot-bags.json'));
  }

  static String _key(Json range) =>
      '${range['chapterId']}:${range['firstVerse']}:${range['lastVerse']}';

  void _load() {
    if (_loaded) return;
    _loaded = true;
    try {
      final decoded = jsonDecode(_file.readAsStringSync());
      if (decoded is Map) {
        decoded.forEach((key, value) {
          if (value is List) {
            _bags[key as String] = value.cast<num>().map((v) => v.toInt()).toList();
          }
        });
      }
    } catch (_) {
      // Missing or damaged file — bags refill on demand.
    }
  }

  void _save() {
    try {
      _file.writeAsStringSync(jsonEncode(_bags));
    } catch (_) {
      // The next test may repeat if storage is unavailable.
    }
  }

  /// Draws the next test verse for [range], refilling a shuffled bag when
  /// empty. The draw is persisted immediately; callers that fail to start the
  /// test should call [restoreVerse].
  int drawVerse(Json range, {Random? random}) {
    _load();
    final key = _key(range);
    var bag = _bags[key] ?? const [];
    if (!validSpotBag(bag, range) || bag.isEmpty) {
      bag = createSpotTestBag(
          range, random == null ? null : () => random.nextDouble());
    }
    final verse = bag.first;
    _bags[key] = bag.sublist(1);
    _save();
    return verse;
  }

  /// Returns a drawn verse to the front of the bag (failed/cancelled tests).
  void restoreVerse(Json range, int verse) {
    _load();
    final key = _key(range);
    final bag = _bags[key] ?? <int>[];
    bag.insert(0, verse);
    _bags[key] = bag;
    _save();
  }
}
