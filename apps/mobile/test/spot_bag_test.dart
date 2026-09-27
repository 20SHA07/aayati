import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/practice/spot_bag.dart';

const range = {'chapterId': 1, 'firstVerse': 1, 'lastVerse': 5};

File _tempFile(String name) {
  final dir = Directory.systemTemp.createTempSync('spot_bag_test');
  return File('${dir.path}/$name');
}

void main() {
  test('a bag covers the range exactly once before refilling', () {
    final store = SpotBagStore(_tempFile('bags.json'));
    final drawn = <int>[];
    for (var i = 0; i < 5; i++) {
      drawn.add(store.drawVerse(range));
    }
    expect(drawn.toSet(), {1, 2, 3, 4, 5});
    // After exhaustion a fresh shuffled bag is used.
    final next = store.drawVerse(range);
    expect(next, inInclusiveRange(1, 5));
  });

  test('the bag persists across store instances', () {
    final file = _tempFile('bags.json');
    final first = SpotBagStore(file);
    final drawn = [first.drawVerse(range), first.drawVerse(range)];
    final reopened = SpotBagStore(file);
    final rest = [
      for (var i = 0; i < 3; i++) reopened.drawVerse(range),
    ];
    expect({...drawn, ...rest}, {1, 2, 3, 4, 5});
  });

  test('a damaged or stale bag is discarded and refilled', () {
    final file = _tempFile('bags.json');
    file.writeAsStringSync('{"1:1:5": [1, 1, 99]}');
    final store = SpotBagStore(file);
    final drawn = <int>{
      for (var i = 0; i < 5; i++) store.drawVerse(range),
    };
    expect(drawn, {1, 2, 3, 4, 5});
  });

  test('restoreVerse returns a drawn question after a failed start', () {
    final store = SpotBagStore(_tempFile('bags.json'));
    final verse = store.drawVerse(range);
    store.restoreVerse(range, verse);
    expect(store.drawVerse(range), verse);
  });
}
