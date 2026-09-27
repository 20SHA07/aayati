// The Madani Mushaf reader + live recitation-following screen.
// Page model + QCF glyphs come from the bundled quran_data assets; recitation
// state is owned by SessionController (packages/recitation-core Dart port).
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';

import '../audio/word_audio.dart';
import '../capture.dart';
import '../mushaf/mushaf_script.dart';
import '../mushaf/page_model.dart';
import '../mushaf/page_view.dart';
import '../mushaf/text_page_view.dart';
import '../phrase_segmenter.dart';
import '../reader_prefs.dart';
import '../recognizer.dart';
import '../recitation/session_controller.dart';
import '../sessions/session_store.dart';
import '../silero_vad.dart';
import '../tajweed/tajweed.dart';
import '../voice_pack.dart';
import 'pack_screen.dart';
import 'sessions_screen.dart';

class ReaderScreen extends StatefulWidget {
  const ReaderScreen({super.key});

  @override
  State<ReaderScreen> createState() => _ReaderScreenState();
}

class _ReaderScreenState extends State<ReaderScreen> {
  final _pack = VoicePackManager();
  final _pageController = PageController(initialPage: 0, viewportFraction: 1);
  final Map<int, Future<MushafPage>> _pageCache = {};
  final Map<int, Future<String>> _fontCache = {};

  SessionController? _session;
  QuranRecognizer? _recognizer;
  SpeechDetector? _detector;
  Map<String, String> _paths = const {};
  Capture? _capture;
  StreamSubscription<SegmentResult>? _sub;
  MushafScript _script = fallbackScript;
  ReaderPrefs _prefs = ReaderPrefs();
  TajweedData? _tajweed;
  WordAudioPlayer? _audio;
  SessionStore? _store;
  Timer? _checkpointTimer;
  Json? _pendingResume;
  StreamSubscription<int?>? _listenSub;
  String? _listeningWordKey;
  bool _audioBusy = false;
  bool _listenPanelOpen = false;
  bool _listeningAudio = false;

  String _status = 'Loading…';
  bool _listening = false;
  bool _findStart = true;
  int _page = 1; // 1-based Mushaf page

  Future<MushafPage> _loadPage(int page) => _pageCache.putIfAbsent(
      page, () => loadMushafPage(_script, page));

  Future<String> _loadFont(int page) =>
      _fontCache.putIfAbsent(page, () => MushafFonts.load(_script, page));

  Future<void> _setScript(MushafScript script) async {
    if (script.id == _script.id) return;
    _script = script;
    _pageCache.clear();
    _fontCache.clear();
    setState(() => _page = 1);
    if (_pageController.hasClients) _pageController.jumpToPage(0);
    await saveSelectedScript(script.id);
  }

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    _script = await loadSelectedScript();
    _prefs = await loadReaderPrefs();
    if (mounted) setState(() {});
    try {
      // Parse the 1.5 MB reference JSON off the UI isolate.
      final json = await rootBundle.loadString(
          'packages/quran_data/assets/quran-reference-v1.json');
      final words = await SessionController.loadReference(json);
      _session = SessionController(referenceText: words)
        ..addListener(_onSessionChanged);
      _session!.sessionStore = await SessionStore.open();
      _store = _session!.sessionStore;
    } catch (e) {
      setState(() => _status = 'Reference failed to load: $e');
      return;
    }
    try {
      final manifest = await _pack.fetchManifest();
      if (await _pack.isReady(manifest)) {
        await _loadRecognizer();
      } else {
        setState(() => _status = 'Voice pack needs download — open the menu');
      }
    } catch (_) {
      setState(() => _status =
          _recognizer == null ? 'Pack check failed — open the menu' : 'Ready');
    }
    if (_recognizer != null) setState(() => _status = 'Ready');
  }

  Future<void> _loadRecognizer() async {
    _paths = await _pack.paths();
    setState(() => _status = 'Loading recognizer…');
    _recognizer = await Future(() => QuranRecognizer.create(
          encoder: _paths['encoder.onnx']!,
          decoder: _paths['decoder.onnx']!,
          joiner: _paths['joiner.onnx']!,
          tokens: _paths['tokens.txt']!,
        ));
    // Silero VAD is optional: a missing file or a failed construction falls
    // back to the energy-only path (the segmenter logs 'vad-fallback').
    try {
      _detector =
          await Future(() => SileroSpeechDetector(_paths['silero_vad.onnx']!));
    } catch (_) {
      _detector = null;
    }
  }

  void _onSessionChanged() {
    final session = _session;
    if (session == null || !mounted) return;
    if (session.currentPage != _page) {
      _page = session.currentPage;
      _pageController.animateToPage(_page - 1,
          duration: const Duration(milliseconds: 300), curve: Curves.easeOut);
    }
    setState(() {});
  }

  Future<void> _toggleMic() async {
    if (_listening) {
      _checkpointTimer?.cancel();
      await _capture?.stop();
      _session?.stop();
      setState(() {
        _listening = false;
        _status = 'Ready';
      });
      return;
    }
    final recognizer = _recognizer;
    final session = _session;
    if (recognizer == null) {
      setState(() =>
          _status = 'Download the voice pack first (menu → Voice pack)');
      return;
    }
    if (session == null) return;
    // Default start: the page's first recitable word, or the tapped word.
    String? startKey = session.startWordKey;
    if (startKey == null) {
      final page = await _loadPage(_page);
      startKey = page.recitableWords.firstOrNull?.wordKey;
    }
    // Hidden-verses preference feeds the journal's memorization flag.
    session.memorization = _prefs.hiddenVerses;
    final resume = _pendingResume;
    _pendingResume = null;
    session.start(
        startKey: startKey, findStart: _findStart, resumeSession: resume);
    await _startCapture();
  }

  /// Resume a stored session from the Sessions screen: the journal is
  /// restored and the aligner anchors at the exact open word.
  Future<void> _resumeSession(Json session) async {
    _pendingResume = session;
    if (_listening) return;
    await _toggleMic();
  }

  /// Starts microphone capture into the existing SessionController. Used both
  /// by the mic button and to resume capture after word audio finishes.
  Future<void> _startCapture() async {
    final recognizer = _recognizer;
    final session = _session;
    if (recognizer == null || session == null) return;
    _capture = Capture(
        decode: (pcm) => recognizer.transcribe(pcm), detector: _detector);
    _sub = _capture!.results.listen(session.acceptResult);
    try {
      await _capture!.start();
      // 5 s checkpoint cadence while the microphone is open (caller's job in
      // the shared contract — same as the web reader's interval).
      _checkpointTimer?.cancel();
      _checkpointTimer = Timer.periodic(const Duration(seconds: 5), (_) {
        if (_session?.journal.isListening == true) {
          _session?.checkpoint('active');
        }
      });
      setState(() {
        _listening = true;
        _status = _findStart ? 'Finding your place…' : 'Listening';
      });
    } catch (e) {
      session.stop();
      setState(() => _status = '$e');
    }
  }

  WordAudioPlayer _player() {
    final slug = _prefs.listeningReciter;
    final audio = _audio;
    if (audio != null && audio.reciterSlug == slug) return audio;
    audio?.dispose();
    return _audio = WordAudioPlayer(slug);
  }

  /// Whether the selected reciter has bundled word segments.
  bool get _audioSupported => _player().supported;

  /// Plays a word clip (or the whole ayah when [position] is null; from
  /// [position] to the ayah end when [from] is true). Capture is stopped for
  /// playback so the speaker can't feed the recognizer, then the SAME session
  /// resumes — matching the web reader's pause/resume behaviour.
  Future<void> _playAudio(
      {required int chapterId,
      required int verseId,
      int? position,
      bool from = false}) async {
    final wasListening = _listening && _session?.isActive == true;
    if (wasListening) await _capture?.stop();
    setState(() => _audioBusy = true);
    try {
      await _player()
          .play(chapterId: chapterId, verseId: verseId, position: position, from: from);
    } catch (_) {
      if (mounted) setState(() => _status = 'Audio unavailable');
    }
    if (!mounted) return;
    setState(() => _audioBusy = false);
    if (wasListening && _session?.isActive == true) {
      await _startCapture();
    }
  }

  /// Tapping a word: a hidden word is revealed as a hint (no credit), the
  /// held word plays its audio, otherwise it selects the start position.
  void _onWordTap(MushafWord word) {
    final session = _session;
    if (session != null &&
        session.memorizationActive &&
        !session.revealed.contains(word.wordKey)) {
      session.recordHint(word.wordKey);
      setState(() {});
      return;
    }
    if (!_listening) {
      _session?.selectStart(word.wordKey);
      return;
    }
    final held = _session?.waitingKey ?? _session?.issueKey;
    if (word.wordKey == held) {
      _playAudio(
          chapterId: word.chapterId, verseId: word.verseId, position: word.position);
    }
  }

  /// Long-press: "Play from this word" — ayah audio starting at that word's
  /// segment (only when the selected reciter has segments).
  void _onWordLongPress(MushafWord word) {
    if (!_audioSupported) return;
    showModalBottomSheet<void>(
      context: context,
      builder: (sheet) => SafeArea(
        child: ListTile(
          leading: const Icon(Icons.play_circle_outline),
          title: Text('Play from this word — ${word.wordKey}'),
          onTap: () {
            Navigator.of(sheet).pop();
            _playAudio(
                chapterId: word.chapterId,
                verseId: word.verseId,
                position: word.position,
                from: true);
          },
        ),
      ),
    );
  }

  /// Listening mode: plays the current page's first ayah × the repeat count,
  /// highlighting each spoken word and turning pages as it crosses them.
  Future<void> _startListening() async {
    final audio = _player();
    if (!audio.supported) return;
    final page = await _loadPage(_page);
    final first = page.recitableWords.firstOrNull;
    if (first == null || !mounted) return;
    setState(() => _listeningAudio = true);
    try {
      for (var repeat = 0;
          repeat < _prefs.listeningRepeats && _listeningAudio;
          repeat++) {
        await _listenSub?.cancel();
        _listenSub = audio
            .positionStream(first.chapterId, first.verseId)
            .listen((position) {
          if (position == null || !mounted) return;
          final key = '${first.chapterId}:${first.verseId}:$position';
          setState(() => _listeningWordKey = key);
          final target = wordPage(key);
          if (target != null &&
              target != _page &&
              _pageController.hasClients) {
            _pageController.jumpToPage(target - 1);
            setState(() => _page = target);
          }
        });
        await audio.play(chapterId: first.chapterId, verseId: first.verseId);
      }
    } catch (_) {
      if (mounted) setState(() => _status = 'Audio unavailable');
    }
    if (mounted) {
      setState(() {
        _listeningAudio = false;
        _listeningWordKey = null;
      });
    }
  }

  Future<void> _stopListening() async {
    _listeningAudio = false;
    await _listenSub?.cancel();
    _listenSub = null;
    await _audio?.stop();
    if (mounted) setState(() => _listeningWordKey = null);
  }

  /// Tajweed data is loaded lazily — when text mode is built with colours on,
  /// or when a correction card needs the expected word's markup.
  void _ensureTajweed() {
    if (_tajweed != null) return;
    TajweedData.load().then((data) {
      if (mounted) setState(() => _tajweed = data);
    });
  }

  /// Hidden-verses mode: a word not yet confirmed/tentative/held/hinted shows
  /// as a placeholder bar.
  bool _isWordHidden(String key) {
    final session = _session;
    if (session == null || !session.memorizationActive) return false;
    return !session.revealed.contains(key);
  }

  RecitationWordState _wordState(String key) {
    final session = _session;
    if (session == null || !_listening) return RecitationWordState.none;
    if (key == session.issueKey) return RecitationWordState.issue;
    if (key == session.waitingKey) return RecitationWordState.waiting;
    if (session.confirmed.contains(key)) return RecitationWordState.confirmed;
    if (session.tentative.contains(key)) return RecitationWordState.tentative;
    return RecitationWordState.none;
  }

  String get _statusText {
    if (_listening && _session != null) {
      switch (_session!.status) {
        case SessionStatus.findingStart:
          return 'Finding your place…';
        case SessionStatus.holdingAtIssue:
          return 'Holding at ${_session!.waitingKey ?? _session!.issueKey}';
        case SessionStatus.listening:
          return 'Listening';
        case SessionStatus.idle:
          break;
      }
    }
    return _status;
  }

  @override
  void dispose() {
    _checkpointTimer?.cancel();
    _listenSub?.cancel();
    _audio?.dispose();
    _sub?.cancel();
    _capture?.dispose();
    _recognizer?.free();
    _pageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_prefs.readingMode == ReadingMode.text && _prefs.tajweedColors) {
      _ensureTajweed();
    }
    return Scaffold(
      body: SafeArea(
        child: PageView.builder(
          controller: _pageController,
          // RTL mushaf: swipe right → next page.
          reverse: true,
          itemCount: _script.pages,
          onPageChanged: (index) {
            setState(() => _page = index + 1);
            if (_session?.journal.isListening == true) {
              _session?.checkpoint('active');
            }
          },
          itemBuilder: (context, index) {
            final page = index + 1;
            return FutureBuilder<List<Object>>(
              future: Future.wait<Object>([
                _loadPage(page),
                _loadFont(page).catchError((_) => ''),
              ]),
              builder: (context, snapshot) {
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final mushaf = snapshot.data![0] as MushafPage;
                final family = snapshot.data![1] as String;
                if (_prefs.readingMode == ReadingMode.text) {
                  return MushafTextPage(
                    page: mushaf,
                    tajweed: _tajweed,
                    tajweedOn: _prefs.tajweedColors,
                    wordState: _wordState,
                    listeningKey: _listeningWordKey,
                    onWordTap: _onWordTap,
                    onWordLongPress: _onWordLongPress,
                    isWordHidden: _isWordHidden,
                    hideMarkers: _prefs.hideMarkers,
                  );
                }
                return Padding(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 10, vertical: 6),
                  child: MushafPageView(
                    page: mushaf,
                    script: _script,
                    fontFamily: family.isEmpty ? null : family,
                    wordState: _wordState,
                    listeningKey: _listeningWordKey,
                    onWordTap: _onWordTap,
                    onWordLongPress: _onWordLongPress,
                    isWordHidden: _isWordHidden,
                    hideMarkers: _prefs.hideMarkers,
                  ),
                );
              },
            );
          },
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ?_correctionCard,
            if (_listenPanelOpen) _listeningPanel,
            _BottomBar(
              page: _page,
              listening: _listening,
              status: _statusText,
              findStart: _findStart,
              listeningOpen: _listenPanelOpen,
              playingAudio: _listeningAudio,
              onMic: _toggleMic,
              onFindStartChanged: (v) => setState(() => _findStart = v),
              onToggleListening: () =>
                  setState(() => _listenPanelOpen = !_listenPanelOpen),
              onOpenSessions: () async {
                final store = _store;
                if (store == null) return;
                final resumed = await Navigator.of(context)
                    .push<Map<String, dynamic>>(MaterialPageRoute(
                        builder: (_) => SessionsScreen(store: store)));
                if (resumed != null && mounted) await _resumeSession(resumed);
              },
              onOpenPack: () => Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => RecitationScreen(
                      script: _script,
                      onScriptChanged: _setScript,
                      prefs: _prefs,
                      onPrefsChanged: (prefs) {
                        setState(() => _prefs = prefs);
                        saveReaderPrefs(prefs);
                      }))),
            ),
          ],
        ),
      ),
    );
  }

  /// Correction card shown while the session holds at a word: expected word
  /// (tajweed-coloured, large), its ayah ref, the heard fragment when the
  /// aligner captured one, and Play word / Play ayah / Show word (reveal only
  /// — it navigates to the word, it does NOT grant recognition credit).
  Widget? get _correctionCard {
    final session = _session;
    if (!_listening ||
        session == null ||
        session.status != SessionStatus.holdingAtIssue) {
      return null;
    }
    final key = session.waitingKey ?? session.issueKey;
    if (key == null) return null;
    _ensureTajweed();
    final ref = key.split(':').take(2).join(':');
    final parts = key.split(':').map(int.tryParse).toList();
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 4),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(12),
        border:
            Border.all(color: Theme.of(context).dividerColor, width: 0.5),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _ExpectedWord(
                        wordKey: key,
                        tajweed: _tajweed,
                        enabled: true,
                        loadPage: _loadPage),
                    Text(ref,
                        style: Theme.of(context).textTheme.bodySmall),
                  ],
                ),
              ),
              if (session.heardText?.isNotEmpty == true)
                Expanded(
                  child: Text(
                    'You said: ${session.heardText}',
                    textDirection: TextDirection.rtl,
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: [
              if (_audioSupported && parts.length == 3)
                FilledButton.tonalIcon(
                  icon: const Icon(Icons.graphic_eq, size: 18),
                  label: const Text('Play word'),
                  onPressed: _audioBusy
                      ? null
                      : () => _playAudio(
                          chapterId: parts[0]!,
                          verseId: parts[1]!,
                          position: parts[2]!),
                ),
              FilledButton.tonalIcon(
                icon: const Icon(Icons.volume_up, size: 18),
                label: const Text('Play ayah'),
                onPressed: _audioBusy
                    ? null
                    : () => _playAudio(
                        chapterId: parts[0] ?? 1, verseId: parts[1] ?? 1),
              ),
              TextButton.icon(
                icon: const Icon(Icons.visibility, size: 18),
                label: const Text('Show word'),
                onPressed: () {
                  // Reveal only: records a hint (no unaided-memory credit).
                  session.recordHint(key);
                  final target = wordPage(key);
                  if (target != null && _pageController.hasClients) {
                    _pageController.jumpToPage(target - 1);
                    setState(() => _page = target);
                  }
                },
              ),
            ],
          ),
        ],
      ),
    );
  }

  /// Listening-mode panel: reciter picker, repeat count, play/stop for the
  /// current ayah.
  Widget get _listeningPanel {
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 4),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          DropdownButton<String>(
            value: segmentReciters.containsKey(_prefs.listeningReciter)
                ? _prefs.listeningReciter
                : 'alafasy',
            underline: const SizedBox.shrink(),
            items: [
              for (final entry in segmentReciters.entries)
                DropdownMenuItem(
                    value: entry.key, child: Text(entry.value.name)),
            ],
            onChanged: (value) {
              if (value == null) return;
              setState(() => _prefs.listeningReciter = value);
              saveReaderPrefs(_prefs);
            },
          ),
          const SizedBox(width: 8),
          DropdownButton<int>(
            value: _prefs.listeningRepeats,
            underline: const SizedBox.shrink(),
            items: const [
              DropdownMenuItem(value: 1, child: Text('×1')),
              DropdownMenuItem(value: 2, child: Text('×2')),
              DropdownMenuItem(value: 3, child: Text('×3')),
            ],
            onChanged: (value) {
              if (value == null) return;
              setState(() => _prefs.listeningRepeats = value);
              saveReaderPrefs(_prefs);
            },
          ),
          const Spacer(),
          FilledButton.tonalIcon(
            icon: Icon(_listeningAudio ? Icons.stop : Icons.play_arrow),
            label: Text(_listeningAudio ? 'Stop' : 'Play'),
            onPressed:
                _listeningAudio ? _stopListening : _startListening,
          ),
        ],
      ),
    );
  }
}

/// Expected word inside the correction card: canonical text looked up from the
/// word's own page, coloured by tajweed markup when loaded.
class _ExpectedWord extends StatelessWidget {
  const _ExpectedWord(
      {required this.wordKey,
      required this.tajweed,
      required this.enabled,
      required this.loadPage});

  final String wordKey;
  final TajweedData? tajweed;
  final bool enabled;
  final Future<MushafPage> Function(int page) loadPage;

  @override
  Widget build(BuildContext context) {
    final pageNumber = wordPage(wordKey);
    if (pageNumber == null) return const SizedBox.shrink();
    return FutureBuilder<MushafPage>(
      future: loadPage(pageNumber),
      builder: (context, snapshot) {
        final word = snapshot.data?.recitableWords
            .where((w) => w.wordKey == wordKey)
            .firstOrNull;
        final marked = tajweed?.markupFor(wordKey);
        final text = word?.text ??
            (marked == null
                ? null
                : parseTajweed(marked).map((span) => span.text).join());
        if (text == null) return const SizedBox.shrink();
        final spans = enabled
            ? (tajweed?.spansFor(wordKey, text) ?? [TajweedSpan(text: text)])
            : [TajweedSpan(text: text)];
        final base = Theme.of(context).colorScheme.onSurface;
        return RichText(
          textDirection: TextDirection.rtl,
          text: TextSpan(
            style: TextStyle(
                fontFamily: 'Noto Naskh Arabic',
                fontSize: 30,
                color: base),
            children: [
              for (final span in spans)
                TextSpan(
                    text: span.text,
                    style: TextStyle(
                        color: enabled
                            ? tajweedColors[span.rule] ?? base
                            : base)),
            ],
          ),
        );
      },
    );
  }
}


class _BottomBar extends StatelessWidget {
  const _BottomBar({
    required this.page,
    required this.listening,
    required this.status,
    required this.findStart,
    required this.listeningOpen,
    required this.playingAudio,
    required this.onMic,
    required this.onFindStartChanged,
    required this.onToggleListening,
    required this.onOpenSessions,
    required this.onOpenPack,
  });

  final int page;
  final bool listening;
  final String status;
  final bool findStart;
  final bool listeningOpen;
  final bool playingAudio;
  final VoidCallback onMic;
  final ValueChanged<bool> onFindStartChanged;
  final VoidCallback onToggleListening;
  final VoidCallback onOpenSessions;
  final VoidCallback onOpenPack;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        child: Row(
          children: [
            Text('Page $page'),
            const SizedBox(width: 12),
            Expanded(
              child: Text(status,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center),
            ),
            IconButton(
              tooltip: 'Find my starting place',
              icon: Icon(
                  findStart ? Icons.my_location : Icons.location_disabled),
              onPressed: listening ? null : () => onFindStartChanged(!findStart),
            ),
            IconButton(
              tooltip: 'Listening mode',
              color: playingAudio ? Colors.lightBlue : null,
              icon: Icon(listeningOpen
                  ? Icons.headphones
                  : Icons.headphones_outlined),
              onPressed: onToggleListening,
            ),
            IconButton(
              tooltip: listening ? 'Stop recitation' : 'Start recitation',
              iconSize: 34,
              color: listening ? Colors.red : null,
              icon: Icon(listening ? Icons.stop_circle : Icons.mic),
              onPressed: onMic,
            ),
            PopupMenuButton<String>(
              onSelected: (value) {
                if (value == 'pack') onOpenPack();
                if (value == 'sessions') onOpenSessions();
              },
              itemBuilder: (_) => const [
                PopupMenuItem(
                    value: 'sessions', child: Text('Sessions & progress')),
                PopupMenuItem(
                    value: 'pack',
                    child: Text('Voice pack & sample test')),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
