/// Pure Dart port of `packages/recitation-core/src/goals.ts`.
library;

import 'sessions.dart' show Json;

Json goalBounds(Json goal) {
  final num first = (goal['firstPage'] as num?) ?? 1;
  final num last = (goal['lastPage'] as num?) ?? 604;
  return switch (goal['range']) {
    'baqarah' => {'pages': 48, 'verses': 286, 'first': 2, 'last': 49},
    'amma' => {'pages': 23, 'verses': 564, 'first': 582, 'last': 604},
    'pages' => {
        'pages': (last - first + 1) < 1 ? 1 : last - first + 1,
        'verses': 6236,
        'first': first,
        'last': last,
      },
    _ => {'pages': 604, 'verses': 6236, 'first': 1, 'last': 604},
  };
}

num goalQuantity(Json goal) {
  final bounds = goalBounds(goal);
  return goal['unit'] == 'verses'
      ? bounds['verses'] as num
      : bounds['pages'] as num;
}

bool goalScheduleValid(Json goal) {
  final bounds = goalBounds(goal);
  bool isInt(Object? value) =>
      value is num && value == value.truncateToDouble();
  final boundsFirst = bounds['first'];
  final boundsLast = bounds['last'];
  final unit = goal['unit'];
  final validRange = goal['range'] != 'pages' ||
      (unit != 'verses' &&
          isInt(boundsFirst) &&
          isInt(boundsLast) &&
          (boundsFirst as num) >= 1 &&
          (boundsLast as num) <= 604 &&
          boundsLast >= boundsFirst);
  final pages = goal['pages'];
  final frequency = goal['frequency'];
  return validRange &&
      pages is num &&
      pages == pages.truncateToDouble() &&
      pages > 0 &&
      pages <= goalQuantity(goal) &&
      frequency is num &&
      frequency == frequency.truncateToDouble() &&
      frequency > 0 &&
      frequency <= 365;
}

String rangeName(String? range) => switch (range) {
      'baqarah' => 'Al-Baqarah',
      'amma' => 'Juz Amma',
      'pages' => 'selected pages',
      _ => 'the Quran',
    };
