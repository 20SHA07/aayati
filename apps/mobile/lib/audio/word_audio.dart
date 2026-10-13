// Word-level recitation audio — mobile port of apps/web/app/use-word-audio.ts.
// Loads packages/quran_data/assets/recitation-segments/<slug>.json lazily and
// plays the quran.com ayah audio clipped to a word's [startMs, endMs] segment
// (±100 ms padding), a whole ayah, or "from this word to the ayah end".
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:just_audio/just_audio.dart';

const _paddingMs = 100;

/// Supported reciters → generated segments files (quran.com recitation ids).
const segmentReciters = <String, ({String slug, int reciterId, String name})>{
  'alafasy': (slug: 'alafasy', reciterId: 7, name: 'Mishari Al-Afasy'),
  'husary': (slug: 'husary', reciterId: 6, name: 'Mahmoud Husary (Murattal)'),
};

class SegmentAyah {
  const SegmentAyah({required this.url, required this.segments});

  /// Path under audioBase (e.g. "Alafasy/mp3/001001.mp3").
  final String url;

  /// [wordPosition, startMs, endMs] triples.
  final List<List<int>> segments;

  /// Clip window for a word (padded), or null when no segment fits.
  ({Duration start, Duration end})? wordWindow(int position) {
    for (final segment in segments) {
      if (segment[0] == position) {
        return (
          start: Duration(milliseconds: math.max(0, segment[1] - _paddingMs)),
          end: Duration(milliseconds: segment[2] + _paddingMs),
        );
      }
    }
    return null;
  }

  /// Segment start (padded) for play-from-here playback.
  Duration? startFor(int position) {
    for (final segment in segments) {
      if (segment[0] == position) {
        return Duration(milliseconds: math.max(0, segment[1] - _paddingMs));
      }
    }
    return null;
  }

  /// Word position whose [startMs, endMs] contains [position].
  int? positionAt(Duration position) {
    final ms = position.inMilliseconds;
    for (final segment in segments) {
      if (ms >= segment[1] && ms < segment[2]) return segment[0];
    }
    return null;
  }
}

class RecitationSegments {
  RecitationSegments._(this.audioBase, this.ayahs);

  final String audioBase;
  final Map<String, SegmentAyah> ayahs;

  SegmentAyah? forAyah(int chapterId, int verseId) =>
      ayahs['$chapterId:$verseId'];

  @visibleForTesting
  factory RecitationSegments.fromJson(Map<String, dynamic> json) {
    return RecitationSegments._(
      json['audioBase'] as String,
      (json['ayahs'] as Map<String, dynamic>).map((key, value) {
        final entry = value as Map<String, dynamic>;
        return MapEntry(
            key,
            SegmentAyah(
              url: entry['url'] as String,
              segments: (entry['segments'] as List<dynamic>)
                  .map((s) => (s as List<dynamic>)
                      .map((n) => (n as num).toInt())
                      .toList())
                  .toList(),
            ));
      }),
    );
  }
}

Map<String, SegmentAyah> _parseAyahs(Map<String, dynamic> json) =>
    (json['ayahs'] as Map<String, dynamic>).map((key, value) {
      final entry = value as Map<String, dynamic>;
      return MapEntry(
          key,
          SegmentAyah(
            url: entry['url'] as String,
            segments: (entry['segments'] as List<dynamic>)
                .map((s) =>
                    (s as List<dynamic>).map((n) => (n as num).toInt()).toList())
                .toList(),
          ));
    });

({String audioBase, Map<String, SegmentAyah> ayahs}) _parseSegments(String raw) {
  final json = jsonDecode(raw) as Map<String, dynamic>;
  return (audioBase: json['audioBase'] as String, ayahs: _parseAyahs(json));
}

final Map<String, Future<RecitationSegments?>> _packs = {};

Future<RecitationSegments?> loadSegments(String slug) {
  return _packs.putIfAbsent(slug, () async {
    try {
      final raw = await rootBundle.loadString(
          'packages/quran_data/assets/recitation-segments/$slug.json');
      final parsed = await compute(_parseSegments, raw);
      return RecitationSegments._(parsed.audioBase, parsed.ayahs);
    } catch (_) {
      return null;
    }
  });
}

/// Plays clipped ayah audio through `just_audio`. `play()` resolves when the
/// clip ends; callers decide how to pause/resume capture around it.
class WordAudioPlayer {
  WordAudioPlayer(this.reciterSlug);

  final String reciterSlug;
  final AudioPlayer _player = AudioPlayer();
  bool _disposed = false;

  RecitationSegments? _segments;
  Future<RecitationSegments?> get segments async =>
      _segments ??= await loadSegments(reciterSlug);

  /// True when this reciter has a bundled segment file.
  bool get supported => segmentReciters.containsKey(reciterSlug);

  /// Stream of the currently-spoken word position during ayah playback.
  Stream<int?> positionStream(int chapterId, int verseId) async* {
    final entry = (await segments)?.forAyah(chapterId, verseId);
    if (entry == null) return;
    await for (final position in _player.positionStream) {
      yield entry.positionAt(position);
    }
  }

  Future<void> stop() => _disposed ? Future.value() : _player.stop();

  /// Playback speed for listening practice (0.5–1.75).
  Future<void> setSpeed(double speed) => _player.setSpeed(speed);

  /// Plays one ayah; [position] clips to the word (or starts from it when
  /// [from] is true). Throws when the reciter has no audio for the ayah.
  Future<void> play(
      {required int chapterId,
      required int verseId,
      int? position,
      bool from = false}) async {
    await _player.stop();
    final pack = await segments;
    final entry = pack?.forAyah(chapterId, verseId);
    if (pack == null || entry == null) {
      throw StateError('No segment audio for $chapterId:$verseId');
    }
    Duration? start;
    Duration? end;
    if (position != null) {
      if (from) {
        start = entry.startFor(position);
      } else {
        final window = entry.wordWindow(position);
        if (window == null) throw StateError('No segment for word $position');
        start = window.start;
        end = window.end;
      }
    }
    await _player.setUrl('${pack.audioBase}${entry.url}');
    await _player.setClip(start: start, end: end);
    if (_disposed) return;
    // just_audio's play() resolves when playback (or the clip) completes.
    await _player.play();
  }

  Future<void> dispose() async {
    _disposed = true;
    await _player.dispose();
  }
}
