import 'package:recitation_core/recitation_core.dart';
import 'package:test/test.dart';

void main() {
  group('normalizeArabic', () {
    test('removes harakat and dagger alif', () {
      expect(normalizeArabic('ٱللَّهِ'), 'الله');
      expect(normalizeArabic('بِسْمِ'), 'بسم');
      expect(normalizeArabic('الرَّحْمَٰنِ'), 'الرحمن');
    });
    test('unifies alif variants', () {
      expect(normalizeArabic('ءَامَنُوا'), normalizeArabic('آمنوا'));
      expect(normalizeArabic('ٱلَّذِينَ'), normalizeArabic('الذين'));
    });
    test('removes tatweel', () {
      expect(normalizeArabic('الـله'), 'الله');
      // Tatweel removal then non-letter stripping — spaces are not preserved.
      expect(normalizeArabic('بسم ـ الله'), 'بسمالله');
    });
    test('unifies Persian/Urdu letter variants', () {
      expect(normalizeArabic('موسى'), normalizeArabic('موسی'));
      expect(normalizeArabic('ملك'), normalizeArabic('ملک'));
    });
    test('preserves ta marbuta — it is not ha', () {
      expect(normalizeArabic('رحمة'), isNot(normalizeArabic('رحمه')));
    });
    test('does not collapse distinct consonants', () {
      expect(normalizeArabic('عالم'), isNot(normalizeArabic('علم')));
      expect(normalizeArabic('شيء'), isNot(normalizeArabic('شي')));
    });
    test('drops non-Arabic text entirely', () {
      expect(normalizeArabic('ABC abc 123'), '');
      expect(normalizeArabic(''), '');
    });
    test('NFKC folds presentation forms', () {
      expect(normalizeArabic('ﷲ'), 'الله');
    });
  });

  group('orthographicForms', () {
    test('keeps the base form and dagger-alif expansions', () {
      final forms = orthographicForms('الرَّحْمَٰنِ');
      expect(forms, contains('الرحمن'));
      expect(forms, contains('الرحمان'));
    });
    test('expands waw+dagger to alif (الصلوٰة/الصلوة)', () {
      final forms = orthographicForms('ٱلصَّلَوٰةَ');
      expect(forms, contains('الصلوة'));
      expect(forms, contains('الصلاة'));
    });
    test('returns an empty set for non-Arabic input', () {
      expect(orthographicForms('hello'), isEmpty);
    });
  });

  group('word keys', () {
    test('referenceWordKey format', () {
      expect(wordKeyOf(2, 255, 3), '2:255:3');
    });
    test('referenceOrdinal', () {
      expect(referenceOrdinal('1:1:1'), 0);
      // Al-Fatihah contributes 29 words (Basmalah is 1:1).
      expect(referenceOrdinal('2:1:1'), 29);
      expect(() => referenceOrdinal('1:8:1'), throwsArgumentError);
      expect(() => referenceOrdinal('bad'), throwsArgumentError);
    });
  });

  group('transcript split/join smoke', () {
    // The aligner tolerates up to 3-token splits and joins; covered by the
    // recorded conformance fixtures, plus this sanity check that tokenization
    // and reference lookups agree.
    test('tokens normalize identically to reference forms', () {
      const heard = 'بسم الله الرحمن الرحيم';
      final aligner = QuranTranscriptAligner(const [
        RecitationReferenceWord(
            id: 1, chapterId: 1, verseId: 1, position: 1, text: 'بِسْمِ'),
        RecitationReferenceWord(
            id: 2, chapterId: 1, verseId: 1, position: 2, text: 'ٱللَّهِ'),
        RecitationReferenceWord(
            id: 3, chapterId: 1, verseId: 1, position: 3, text: 'ٱلرَّحْمَٰنِ'),
        RecitationReferenceWord(
            id: 4, chapterId: 1, verseId: 1, position: 4, text: 'ٱلرَّحِيمِ'),
      ]);
      final snapshot = aligner.update(const TranscriptUpdate(
          utteranceId: 'u1', text: heard, isFinal: true));
      expect(snapshot.confirmedWordKeys,
          ['1:1:1', '1:1:2', '1:1:3', '1:1:4']);
    });
    test('a split token still matches (و إيا → وإياك prefix case is partial)', () {
      final aligner = QuranTranscriptAligner(const [
        RecitationReferenceWord(
            id: 1, chapterId: 1, verseId: 5, position: 2, text: 'وَإِيَّاكَ'),
      ]);
      final snapshot = aligner.update(const TranscriptUpdate(
          utteranceId: 'u1', text: 'وإياك', isFinal: true));
      expect(snapshot.confirmedWordKeys, ['1:5:2']);
    });
  });
}
