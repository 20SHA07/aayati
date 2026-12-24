// The Madani Mushaf reader + live recitation-following screen.
// Page model + QCF glyphs come from the bundled quran_data assets; recitation
// state is owned by SessionController (packages/recitation-core Dart port).
import 'dart:async';
import 'dart:convert';
import 'dart:ui' show ImageFilter;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:recitation_core/recitation_core.dart';

import '../audio/word_audio.dart';
import '../audio/voice_meter.dart';
import '../capture.dart';
import '../ui/glass_rim.dart';
import '../widgets/voice_wave.dart';
import '../practice/practice_sheet.dart';
import '../practice/spot_bag.dart';
import '../mushaf/mushaf_script.dart';
import '../mushaf/page_model.dart';
import '../mushaf/page_view.dart';
import '../mushaf/text_page_view.dart';
import '../phrase_segmenter.dart';
import '../prefs.dart';
import '../recognition_worker.dart';
import '../recitation/session_controller.dart';
import '../recitation/session_recording.dart';
import '../resources/quran_resources.dart';
import '../review/review_screen.dart';
import '../sessions/session_store.dart';
import '../tajweed/tajweed.dart';
import '../tajweed/recitation_mode_sheet.dart';
import '../tajweed/tajweed_drill_sheet.dart';
import '../tajweed/tajweed_quiz_sheet.dart';
import '../tajweed/tajweed_store.dart';
import '../voice_pack.dart';
import '../mushaf/chapter_names.dart';
import '../quran_meta.dart';
import '../theme.dart';
import 'quran_nav_sheet.dart';
import 'settings_screen.dart';
import 'verse_sheet.dart';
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
  RecognitionWorker? _recognizer;
  String? _packVersion;
  Map<String, String> _paths = const {};
  Capture? _capture;
  final _voice = VoiceMeter();
  StreamSubscription<SegmentResult>? _sub;
  MushafScript _script = fallbackScript;

  TajweedData? _tajweed;
  WordAudioPlayer? _audio;
  SessionStore? _store;
  SessionRecordingBuffer? _recording;
  SpotBagStore? _bags;
  TajweedStore? _tajweedStore;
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

  /// Nothing is read before the chosen print is known: a page cached from the
  /// fallback script would stay on screen in the wrong print.
  late final Future<MushafScript> _scriptLoaded =
      loadSelectedScript().then((script) => _script = script);

  Future<MushafPage> _loadPage(int page) => _pageCache.putIfAbsent(
      page, () async => loadMushafPage(await _scriptLoaded, page));

  Future<String> _loadFont(int page) => _fontCache.putIfAbsent(
      page, () async => MushafFonts.load(await _scriptLoaded, page));

  /// Pages already loaded, so a swipe shows them at once with no spinner.
  final Map<int, List<Object>> _ready = {};

  Future<List<Object>> _pageAssets(int page) async {
    final assets = await Future.wait<Object>([
      _loadPage(page),
      _loadFont(page).catchError((_) => ''),
    ]);
    _ready[page] = assets;
    return assets;
  }

  /// Loads the pages either side of the one being read.
  void _preload(int page) {
    for (final next in [page - 1, page + 1]) {
      if (next >= 1 && next <= _script.pages && !_ready.containsKey(next)) {
        unawaited(_pageAssets(next).then((_) {}, onError: (_) {}));
      }
    }
  }

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    await _scriptLoaded;
    if (mounted) setState(() {});
    try {
      // Parse the 1.5 MB reference JSON off the UI isolate.
      final json = await rootBundle.loadString(
          'packages/quran_data/assets/quran-reference-v1.json');
      final words = await SessionController.loadReference(json);
      _session = SessionController(referenceText: words)
        ..followPastMistakes = _prefs.followPastMistakes
        ..addListener(_onSessionChanged)
        ..onPracticeComplete = _onPracticeComplete;
      _session!.sessionStore = widget.sessions ?? await SessionStore.open();
      _store = _session!.sessionStore;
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
    // Prepare the voice pack without asking: a saved pack loads from this
    // device (also when the server is unreachable), a missing one downloads.
    try {
      var shown = -1;
      final manifest = await _pack.ensureReady(onProgress: (received, total) {
        final percent = total == 0 ? 0 : (received * 100 / total).floor();
        if (percent == shown || !mounted) return;
        shown = percent;
        setState(() => _status = 'Downloading voice pack… $percent%');
      });
      if (!mounted) return;
      _packVersion = manifest.packVersion;
      await _loadRecognizer();
    } catch (_) {
      if (!mounted) return;
      setState(() => _status = _recognizer == null
          ? 'Voice pack unavailable — open the menu'
          : 'Ready');
    }
    if (_recognizer != null) setState(() => _status = 'Ready');
  }

  Future<void> _loadRecognizer() async {
    _paths = await _pack.paths();
    setState(() => _status = 'Loading recognizer…');
    final worker = await RecognitionWorker.spawn(_paths);
    if (!mounted) {
      await worker.dispose();
      return;
    }
    _recognizer = worker;
  }

  void _onSessionChanged() {
    final session = _session;
    if (session == null || !mounted) return;
    // Mistake feedback, once per unresolved word (web dedupe rule): alert
    // sound + haptic fire only when the hold lands on a NEW word.
    // Keep-following sessions still alert on a newly flagged word (web: the
    // warning notify fires on the issue whether or not the position holds).
    final holdKey = session.status == SessionStatus.holdingAtIssue
        ? (session.waitingKey ?? session.issueKey)
        : session.issueKey;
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
      await _finishRecording();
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
    // Mic-start mode chooser (web: preferences.askRecitationMode); picking a
    // mode or declining it decides whether this tap becomes a capture.
    if (_prefs.askRecitationMode) {
      final mode = await showRecitationModeSheet(context, _prefs);
      if (mode == null || !mounted) return;
    }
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
    _capture = Capture(recognizer);
    // Live preferences are read at each capture start, like the web options.
    session.detectTashkeel = _prefs.detectTashkeel;
    // Diagnostics recorder: opt-in, in-memory only. Mirrors the web recorder —
    // PCM chunks + structured events, exported only via explicit user share.
    final diagnostics = _prefs.voiceDiagnostics ? diagnosticsRecorder : null;
    if (diagnostics != null) {
      diagnostics.begin({
        'script': _script.id,
        'rawMicrophone': _prefs.rawMicrophone,
        'packVersion': _packVersion,
        'platform': defaultTargetPlatform.name,
      });
    }
    // Saved recording: opt-in, kept across the capture restarts that word
    // audio causes, and written when the session's segment ends.
    final recording = _recording ??
        (_prefs.saveAudio ? (SessionRecordingBuffer()..begin()) : null);
    _recording = recording;
    session.onFlag = recording?.noteFlag;
    _voice.reset();
    _capture!.onPcm = (pcm) {
      diagnostics?.addPcm(pcm);
      recording?.addPcm(pcm);
      _voice.push(pcm);
    };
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

  /// Writes the buffered take for the segment that just ended (web: the
  /// stopRecitation saveRecording call). Sample tests never save audio, and
  /// storage failures surface as a status line instead of an error.
  Future<void> _finishRecording() async {
    final take = _recording?.take();
    _recording = null;
    _session?.onFlag = null;
    final session = _session?.journal.getSnapshot();
    final segments = session?['segments'] as List? ?? const [];
    if (take == null ||
        session == null ||
        session['kind'] != 'recitation' ||
        segments.isEmpty) {
      return;
    }
    final segment = segments.last as Map;
    final saved = await (await SessionRecordingStore.open()).save(
      sessionId: session['id'] as String,
      segmentId: segment['id'] as String,
      startedAt: segment['startedAt'] as String? ?? '',
      take: take,
    );
    if (!saved && mounted) {
      setState(() =>
          _status = 'The session recording could not be saved on this device.');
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
    if (!_listening && _isWordHidden(word.wordKey)) {
      setState(() => _peeked.add(word.wordKey));
      return;
    }
    if (!_listening) {
      _openVerse(word);
      return;
    }
    final held = _session?.waitingKey ?? _session?.issueKey;
    if (word.wordKey == held) {
      _playAudio(
          chapterId: word.chapterId, verseId: word.verseId, position: word.position);
    }
  }

  void _onWordLongPress(MushafWord word) => _openVerse(word);

  /// The verse's actions and meaning (web: VerseSheet).
  void _openVerse(MushafWord word) {
    final chapterId = word.chapterId;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (_) => FractionallySizedBox(
        heightFactor: .92,
        child: VerseSheet(
          prefs: _prefs,
          chapterId: chapterId,
          verseId: word.verseId,
          position: word.charType == 'word' ? word.position : null,
          onPlay: _audioSupported
              ? (verseId, position) => _playAudio(
                  chapterId: chapterId,
                  verseId: verseId,
                  position: position,
                  from: true)
              : null,
          onRecite: (verseId) {
            _session?.selectStart('$chapterId:$verseId:1');
            setState(() {});
          },
          onSelectVerse: (chapter, verse) {
            final target = wordPage('$chapter:$verse:1');
            if (target == null || !_pageController.hasClients) return;
            _pageController.jumpToPage(target - 1);
            setState(() => _page = target);
          },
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
    if (request.tajweedQuiz) {
      // The knowledge quiz is independent of recitation — it neither stops a
      // live session nor touches session/goal state.
      _tajweedStore ??= await TajweedStore.open();
      if (!mounted) return;
      await showTajweedQuizSheet(
        context,
        chapterId: (request.range['chapterId'] as num).toInt(),
        store: _tajweedStore!,
      );
      return;
    }
    if (request.tajweedDrill) {
      // The guided drill carries its own audio + mic; stop capture first so
      // the microphone isn't held while the sheet is open.
      if (_listening) {
        _checkpointTimer?.cancel();
        await _capture?.stop();
        _session?.stop();
        await _finishRecording();
        setState(() => _listening = false);
      }
      _tajweedStore ??= await TajweedStore.open();
      if (!mounted) return;
      await showTajweedDrillSheet(
        context,
        chapterId: (request.range['chapterId'] as num).toInt(),
        store: _tajweedStore!,
        reciterSlug: _prefs.listeningReciter,
      );
      return;
    }
    if (_listening) {
      _checkpointTimer?.cancel();
      await _capture?.stop();
      _session?.stop();
      await _finishRecording();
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
    await _finishRecording();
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
      await _finishRecording();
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

  String _tajweedRuleName(String rule) {
    for (final entry in tajweedLegend) {
      if (entry.rule == rule) return entry.name;
    }
    return rule;
  }

  /// "Practise rule" on the held-word card: stops capture (mirroring the
  /// practice-sheet stop) and opens the drill seeded with just this word.
  Future<void> _practiseTajweed(String key) async {
    if (_listening) {
      _checkpointTimer?.cancel();
      await _capture?.stop();
      _session?.stop();
      await _finishRecording();
      if (mounted) setState(() => _listening = false);
    }
    _tajweedStore ??= await TajweedStore.open();
    if (!mounted) return;
    await showTajweedDrillSheet(
      context,
      chapterId: int.tryParse(key.split(':').first) ?? _page,
      store: _tajweedStore!,
      reciterSlug: _prefs.listeningReciter,
      seedWordKeys: [key],
    );
  }

  /// Hidden-verses mode: a word not yet confirmed/tentative/held/hinted shows
  /// as a placeholder bar.
  bool _isWordHidden(String key) {
    final session = _session;
    if (session != null && session.memorizationActive) {
      return !session.revealed.contains(key);
    }
    // Before reciting, the eye hides the page straight away.
    return !_listening && _prefs.hiddenVerses && !_peeked.contains(key);
  }

  /// Words shown by hand while the page is hidden and nothing is recording.
  final Set<String> _peeked = {};

  /// The "<" and "<<" buttons: show the next hidden word, or the rest of
  /// its verse. While reciting they count as hints, not as recited.
  Future<void> _reveal({required bool wholeVerse}) async {
    final page = await _loadPage(_page);
    final words = [
      for (final line in page.wordsByLine.keys.toList()..sort())
        ...page.wordsByLine[line]!.where((w) => w.isWord),
    ];
    final next = words.where((w) => _isWordHidden(w.wordKey)).toList();
    if (next.isEmpty || !mounted) return;
    final show = wholeVerse
        ? next.where((w) =>
            w.chapterId == next.first.chapterId &&
            w.verseId == next.first.verseId)
        : [next.first];
    final session = _session;
    setState(() {
      for (final word in show.toList()) {
        if (session != null && session.memorizationActive) {
          session.recordHint(word.wordKey);
        } else {
          _peeked.add(word.wordKey);
        }
      }
    });
  }

  RecitationWordState _wordState(String key) {
    final session = _session;
    if (session == null || !_listening) return RecitationWordState.none;
    if (key == session.issueKey) return RecitationWordState.issue;
    if (key == session.waitingKey) return RecitationWordState.waiting;
    if (session.tashkeelKeys.contains(key)) {
      return RecitationWordState.tashkeel;
    }
    if (session.confirmed.contains(key)) return RecitationWordState.confirmed;
    if (session.tentative.contains(key)) return RecitationWordState.tentative;
    return RecitationWordState.none;
  }

  Future<void> _openSessions() async {
    final store = _store;
    if (store == null) return;
    final result = await Navigator.of(context).push<Object>(
        MaterialPageRoute(builder: (_) => SessionsScreen(store: store)));
    if (!mounted || result == null) return;
    if (result is ReviewPracticeRequest) {
      await _practiceAtWord(result.wordKey);
    } else if (result is Map<String, dynamic>) {
      await _resumeSession(result);
    }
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
    // Save whatever recording was in flight before the screen tears down.
    unawaited(_finishRecording());
    _audio?.dispose();
    _sub?.cancel();
    _capture?.dispose();
    _voice.dispose();
    unawaited(_recognizer?.dispose() ?? Future.value());
    _pageController.dispose();
    super.dispose();
  }

  /// The surah / juz sheet behind the menu, title and search buttons.
  Future<void> _openNav({bool search = false}) async {
    final store = await SessionStore.open();
    final recent = <String>{
      for (final session in [...store.sessions]..sort((a, b) =>
          '${b['updatedAt']}'.compareTo('${a['updatedAt']}')))
        if (session['resumeWordKey'] is String)
          (session['resumeWordKey'] as String).split(':').take(2).join(':'),
    }.take(3).toList();
    if (!mounted) return;
    final choice =
        await showQuranNavSheet(context,
            recent: recent,
            bookmarks: _prefs.bookmarks.toList()
              ..sort((a, b) {
                List<int> at(String ref) =>
                    ref.split(':').map(int.parse).toList();
                final x = at(a), y = at(b);
                return x[0] != y[0] ? x[0] - y[0] : x[1] - y[1];
              }),
            search: search);
    if (choice == null || !mounted) return;
    if (choice.home) {
      Navigator.of(context).maybePop();
      return;
    }
    final target = wordPage('${choice.ref}:1');
    if (target == null || !_pageController.hasClients) return;
    _pageController.jumpToPage(target - 1);
    setState(() => _page = target);
  }

  @override
  Widget build(BuildContext context) {
    if (_prefs.tajweedColors) {
      _ensureTajweed();
    }
    final scheme = Theme.of(context).colorScheme;
    return Scaffold(
      // While reciting the page gets the top bar's room too.
      appBar: _listening ? null : AppBar(
        backgroundColor: scheme.surface.withValues(alpha: 0.88),
        surfaceTintColor: Colors.transparent,
        flexibleSpace: ClipRect(
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 10, sigmaY: 10),
            child: const SizedBox.expand(),
          ),
        ),
        centerTitle: true,
        titleSpacing: 0,
        leading: IconButton(
          tooltip: 'Surahs and juz',
          icon: const Icon(Icons.menu),
          onPressed: _openNav,
        ),
        title: GestureDetector(
          onTap: _openNav,
          child: GlassRim(radius: 8, child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(10, 3, 0, 3),
          decoration: BoxDecoration(
            color: scheme.surfaceContainerHighest.withValues(alpha: 0.6),
            borderRadius: BorderRadius.circular(8),
            border: Border.all(color: scheme.outlineVariant),
          ),
          child: FutureBuilder<MushafPage>(
          future: _loadPage(_page),
          builder: (context, snapshot) {
            final first = snapshot.data?.firstVerse ?? '1:1';
            final chapterId =
                int.tryParse(first.split(':').first) ?? 1;
            final meta = verseMeta(first);
            final marked = _prefs.bookmarks.contains(first);
            final title = Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FutureBuilder<String>(
                  future: chapterName(chapterId),
                  builder: (context, name) => Text(
                    name.data ?? 'Quran',
                    style: hifzDisplay(context, 17),
                  ),
                ),
                Text(
                  'Page $_page | Juz ${meta.juz} | Hizb ${meta.hizb}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontSize: 11,
                      color: scheme.onSurfaceVariant),
                ),
              ],
            );
            return Row(children: [
              Expanded(child: title),
              IconButton(
                tooltip: marked ? 'Remove bookmark' : 'Bookmark verse',
                visualDensity: VisualDensity.compact,
                iconSize: 20,
                icon: Icon(marked ? Icons.bookmark : Icons.bookmark_border),
                onPressed: () {
                  setState(() {
                    if (!_prefs.bookmarks.remove(first)) {
                      _prefs.bookmarks.add(first);
                    }
                  });
                  _prefs.save();
                },
              ),
            ]);
          },
          ),
          )),
        ),
        actions: [
          IconButton(
            tooltip: 'Search',
            iconSize: 22,
            icon: const Icon(Icons.search),
            onPressed: () => _openNav(search: true),
          ),
          IconButton(
            tooltip: 'Settings',
            iconSize: 22,
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                builder: (_) => SettingsScreen(prefs: _prefs))),
          ),
        ],
        bottom: const PreferredSize(
          preferredSize: Size.fromHeight(1),
          child: Divider(height: 1),
        ),
      ),
      body: SafeArea(
        top: _listening,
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
            _preload(page);
            return FutureBuilder<List<Object>>(
              initialData: _ready[page],
              future: _pageAssets(page),
              builder: (context, snapshot) {
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final mushaf = snapshot.data![0] as MushafPage;
                final family = snapshot.data![1] as String;
                final textMode = _prefs.readingMode == ReadingMode.text;
                // Page-glyph fonts draw one shape per word, so tajweed
                // colours in book mode need the text renderer.
                if (textMode || (_prefs.tajweedColors &&
                        _script.isGlyph &&
                        !_script.hasColorFont)) {
                  if (textMode && _prefs.showTranslation) {
                    return FutureBuilder<Map<String, String>>(
                      future: _loadPageTranslations(mushaf),
                      builder: (context, translationSnapshot) =>
                          MushafTextPage(
                        page: mushaf,
                        tajweed: _tajweed,
                        tajweedOn: _prefs.tajweedColors,
                        wordState: _wordState,
                        listeningKey: _listeningWordKey,
                        followKey:
                            _listeningWordKey ?? (_listening ? _session?.followKey : null),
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
                    followKey:
                        _listeningWordKey ?? (_listening ? _session?.followKey : null),
                    onWordTap: _onWordTap,
                    onWordLongPress: _onWordLongPress,
                    isWordHidden: _isWordHidden,
                    hideMarkers: _prefs.hideMarkers,
                  );
                }
                return Padding(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 6, vertical: 4),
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
            if (_listening)
              VoiceWave(
                  meter: _voice,
                  color: Theme.of(context).colorScheme.secondary),
            _BottomBar(
              listening: _listening,
              status: _statusText,
              hidden: _prefs.hiddenVerses,
              textMode: _prefs.readingMode == ReadingMode.text,
              onMic: _toggleMic,
              onToggleLayout: () => setState(() {
                _prefs.readingMode = _prefs.readingMode == ReadingMode.text
                    ? ReadingMode.book
                    : ReadingMode.text;
                _prefs.save();
              }),
              // A recitation keeps the setting it started with.
              onToggleHidden: _listening
                  ? null
                  : () => setState(() {
                        _peeked.clear();
                        _prefs.hiddenVerses = !_prefs.hiddenVerses;
                        _prefs.save();
                      }),
              onOpenMistakes: _openSessions,
              onListen: _openPractice,
              onReveal: _reveal,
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
    // Recitation + Tajweed mode (web: word-hold-tajweed): name the rules on
    // the waiting word and offer a one-word drill seeded with it.
    final tajweedRules = _prefs.recitationMode == 'tajweed'
        ? tajweedRulesIn(_tajweed?.markupFor(key) ?? '')
        : const <String>[];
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
                    if (tajweedRules.isNotEmpty)
                      Text(
                        'Tajweed: ${tajweedRules.map(_tajweedRuleName).join(' · ')}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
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
              if (tajweedRules.isNotEmpty)
                TextButton.icon(
                  icon: const Icon(Icons.graphic_eq, size: 18),
                  label: const Text('Practise rule'),
                  onPressed: () => _practiseTajweed(key),
                ),
              // Stop-and-wait: reveal the held word and carry on without credit.
              FilledButton.icon(
                icon: const Icon(Icons.skip_next, size: 18),
                label: const Text('Skip word'),
                onPressed: () {
                  session.skipHeldWord();
                  final target = wordPage(key);
                  if (target != null && _pageController.hasClients) {
                    _pageController.jumpToPage(target - 1);
                    setState(() => _page = target);
                  }
                },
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
        color: Theme.of(context).colorScheme.secondaryContainer,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
            color: Theme.of(context)
                .colorScheme
                .secondary
                .withValues(alpha: 0.5)),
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
                await _finishRecording();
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


/// Flat bar under the page: Mistakes, layout and hide on one side, a large
/// microphone on the other.
class _BottomBar extends StatelessWidget {
  const _BottomBar({
    required this.listening,
    required this.status,
    required this.hidden,
    required this.textMode,
    required this.onMic,
    required this.onToggleLayout,
    required this.onToggleHidden,
    required this.onOpenMistakes,
    required this.onListen,
    required this.onReveal,
  });

  final bool listening;
  final String status;
  final bool hidden;
  final bool textMode;
  final VoidCallback onMic;
  final VoidCallback onToggleLayout;
  final VoidCallback? onToggleHidden;
  final VoidCallback onOpenMistakes;
  final VoidCallback onListen;
  final Future<void> Function({required bool wholeVerse}) onReveal;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    // Web `.reader-toolbar`: an icon over its name for each action.
    Widget item(String label, IconData data, VoidCallback? onPressed,
        {required String tooltip}) {
      final color =
          onPressed == null ? theme.disabledColor : scheme.onSurface;
      return Expanded(
        child: Tooltip(
          message: tooltip,
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: onPressed,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 52),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(data, size: 22, color: color),
                  const SizedBox(height: 4),
                  Text(label,
                      maxLines: 1,
                      softWrap: false,
                      overflow: TextOverflow.fade,
                      style: TextStyle(fontSize: 11, color: color)),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final problem = status.contains('failed') ||
        status.contains('could not') ||
        status.contains('Download the voice pack');
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if ((listening || problem) && status.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text(
                  status,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall?.copyWith(
                    fontSize: 13,
                    color: problem ? scheme.error : scheme.onSurfaceVariant,
                  ),
                ),
              ),
            Row(
              children: [
                item('Layout', Icons.menu_book_outlined, onToggleLayout,
                    tooltip:
                        textMode ? 'Show the book page' : 'Show as text'),
                item(
                    hidden ? 'Show' : 'Hide',
                    hidden
                        ? Icons.visibility_off_outlined
                        : Icons.visibility_outlined,
                    onToggleHidden,
                    tooltip: hidden ? 'Show verses' : 'Hide verses'),
                item('Mistakes', Icons.border_color_outlined, onOpenMistakes,
                    tooltip: 'Open mistakes'),
                if (hidden) ...[
                  item('Word', Icons.chevron_left,
                      () => onReveal(wholeVerse: false),
                      tooltip: 'Show next word'),
                  item('Verse', Icons.keyboard_double_arrow_left,
                      () => onReveal(wholeVerse: true),
                      tooltip: 'Show next verse'),
                ] else
                  item('Practise', Icons.headphones_outlined, onListen,
                      tooltip: 'Practice & listening'),
                const SizedBox(width: 6),
                Container(
                  width: 66,
                  height: 66,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: scheme.primary,
                  ),
                  child: IconButton(
                    tooltip:
                        listening ? 'Stop recitation' : 'Start recitation',
                    iconSize: 30,
                    color: scheme.onPrimary,
                    icon: Icon(listening ? Icons.stop : Icons.mic),
                    onPressed: onMic,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
