// Guided tajweed drill — mobile counterpart of
// apps/web/app/reader-tajweed-drill.tsx. Words are shown WITH their rule
// colours (teaching, not testing); the learner listens, optionally records a
// short attempt for comparison, then self-assesses Got it / Again. The
// recording is held in memory as WAV bytes (PCM16 stream → encodeWav) and is
// discarded on the next word, on close and on dispose — it is never written
// to disk, uploaded, or handed to any session/recording store.
import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:just_audio/just_audio.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:recitation_core/recitation_core.dart';
import 'package:record/record.dart';

import '../audio/word_audio.dart';
import '../diagnostics/diagnostics.dart' show encodeWav;
import 'tajweed.dart';
import 'tajweed_store.dart';

Future<void> showTajweedDrillSheet(
  BuildContext context, {
  required int chapterId,
  required TajweedStore store,
  String reciterSlug = 'alafasy',
  List<String>? seedWordKeys,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: TajweedDrillSheet(
        chapterId: chapterId,
        store: store,
        reciterSlug: reciterSlug,
        seedWordKeys: seedWordKeys,
      ),
    ),
  );
}

/// just_audio source over in-memory WAV bytes — the drill's attempt never
/// touches the filesystem.
// ignore: experimental_member_use
class _MemoryWavSource extends StreamAudioSource {
  _MemoryWavSource(this.bytes);

  final Uint8List bytes;

  @override
  // ignore: experimental_member_use
  Future<StreamAudioResponse> request([int? start, int? end]) async {
    final from = start ?? 0;
    final to = end ?? bytes.length;
    // ignore: experimental_member_use
    return StreamAudioResponse(
      sourceLength: bytes.length,
      contentLength: to - from,
      offset: from,
      stream: Stream.value(bytes.sublist(from, to)),
      contentType: 'audio/wav',
    );
  }
}

class TajweedDrillSheet extends StatefulWidget {
  const TajweedDrillSheet({
    super.key,
    required this.chapterId,
    required this.store,
    required this.reciterSlug,
    this.seedWordKeys,
  });

  final int chapterId;
  final TajweedStore store;
  final String reciterSlug;
  final List<String>? seedWordKeys;

  @override
  State<TajweedDrillSheet> createState() => _TajweedDrillSheetState();
}

class _TajweedDrillSheetState extends State<TajweedDrillSheet> with WidgetsBindingObserver {
  TajweedData? _data;
  String _family = 'all';
  bool _wholeQuran = false;
  String? _wordKey;
  int _seedIndex = 0;
  late bool _started = _seeded;
  int _shown = 0;
  int _good = 0;
  String _error = '';
  final Map<String, List<String>> _candidates = {};

  late final WordAudioPlayer _player = WordAudioPlayer(_slug);
  final AudioRecorder _recorder = AudioRecorder();
  final AudioPlayer _mine = AudioPlayer();
  StreamSubscription<Uint8List>? _recordSub;
  final BytesBuilder _chunks = BytesBuilder();
  Uint8List? _mineWav;
  bool _recording = false;
  String _recordNote = '';

  bool get _seeded =>
      widget.seedWordKeys != null && widget.seedWordKeys!.isNotEmpty;

  String get _slug =>
      segmentReciters.containsKey(widget.reciterSlug) ? widget.reciterSlug : 'alafasy';

  Json get _scope => {
        'family': _family,
        'chapterId': _wholeQuran ? null : widget.chapterId,
      };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _wholeQuran = _seeded;
    TajweedData.load().then((data) {
      if (!mounted) return;
      setState(() => _data = data);
      if (_seeded && _wordKey == null) _next();
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      unawaited(_discardRecording());
      unawaited(_player.stop());
    }
  }

  String? _markedFor(String key) => _data?.markupFor(key);

  /// Stops the mic stream and drops the held WAV — in-memory only.
  Future<void> _discardRecording() async {
    await _recordSub?.cancel();
    _recordSub = null;
    _chunks.clear();
    if (_recording) {
      try {
        await _recorder.stop();
      } catch (_) {/* already stopped */}
    }
    await _mine.stop();
    if (mounted) {
      setState(() {
        _recording = false;
        _mineWav = null;
      });
    }
  }

  void _next() {
    final data = _data;
    if (data == null) return;
    if (_seeded) {
      while (_seedIndex < widget.seedWordKeys!.length) {
        final key = widget.seedWordKeys![_seedIndex++];
        if (_markedFor(key) != null) {
          _discardRecording();
          setState(() {
            _wordKey = key;
            _error = '';
          });
          return;
        }
      }
      setState(() {
        _wordKey = null;
        _error = 'No more practice words here — nice work.';
      });
      return;
    }
    final scope = _scope;
    final key = tajweedScopeKey(scope);
    final candidates = _candidates.putIfAbsent(
        key, () => tajweedDrillCandidates(data.words, scope));
    // A word whose markup is missing is bad data — it stays consumed rather
    // than going back into the bag.
    for (var attempt = 0; attempt < 5; attempt++) {
      final id = widget.store.drawDrillWord(scope, candidates);
      if (id == null) {
        setState(() => _error = 'No practice words for this scope yet.');
        return;
      }
      if (_markedFor(id) != null) {
        _discardRecording();
        setState(() {
          _wordKey = id;
          _error = '';
        });
        return;
      }
    }
    setState(() => _error = 'Practice words could not load for this scope.');
  }

  void _assess(bool good) {
    final key = _wordKey;
    final marked = key == null ? null : _markedFor(key);
    if (key == null || marked == null) return;
    for (final rule in tajweedRulesIn(marked)) {
      widget.store.recordDrillScore(rule, good);
    }
    if (!good && !_seeded) widget.store.appendDrillWord(_scope, key);
    setState(() {
      _shown += 1;
      if (good) _good += 1;
    });
    _next();
  }

  Future<void> _toggleRecording() async {
    if (_recording) {
      await _recordSub?.cancel();
      _recordSub = null;
      try {
        await _recorder.stop();
      } catch (_) {/* already stopped */}
      final bytes = _chunks.toBytes();
      _chunks.clear();
      final pcm = Int16List.view(
          bytes.buffer, bytes.offsetInBytes, bytes.lengthInBytes ~/ 2);
      setState(() {
        _recording = false;
        _mineWav = bytes.isEmpty ? null : encodeWav(pcm, 16000);
      });
      return;
    }
    final granted = await Permission.microphone.request();
    if (!mounted) return;
    if (!granted.isGranted) {
      setState(() => _recordNote = 'Microphone permission was denied.');
      return;
    }
    try {
      final stream = await _recorder.startStream(const RecordConfig(
        encoder: AudioEncoder.pcm16bits,
        sampleRate: 16000,
        numChannels: 1,
      ));
      _chunks.clear();
      _recordSub = stream.listen(_chunks.add);
      setState(() {
        _recording = true;
        _mineWav = null;
        _recordNote = '';
      });
    } catch (_) {
      if (mounted) {
        setState(() => _recordNote = "Recording isn't available right now.");
      }
    }
  }

  Future<void> _playMine() async {
    final wav = _mineWav;
    if (wav == null) return;
    await _mine.setAudioSource(_MemoryWavSource(wav));
    await _mine.play();
  }

  /// Reciter word clip, then the learner's recording.
  Future<void> _compare() async {
    final key = _wordKey;
    final wav = _mineWav;
    if (key == null || wav == null) return;
    final parts = key.split(':').map(int.parse).toList();
    try {
      await _player.play(
          chapterId: parts[0], verseId: parts[1], position: parts[2]);
    } catch (_) {
      return;
    }
    await _playMine();
  }

  String _ruleName(String rule) {
    for (final entry in tajweedLegend) {
      if (entry.rule == rule) return entry.name;
    }
    return rule;
  }

  String _ruleNote(String rule) {
    for (final entry in tajweedLegend) {
      if (entry.rule == rule) return entry.note;
    }
    return '';
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _recordSub?.cancel();
    if (_recording) {
      unawaited(() async {
        try {
          await _recorder.stop();
        } catch (_) {/* already stopped */}
      }());
    }
    _recorder.dispose();
    _mine.dispose();
    _player.dispose();
    super.dispose();
  }

  Widget _card(String key, String marked) {
    final parts = key.split(':').map(int.parse).toList();
    final chapterId = parts[0];
    final verseId = parts[1];
    final position = parts[2];
    final spans = parseTajweed(marked);
    final rules = tajweedRulesIn(marked);
    final base = DefaultTextStyle.of(context).style.color;
    final ayahCount = verseWordCounts[chapterId - 1][verseId - 1];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Read this word aloud, colouring every marked rule.',
            style: Theme.of(context).textTheme.bodyMedium),
        const SizedBox(height: 8),
        Directionality(
          textDirection: TextDirection.rtl,
          child: Text.rich(
            TextSpan(children: [
              for (final span in spans)
                TextSpan(
                  text: span.text,
                  style: TextStyle(
                    fontSize: 32,
                    height: 2,
                    color:
                        span.rule == null ? base : tajweedColors[span.rule],
                  ),
                ),
            ]),
            textAlign: TextAlign.center,
          ),
        ),
        Directionality(
          textDirection: TextDirection.rtl,
          child: Text.rich(
            TextSpan(children: [
              for (var p = 1; p <= ayahCount; p++)
                TextSpan(
                  text: '${parseTajweed(_markedFor('$chapterId:$verseId:$p') ?? '')
                          .map((span) => span.text)
                          .join()} ',
                  style: TextStyle(
                    fontSize: 14,
                    height: 2,
                    color: p == position
                        ? Theme.of(context).colorScheme.primary
                        : Theme.of(context).textTheme.bodySmall?.color,
                    fontWeight:
                        p == position ? FontWeight.bold : FontWeight.normal,
                  ),
                ),
            ]),
          ),
        ),
        Text('Surah $chapterId, ayah $verseId',
            style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 8),
        for (final rule in rules)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Text.rich(TextSpan(children: [
              TextSpan(
                  text: _ruleName(rule),
                  style: TextStyle(
                      fontWeight: FontWeight.bold,
                      color: tajweedColors[rule])),
              TextSpan(text: ' — ${_ruleNote(rule)}'),
            ]), style: Theme.of(context).textTheme.bodySmall),
          ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 4,
          children: [
            FilledButton.tonalIcon(
              icon: const Icon(Icons.graphic_eq, size: 18),
              label: const Text('Play word'),
              onPressed: () => _player
                  .play(
                      chapterId: chapterId,
                      verseId: verseId,
                      position: position)
                  .catchError((_) {}),
            ),
            FilledButton.tonalIcon(
              icon: const Icon(Icons.volume_up, size: 18),
              label: const Text('Play ayah'),
              onPressed: () => _player
                  .play(chapterId: chapterId, verseId: verseId)
                  .catchError((_) {}),
            ),
            OutlinedButton.icon(
              icon: Icon(_recording ? Icons.stop : Icons.mic, size: 18),
              label:
                  Text(_recording ? 'Stop' : 'Record my attempt'),
              onPressed: _toggleRecording,
            ),
            if (_mineWav != null)
              OutlinedButton.icon(
                icon: const Icon(Icons.play_arrow, size: 18),
                label: const Text('Play mine'),
                onPressed: _playMine,
              ),
            if (_mineWav != null)
              OutlinedButton(
                  onPressed: _compare, child: const Text('Compare')),
          ],
        ),
        if (_recordNote.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(_recordNote,
                style: Theme.of(context).textTheme.bodySmall),
          ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: FilledButton(
                  onPressed: () => _assess(true),
                  child: const Text('Got it')),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton(
                  onPressed: () => _assess(false),
                  child: const Text('Again')),
            ),
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    final key = _wordKey;
    final marked = key == null ? null : _markedFor(key);
    final accuracy =
        tajweedAccuracy(widget.store.drillScores, _seeded ? 'all' : _family);
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Say it with the rules.',
                style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 4),
            Text(
              [
                if (_shown > 0) 'This session: $_good/$_shown got it',
                if ((accuracy['asked'] as num) > 0)
                  'Rule accuracy: ${accuracy['correct']}/${accuracy['asked']}'
                else
                  'No practice recorded yet',
              ].join(' · '),
              style: Theme.of(context).textTheme.bodySmall,
            ),
            if (_slug != widget.reciterSlug)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                    'Word clips use ${segmentReciters[_slug]!.name}.',
                    style: Theme.of(context).textTheme.bodySmall),
              ),
            if (_error.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(_error,
                    style:
                        TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            if (data == null)
              const Padding(
                  padding: EdgeInsets.only(top: 12),
                  child: Text('Loading tajweed data…')),
            if (data != null && data.words.isEmpty)
              const Padding(
                padding: EdgeInsets.only(top: 12),
                child: Text(
                    'Tajweed markup is unavailable right now, so practice cannot start.'),
              ),
            if (data != null && data.words.isNotEmpty && !_started) ...[
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _family,
                decoration: const InputDecoration(labelText: 'Rules'),
                items: [
                  const DropdownMenuItem(
                      value: 'all', child: Text('All rules')),
                  for (final family in tajweedFamilies)
                    DropdownMenuItem(
                        value: family.id, child: Text(family.name)),
                ],
                onChanged: (value) => setState(() => _family = value!),
              ),
              const SizedBox(height: 8),
              SegmentedButton<bool>(
                segments: [
                  ButtonSegment(
                      value: false,
                      label: Text('This chapter (${widget.chapterId})')),
                  const ButtonSegment(
                      value: true, label: Text('Whole Quran')),
                ],
                selected: {_wholeQuran},
                onSelectionChanged: (values) =>
                    setState(() => _wholeQuran = values.first),
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                icon: const Icon(Icons.graphic_eq),
                label: const Text('Start'),
                onPressed: () {
                  setState(() => _started = true);
                  _next();
                },
              ),
            ],
            if (marked != null && key != null) ...[
              const SizedBox(height: 12),
              _card(key, marked),
            ],
            if (_started)
              TextButton(
                onPressed: () {
                  _discardRecording();
                  Navigator.of(context).pop();
                },
                child: const Text('Done'),
              ),
          ],
        ),
      ),
    );
  }
}
