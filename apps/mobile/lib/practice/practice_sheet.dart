// Practice sheet — mobile counterpart of apps/web/app/reader-practice.tsx.
// Choose a verse range, listen with repeats/speed/gaps (word highlight via
// onListeningWord), start a fixed-range practice session, or draw a random
// verse "test me" from the persisted spot bag.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';

import '../audio/word_audio.dart';
import '../theme.dart';
import 'spot_bag.dart';

/// What the sheet asks the reader to do after it closes.
class PracticeRequest {
  const PracticeRequest(this.range, {this.test = false})
      : tajweedQuiz = false,
        tajweedDrill = false;

  /// Opens the tajweed knowledge quiz instead of a recitation practice; only
  /// `range['chapterId']` is meaningful (it seeds the chapter scope).
  const PracticeRequest.tajweedQuiz(this.range)
      : test = false,
        tajweedQuiz = true,
        tajweedDrill = false;

  /// Opens the guided tajweed drill instead of a recitation practice; only
  /// `range['chapterId']` is meaningful (it seeds the chapter scope).
  const PracticeRequest.tajweedDrill(this.range)
      : test = false,
        tajweedQuiz = false,
        tajweedDrill = true;

  /// `{chapterId, firstVerse, lastVerse}` — for tests this is one verse.
  final Json range;
  final bool test;
  final bool tajweedQuiz;
  final bool tajweedDrill;
}

Future<PracticeRequest?> showPracticeSheet(
  BuildContext context, {
  required int chapterId,
  required int verseId,
  required SpotBagStore bags,
  required void Function(String? wordKey) onListeningWord,
}) {
  return showModalBottomSheet<PracticeRequest>(
    context: context,
    isScrollControlled: true,
    builder: (_) => Padding(
      padding: EdgeInsets.only(
          bottom: MediaQuery.of(context).viewInsets.bottom),
      child: PracticeSheet(
        chapterId: chapterId,
        verseId: verseId,
        bags: bags,
        onListeningWord: onListeningWord,
      ),
    ),
  );
}

class PracticeSheet extends StatefulWidget {
  const PracticeSheet({
    super.key,
    required this.chapterId,
    required this.verseId,
    required this.bags,
    required this.onListeningWord,
  });

  final int chapterId;
  final int verseId;
  final SpotBagStore bags;
  final void Function(String? wordKey) onListeningWord;

  @override
  State<PracticeSheet> createState() => _PracticeSheetState();
}

class _PracticeSheetState extends State<PracticeSheet> {
  late int _chapter = widget.chapterId;
  late final TextEditingController _first =
      TextEditingController(text: '${widget.verseId}');
  late final TextEditingController _last =
      TextEditingController(text: '${widget.verseId}');
  String _reciter = 'alafasy';
  int _verseRepeats = 1;
  int _rangeRepeats = 1;
  double _speed = 1;
  int _gapSeconds = 0;
  bool _listening = false;
  String _status = '';
  int _run = 0;
  WordAudioPlayer? _player;
  StreamSubscription<int?>? _positionSub;
  Map<int, String>? _chapterNames;

  Json get _range =>
      {'chapterId': _chapter, 'firstVerse': _firstVerse, 'lastVerse': _lastVerse};

  int get _firstVerse => int.tryParse(_first.text) ?? 0;
  int get _lastVerse => int.tryParse(_last.text) ?? 0;
  bool get _valid => validPracticeRange(_range);

  @override
  void initState() {
    super.initState();
    _first.addListener(_refresh);
    _last.addListener(_refresh);
    _loadChapterNames();
  }

  void _refresh() => setState(() {});

  /// Transliterations for the chapter picker, loaded once from the bundled
  /// per-chapter files (small JSONs; lazy and cached).
  Future<void> _loadChapterNames() async {
    final names = <int, String>{};
    await Future.wait(List.generate(114, (index) async {
      try {
        // quran/<id>.json carries {id, name, transliteration, ...} — read the
        // raw file to get transliteration without parsing verses.
        final raw = await rootBundle
            .loadString('packages/quran_data/assets/quran/${index + 1}.json');
        final start = raw.indexOf('"transliteration"');
        if (start < 0) return;
        final keyEnd = raw.indexOf(':', start);
        final quoteStart = raw.indexOf('"', keyEnd) + 1;
        final quoteEnd = raw.indexOf('"', quoteStart);
        names[index + 1] = raw.substring(quoteStart, quoteEnd);
      } catch (_) {/* fall back to "Chapter N" */}
    }));
    if (mounted) setState(() => _chapterNames = names);
  }

  WordAudioPlayer _playerFor() {
    final player = _player;
    if (player != null && player.reciterSlug == _reciter) return player;
    player?.dispose();
    return _player = WordAudioPlayer(_reciter);
  }

  Future<void> _stopListening() async {
    _run++;
    await _positionSub?.cancel();
    _positionSub = null;
    await _player?.stop();
    widget.onListeningWord(null);
    if (mounted) setState(() => _listening = false);
  }

  /// Plays the shared listening queue (range × verse repeats × range rounds),
  /// reporting the spoken word for highlight/auto-turn and waiting the chosen
  /// gap between steps.
  Future<void> _listen() async {
    if (_listening) {
      await _stopListening();
      return;
    }
    if (!_valid) {
      setState(() => _status = 'Choose a valid verse range.');
      return;
    }
    final queue = buildListeningQueue({
      ..._range,
      'verseRepeats': _verseRepeats,
      'rangeRepeats': _rangeRepeats,
      'gapSeconds': _gapSeconds,
    });
    final player = _playerFor();
    final run = ++_run;
    setState(() => _listening = true);
    try {
      await player.setSpeed(_speed);
      for (var index = 0; index < queue.length; index++) {
        if (run != _run || !mounted) return;
        final step = queue[index];
        final chapter = step['chapterId'] as int;
        final verse = step['verseId'] as int;
        setState(() => _status =
            'Verse $verse · ${step['repeat']}/$_verseRepeats · round ${step['round']}/$_rangeRepeats');
        await _positionSub?.cancel();
        _positionSub =
            player.positionStream(chapter, verse).listen((position) {
          if (run != _run || !mounted) return;
          widget.onListeningWord(
              position == null ? null : '$chapter:$verse:$position');
        });
        await player.play(chapterId: chapter, verseId: verse);
        if (run != _run || !mounted) return;
        if (index + 1 < queue.length && _gapSeconds > 0) {
          setState(
              () => _status = 'Your turn · $_gapSeconds seconds to repeat');
          await Future<void>.delayed(Duration(seconds: _gapSeconds));
        }
      }
    } catch (_) {
      if (mounted) {
        setState(() => _status =
            'The recording could not play. Check your connection and retry.');
      }
    }
    if (run != _run || !mounted) return;
    await _stopListening();
    if (mounted) {
      setState(() => _status = 'Listening complete. Try the verses from memory.');
    }
  }

  /// "Test me": the reader draws one verse from the persisted bag only when
  /// the practice actually starts — a cancelled/failed navigation leaves the
  /// question available (web contract).
  void _test() {
    if (!_valid) return;
    Navigator.of(context).pop(PracticeRequest(_range, test: true));
  }

  @override
  void dispose() {
    _run++;
    _positionSub?.cancel();
    _player?.stop();
    _player?.dispose();
    widget.onListeningWord(null);
    _first.dispose();
    _last.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final total = verseWordCounts[_chapter - 1].length;
    final names = _chapterNames;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Listen. Repeat. Remember.',
                style: hifzDisplay(context, 22)),
            const SizedBox(height: 12),
            DropdownButtonFormField<int>(
              initialValue: _chapter,
              decoration: const InputDecoration(labelText: 'Chapter'),
              items: [
                for (var id = 1; id <= 114; id++)
                  DropdownMenuItem(
                      value: id,
                      child: Text(
                          '$id. ${names?[id] ?? ''}'.trim())),
              ],
              onChanged: (value) {
                if (value == null) return;
                setState(() {
                  _chapter = value;
                  _first.text = '1';
                  _last.text = '1';
                });
              },
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _first,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                        labelText: 'From verse (1–$total)'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _last,
                    keyboardType: TextInputType.number,
                    decoration:
                        const InputDecoration(labelText: 'To verse'),
                  ),
                ),
              ],
            ),
            if (!_valid)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                    'Choose verses from 1 to $total, with the start before the end.',
                    style: TextStyle(
                        color: Theme.of(context).colorScheme.error)),
              ),
            const Divider(height: 24),
            Wrap(
              spacing: 12,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                _dropdown<String>(
                    label: 'Voice',
                    value: _reciter,
                    items: [
                      for (final entry in segmentReciters.entries)
                        DropdownMenuItem(
                            value: entry.key,
                            child: Text(entry.value.name)),
                    ],
                    onChanged: (value) => setState(() => _reciter = value!)),
                _dropdown<int>(
                    label: 'Each verse',
                    value: _verseRepeats,
                    items: const [
                      DropdownMenuItem(value: 1, child: Text('×1')),
                      DropdownMenuItem(value: 2, child: Text('×2')),
                      DropdownMenuItem(value: 3, child: Text('×3')),
                      DropdownMenuItem(value: 5, child: Text('×5')),
                      DropdownMenuItem(value: 10, child: Text('×10')),
                    ],
                    onChanged: (value) =>
                        setState(() => _verseRepeats = value!)),
                _dropdown<int>(
                    label: 'Whole range',
                    value: _rangeRepeats,
                    items: const [
                      DropdownMenuItem(value: 1, child: Text('×1')),
                      DropdownMenuItem(value: 2, child: Text('×2')),
                      DropdownMenuItem(value: 3, child: Text('×3')),
                      DropdownMenuItem(value: 5, child: Text('×5')),
                      DropdownMenuItem(value: 10, child: Text('×10')),
                    ],
                    onChanged: (value) =>
                        setState(() => _rangeRepeats = value!)),
                _dropdown<double>(
                    label: 'Speed',
                    value: _speed,
                    items: [
                      for (final speed in practiceSpeeds)
                        DropdownMenuItem(
                            value: speed, child: Text('$speed×')),
                    ],
                    onChanged: (value) => setState(() => _speed = value!)),
                _dropdown<int>(
                    label: 'Time to repeat',
                    value: _gapSeconds,
                    items: const [
                      DropdownMenuItem(value: 0, child: Text('No pause')),
                      DropdownMenuItem(value: 2, child: Text('2 s')),
                      DropdownMenuItem(value: 5, child: Text('5 s')),
                      DropdownMenuItem(value: 10, child: Text('10 s')),
                    ],
                    onChanged: (value) =>
                        setState(() => _gapSeconds = value!)),
              ],
            ),
            if (_status.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(_status),
              ),
            const SizedBox(height: 12),
            FilledButton.icon(
              icon: Icon(_listening ? Icons.stop : Icons.headphones),
              label:
                  Text(_listening ? 'Stop listening' : 'Listen and repeat'),
              onPressed: _valid ? _listen : null,
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    icon: const Icon(Icons.psychology_outlined),
                    label: const Text('Practise from memory'),
                    onPressed: _valid
                        ? () => Navigator.of(context)
                            .pop(PracticeRequest(_range))
                        : null,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: OutlinedButton(
                    onPressed: _valid ? _test : null,
                    child: const Text('Test me'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              icon: const Icon(Icons.menu_book_outlined),
              label: const Text('Tajweed quiz'),
              onPressed: () => Navigator.of(context)
                  .pop(PracticeRequest.tajweedQuiz(_range)),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              icon: const Icon(Icons.graphic_eq),
              label: const Text('Tajweed practice'),
              onPressed: () => Navigator.of(context)
                  .pop(PracticeRequest.tajweedDrill(_range)),
            ),
            const SizedBox(height: 8),
            Text(
              '“Test me” picks one verse from your range. Questions change until you have tried every verse. Listening needs internet.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }

  Widget _dropdown<T>({
    required String label,
    required T value,
    required List<DropdownMenuItem<T>> items,
    required ValueChanged<T?> onChanged,
  }) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('$label ',
            style: Theme.of(context).textTheme.bodySmall),
        DropdownButton<T>(
            value: value,
            underline: const SizedBox.shrink(),
            items: items,
            onChanged: onChanged),
      ],
    );
  }
}
