// RecitationSegments lookup + clip-window tests (the web test-word-audio.mjs
// cases). Window: ±100 ms padding, start clamped at zero; missing word → null
// so the caller falls back to ayah playback.
import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/audio/word_audio.dart';

RecitationSegments _segments() => RecitationSegments.fromJson({
      'audioBase': 'https://verses.quran.com/',
      'ayahs': {
        '1:1': {
          'url': 'Alafasy/mp3/001001.mp3',
          'segments': [
            [1, 0, 900],
            [2, 900, 1500],
            [3, 1500, 2100],
          ]
        },
        '112:1': {
          'url': 'Alafasy/mp3/112001.mp3',
          'segments': [
            [1, 100, 800],
            [2, 800, 1400],
          ]
        },
      },
    });

void main() {
  test('forAyah returns the entry and audioBase joins the url', () {
    final pack = _segments();
    final ayah = pack.forAyah(1, 1);
    expect(ayah, isNotNull);
    expect('${pack.audioBase}${ayah!.url}',
        'https://verses.quran.com/Alafasy/mp3/001001.mp3');
    expect(pack.forAyah(2, 1), isNull);
  });

  test('wordWindow pads ±100ms; first segment clamps at zero', () {
    final ayah = _segments().forAyah(1, 1)!;
    final first = ayah.wordWindow(1)!;
    expect(first.start, Duration.zero); // -100 clamped
    expect(first.end, const Duration(milliseconds: 1000));
    final second = ayah.wordWindow(2)!;
    expect(second.start, const Duration(milliseconds: 800));
    expect(second.end, const Duration(milliseconds: 1600));
  });

  test('wordWindow returns null for a position with no segment', () {
    expect(_segments().forAyah(1, 1)!.wordWindow(9), isNull);
  });

  test('startFor gives the padded segment start', () {
    final ayah = _segments().forAyah(112, 1)!;
    expect(ayah.startFor(1), Duration.zero);
    expect(ayah.startFor(2), const Duration(milliseconds: 700));
    expect(ayah.startFor(5), isNull);
  });

  test('positionAt maps playback time to the spoken word', () {
    final ayah = _segments().forAyah(1, 1)!;
    expect(ayah.positionAt(const Duration(milliseconds: 500)), 1);
    expect(ayah.positionAt(const Duration(milliseconds: 1200)), 2);
    expect(ayah.positionAt(const Duration(milliseconds: 2099)), 3);
    expect(ayah.positionAt(const Duration(milliseconds: 5000)), isNull);
  });

  test('segmentReciters exposes Alafasy and Husary', () {
    expect(segmentReciters['alafasy']!.reciterId, 7);
    expect(segmentReciters['husary']!.reciterId, 6);
  });
}
