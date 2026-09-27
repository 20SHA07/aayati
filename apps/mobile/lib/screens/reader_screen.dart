// The Madani Mushaf reader + live recitation-following screen.
// Page model + QCF glyphs come from the bundled quran_data assets; recitation
// state is owned by SessionController (packages/recitation-core Dart port).
import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';

import '../audio/word_audio.dart';
import '../capture.dart';
import '../goals/goals_store.dart';
import '../practice/practice_sheet.dart';
import '../practice/spot_bag.dart';
import '../mushaf/mushaf_script.dart';
import '../mushaf/page_model.dart';
import '../mushaf/page_view.dart';
import '../mushaf/text_page_view.dart';
import '../phrase_segmenter.dart';
import '../prefs.dart';
import '../recognizer.dart';
import '../recitation/session_controller.dart';
import '../resources/quran_resources.dart';
import '../review/review_screen.dart';
import '../sessions/session_store.dart';
import '../silero_vad.dart';
import '../tajweed/tajweed.dart';
import '../voice_pack.dart';
import 'goals_screen.dart';
import 'settings_screen.dart';
import 'tafsir_sheet.dart';
import 'sessions_screen.dart';

class ReaderScreen extends StatefulWidget {
  const ReaderScreen(
      {super.key,
      required this.prefs,
      this.sessions,
      this.resume,
      this.reviewWordKey,
      this.practiceRange,
      this.practiceTest = false});

  /// Unified app preferences (prefs.json) — shared with the settings screens.
  final AppPrefs prefs;

  /// Shared session store; when null the reader opens the singleton itself.
  final SessionStore? sessions;

  /// Resume anchor: a saved session record passed from Sessions/Home.
  final Json? resume;

  /// Review-scope anchor: opens held at this word with the locator off.
  final String? reviewWordKey;

  /// Fixed practice range `{chapterId, firstVerse, lastVerse}`.
  final Json? practiceRange;
  final bool practiceTest;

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

  TajweedData? _tajweed;
  WordAudioPlayer? _audio;
  SessionStore? _store;
  GoalsStore? _goals;
  SpotBagStore? _bags;
  Timer? _checkpointTimer;
  Json? _pendingResume;
  String? _pendingReviewWordKey;
  String? _listeningWordKey;
  bool _audioBusy = false;
  String? _lastAlertedIssue;

  AppPrefs get _prefs => widget.prefs;

  String _status = 'Loading…';
  bool _listening = false;
  int _page = 1; // 1-based Mushaf page

  Future<MushafPage> _loadPage(int page) => _pageCache.putIfAbsent(
      page, () => loadMushafPage(_script, page));

  Future<String> _loadFont(int page) =>
      _fontCache.putIfAbsent(page, () => MushafFonts.load(_script, page));

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    _script = await loadSelectedScript();
    if (mounted) setState(() {});
    try {
      // Parse the 1.5 MB reference JSON off the UI isolate.
      final json = await rootBundle.loadString(
          'packages/quran_data/assets/quran-reference-v1.json');
      final words = await SessionController.loadReference(json);
      _session = SessionController(referenceText: words)
        ..addListener(_onSessionChanged)
        ..onPracticeComplete = _onPracticeComplete;
      _session!.sessionStore = widget.sessions ?? await SessionStore.open();
      _store = _session!.sessionStore;
      _goals = await GoalsStore.open();
      _bags = await SpotBagStore.open();
      // Anchors passed in by the shell: resume a saved session, jump to a
      // review word, or arm a practice range.
      _pendingResume = widget.resume;
      _pendingReviewWordKey = widget.reviewWordKey;
      final range = widget.practiceRange;
      if (range != null) {
        try {
          _session!.preparePractice(range, test: widget.practiceTest);
          final target = wordPage(_session!.startWordKey ?? '1:1:1');
          if (target != null) _page = target;
        } catch (_) {}
      }
      final anchor = _pendingReviewWordKey ??
          (_pendingResume?['resumeWordKey'] as String?);
      final anchorPage = anchor == null ? null : wordPage(anchor);
      if (anchorPage != null) _page = anchorPage;
      if (_page > 1 && _pageController.hasClients) {
        _pageController.jumpToPage(_page - 1);
      }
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
    // Mistake feedback, once per unresolved word (web dedupe rule): alert
    // sound + haptic fire only when the hold lands on a NEW word.
    final holdKey = session.status == SessionStatus.holdingAtIssue
        ? (session.waitingKey ?? session.issueKey)
        : null;
    if (holdKey != null && holdKey != _lastAlertedIssue) {
      _lastAlertedIssue = holdKey;
      if (_prefs.mistakeSound) {
        SystemSound.play(SystemSoundType.alert);
      }
      if (_prefs.mistakeVibrate) {
        HapticFeedback.mediumImpact();
      }
    } else if (holdKey == null) {
      _lastAlertedIssue = null;
    }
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
      diagnosticsRecorder.finish();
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
    if (session.practiceRange == null) {
      session.memorization = _prefs.hiddenVerses;
    }
    final resume = _pendingResume;
    _pendingResume = null;
    // Review-scope practice and fixed ranges never run the locator (web:
    // autoFindStart is disabled when practiceRange/reviewWordKey are set).
    final reviewKey = _pendingReviewWordKey;
    _pendingReviewWordKey = null;
    session.start(
        startKey: reviewKey ?? startKey,
        findStart: _prefs.autoFindStart &&
            session.practiceRange == null &&
            reviewKey == null,
        resumeSession: resume);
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
    // Diagnostics recorder: opt-in, in-memory only. Mirrors the web recorder —
    // PCM chunks + structured events, exported only via explicit user share.
    final diagnostics = _prefs.voiceDiagnostics ? diagnosticsRecorder : null;
    if (diagnostics != null) {
      diagnostics.begin({
        'script': _script.id,
        'rawMicrophone': _prefs.rawMicrophone,
      });
      _capture!.onPcm = diagnostics.addPcm;
    }
    _sub = _capture!.results.listen((result) {
      diagnostics?.event(result.isFinal ? 'final' : 'partial',
          {'text': result.text});
      session.acceptResult(result);
    });
    try {
      await _capture!.start(rawMicrophone: _prefs.rawMicrophone);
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
        _status = _prefs.autoFindStart ? 'Finding your place…' : 'Listening';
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

  /// Long-press: "Play from this word" (when the reciter has segments) plus
  /// the per-verse tafsir entry.
  void _onWordLongPress(MushafWord word) {
    showModalBottomSheet<void>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_audioSupported)
              ListTile(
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
            ListTile(
              leading: const Icon(Icons.menu_book_outlined),
              title: Text('Tafsir — ${word.chapterId}:${word.verseId}'),
              onTap: () {
                Navigator.of(sheet).pop();
                Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) => TafsirSheet(
                        prefs: _prefs,
                        chapterId: word.chapterId,
                        verseId: word.verseId)));
              },
            ),
          ],
        ),
      ),
    );
  }

  /// Verse translations for the words on [page], keyed 'chapter:verse' —
  /// bundled quran-en or a downloaded translation via QuranResources.
  final Map<int, Future<List<String>>> _translationCache = {};

  Future<List<String>> _loadChapterTranslation(int chapterId) =>
      _translationCache.putIfAbsent(chapterId, () async {
        try {
          final id = _prefs.translationId;
          if (id == 'quran-en') {
            final decoded = jsonDecode(await rootBundle.loadString(
                'packages/quran_data/assets/quran-en/$chapterId.json'));
            final verses =
                decoded is Map ? decoded['verses'] : null;
            if (verses is! List) return const [];
            return [
              for (final v in verses)
                v is Map ? (v['translation'] as String?) ?? '' : '',
            ];
          }
          final chapters = await QuranResources.instance.translation(id);
          if (chapters == null ||
              chapterId < 1 ||
              chapterId > chapters.length) {
            return const [];
          }
          return chapters[chapterId - 1];
        } catch (_) {
          return const [];
        }
      });

  Future<Map<String, String>> _loadPageTranslations(MushafPage page) async {
    final chapters = page.words.map((w) => w.chapterId).toSet().toList();
    final lists =
        await Future.wait(chapters.map(_loadChapterTranslation));
    final out = <String, String>{};
    for (var i = 0; i < chapters.length; i++) {
      final chapterId = chapters[i];
      final verses = lists[i];
      for (final word in page.words) {
        if (word.chapterId == chapterId &&
            word.isEndMarker &&
            word.verseId >= 1 &&
            word.verseId <= verses.length &&
            verses[word.verseId - 1].isNotEmpty) {
          out['$chapterId:${word.verseId}'] = verses[word.verseId - 1];
        }
      }
    }
    return out;
  }

  /// Word-highlight callback for listening playback (from the practice
  /// sheet's queue): highlights the spoken word and turns the page as it
  /// crosses, like recitation auto-turn.
  void _onListeningWord(String? key) {
    if (!mounted) return;
    setState(() => _listeningWordKey = key);
    if (key == null) return;
    final target = wordPage(key);
    if (target != null && target != _page && _pageController.hasClients) {
      _pageController.jumpToPage(target - 1);
      setState(() => _page = target);
    }
  }

  /// Opens the practice sheet. A returned request stops any current
  /// recitation, anchors the next session at the range (or the drawn test
  /// verse) and waits for the mic tap — matching the web's preparePractice.
  Future<void> _openPractice() async {
    final bags = _bags;
    final session = _session;
    if (bags == null || session == null) return;
    // The sheet needs a verse to seed the pickers: the first recitable word
    // on the current page.
    final page = await _loadPage(_page);
    final first = page.recitableWords.firstOrNull;
    if (first == null || !mounted) return;
    final request = await showPracticeSheet(
      context,
      chapterId: first.chapterId,
      verseId: first.verseId,
      bags: bags,
      onListeningWord: _onListeningWord,
    );
    if (request == null || !mounted) return;
    if (_listening) {
      _checkpointTimer?.cancel();
      await _capture?.stop();
      _session?.stop();
      setState(() => _listening = false);
    }
    // Draw the test verse now — after the sheet closed and before start. A
    // failed preparePractice does not reach here consumed (see below).
    Json range = request.range;
    int? drawn;
    if (request.test) {
      drawn = bags.drawVerse(request.range);
      range = {
        'chapterId': request.range['chapterId'],
        'firstVerse': drawn,
        'lastVerse': drawn,
      };
    }
    try {
      session.preparePractice(range, test: request.test);
    } catch (_) {
      // Return the drawn verse so a failed start does not consume it.
      if (drawn != null) bags.restoreVerse(request.range, drawn);
      if (mounted) {
        setState(() => _status = 'Choose a word inside your practice range.');
      }
      return;
    }
    final target = wordPage(session.startWordKey ?? '1:1:1');
    if (target != null && _pageController.hasClients) {
      _pageController.jumpToPage(target - 1);
      setState(() => _page = target);
    }
    setState(() => _status = request.test
        ? 'Try this verse from memory. Tap the microphone to begin.'
        : 'Your verses are ready. Tap the microphone to begin.');
  }

  /// The range's last word was confirmed: stop capture and mark the session
  /// completed (web: stopRecitation('completed')).
  Future<void> _onPracticeComplete() async {
    if (!_listening) return;
    _checkpointTimer?.cancel();
    await _capture?.stop();
    diagnosticsRecorder.finish();
    _session?.stop(status: 'completed');
    if (mounted) setState(() => _listening = false);
  }

  /// "Practice here" from the review screen: a fresh session anchored at the
  /// exact review word, locator off; confirming the word resolves its flag
  /// through the shared review accounting (no special handling needed).
  Future<void> _practiceAtWord(String key) async {
    if (_listening) {
      _checkpointTimer?.cancel();
      await _capture?.stop();
      _session?.stop();
      setState(() => _listening = false);
    }
    _session?.clearPractice();
    _session?.selectStart(key);
    _pendingReviewWordKey = key;
    final target = wordPage(key);
    if (target != null && _pageController.hasClients) {
      _pageController.jumpToPage(target - 1);
      setState(() => _page = target);
    }
    setState(() => _status =
        'Practice the flagged word — tap the microphone to begin.');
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
                  if (_prefs.showTranslation) {
                    return FutureBuilder<Map<String, String>>(
                      future: _loadPageTranslations(mushaf),
                      builder: (context, translationSnapshot) =>
                          MushafTextPage(
                        page: mushaf,
                        tajweed: _tajweed,
                        tajweedOn: _prefs.tajweedColors,
                        wordState: _wordState,
                        listeningKey: _listeningWordKey,
                        onWordTap: _onWordTap,
                        onWordLongPress: _onWordLongPress,
                        isWordHidden: _isWordHidden,
                        hideMarkers: _prefs.hideMarkers,
                        translations: translationSnapshot.data,
                      ),
                    );
                  }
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
            ?_practiceStrip,
            _BottomBar(
              page: _page,
              listening: _listening,
              status: _statusText,
              findStart: _prefs.autoFindStart,
              onMic: _toggleMic,
              onFindStartChanged: (v) => setState(() {
                _prefs.autoFindStart = v;
                _prefs.save();
              }),
              onOpenPractice: _openPractice,
              onOpenSessions: () async {
                final store = _store;
                if (store == null) return;
                final result = await Navigator.of(context)
                    .push<Object>(MaterialPageRoute(
                        builder: (_) => SessionsScreen(store: store)));
                if (!mounted || result == null) return;
                if (result is ReviewPracticeRequest) {
                  await _practiceAtWord(result.wordKey);
                } else if (result is Map<String, dynamic>) {
                  await _resumeSession(result);
                }
              },
              onOpenGoals: () {
                final goals = _goals;
                final store = _store;
                if (goals == null || store == null) return;
                Navigator.of(context).push(MaterialPageRoute(
                    builder: (_) =>
                        GoalsScreen(goals: goals, sessions: store)));
              },
              onOpenPack: () => Navigator.of(context).push(MaterialPageRoute(
                  builder: (_) => SettingsScreen(prefs: _prefs))),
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

  /// Practice strip while a fixed range or spot test is active (web:
  /// reader-practice-strip): Try again re-arms the same range, Change reopens
  /// the sheet, × clears the scope.
  Widget? get _practiceStrip {
    final session = _session;
    final range = session?.practiceRange;
    if (session == null || range == null) return null;
    final label = session.practiceComplete
        ? 'You finished this part!'
        : session.practiceTest
            ? 'Memory test'
            : 'From memory';
    final verses = '${range['chapterId']}:${range['firstVerse']}'
        '${range['firstVerse'] == range['lastVerse'] ? '' : '–${range['lastVerse']}'}';
    return Container(
      margin: const EdgeInsets.fromLTRB(12, 0, 12, 4),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text('$label · $verses',
                style: Theme.of(context).textTheme.bodyMedium),
          ),
          TextButton(
            onPressed: () => session.preparePractice(range,
                test: session.practiceTest),
            child: const Text('Try again'),
          ),
          TextButton(
              onPressed: _openPractice, child: const Text('Change')),
          IconButton(
            tooltip: 'End practice range',
            icon: const Icon(Icons.close, size: 18),
            onPressed: () async {
              if (_listening) {
                _checkpointTimer?.cancel();
                await _capture?.stop();
                _session?.stop();
                setState(() => _listening = false);
              }
              _session?.clearPractice();
            },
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
    required this.onMic,
    required this.onFindStartChanged,
    required this.onOpenPractice,
    required this.onOpenSessions,
    required this.onOpenGoals,
    required this.onOpenPack,
  });

  final int page;
  final bool listening;
  final String status;
  final bool findStart;
  final VoidCallback onMic;
  final ValueChanged<bool> onFindStartChanged;
  final VoidCallback onOpenPractice;
  final VoidCallback onOpenSessions;
  final VoidCallback onOpenGoals;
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
              tooltip: 'Practice & listening',
              icon: const Icon(Icons.headphones_outlined),
              onPressed: onOpenPractice,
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
                if (value == 'goals') onOpenGoals();
              },
              itemBuilder: (_) => const [
                PopupMenuItem(
                    value: 'sessions', child: Text('Sessions & progress')),
                PopupMenuItem(value: 'goals', child: Text('Goals')),
                PopupMenuItem(value: 'pack', child: Text('Settings')),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
