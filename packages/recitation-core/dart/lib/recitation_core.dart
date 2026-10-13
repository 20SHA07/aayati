/// Pure Dart port of `packages/recitation-core` (TypeScript). Behaviour is
/// verified by replaying recorded TypeScript fixtures in
/// `test/conformance_test.dart`; when the TS sources change, re-run
/// `node --experimental-strip-types test/record-conformance.mjs` in
/// `packages/recitation-core` and re-run `dart test` here.
library;

export 'src/alignment.dart';
export 'src/journal.dart';
export 'src/locator.dart';
export 'src/reference.dart';
export 'src/sessions.dart';
export 'src/goals.dart';
export 'src/practice.dart';
export 'src/review.dart';
export 'src/tajweed.dart';
export 'src/tashkeel.dart';
export 'quran_word_index.dart';
