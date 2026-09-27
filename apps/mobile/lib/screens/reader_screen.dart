// The Madani Mushaf reader + live recitation-following screen.
// Page model + QCF glyphs come from the bundled quran_data assets; recitation
// state is owned by SessionController (packages/recitation-core Dart port).
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../capture.dart';
import '../mushaf/mushaf_script.dart';
import '../mushaf/page_model.dart';
import '../mushaf/page_view.dart';
import '../phrase_segmenter.dart';
import '../recognizer.dart';
import '../recitation/session_controller.dart';
import '../silero_vad.dart';
import '../voice_pack.dart';
import 'pack_screen.dart';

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
    if (mounted) setState(() {});
    try {
      // Parse the 1.5 MB reference JSON off the UI isolate.
      final json = await rootBundle.loadString(
          'packages/quran_data/assets/quran-reference-v1.json');
      final words = await SessionController.loadReference(json);
      _session = SessionController(referenceText: words)
        ..addListener(_onSessionChanged);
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
    session.start(startKey: startKey, findStart: _findStart);
    _capture =
        Capture(decode: (pcm) => recognizer.transcribe(pcm), detector: _detector);
    _sub = _capture!.results.listen(session.acceptResult);
    try {
      await _capture!.start();
      setState(() {
        _listening = true;
        _status = _findStart ? 'Finding your place…' : 'Listening';
      });
    } catch (e) {
      session.stop();
      setState(() => _status = '$e');
    }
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
    _sub?.cancel();
    _capture?.dispose();
    _recognizer?.free();
    _pageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: PageView.builder(
          controller: _pageController,
          // RTL mushaf: swipe right → next page.
          reverse: true,
          itemCount: _script.pages,
          onPageChanged: (index) {
            setState(() => _page = index + 1);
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
                return Padding(
                  padding: const EdgeInsets.symmetric(
                      horizontal: 10, vertical: 6),
                  child: MushafPageView(
                    page: mushaf,
                    script: _script,
                    fontFamily: family.isEmpty ? null : family,
                    wordState: _wordState,
                    onWordTap: _listening
                        ? null
                        : (word) =>
                            _session?.selectStart(word.wordKey),
                  ),
                );
              },
            );
          },
        ),
      ),
      bottomNavigationBar: _BottomBar(
        page: _page,
        listening: _listening,
        status: _statusText,
        findStart: _findStart,
        onMic: _toggleMic,
        onFindStartChanged: (v) => setState(() => _findStart = v),
        onOpenPack: () => Navigator.of(context).push(MaterialPageRoute(
            builder: (_) =>
                RecitationScreen(script: _script, onScriptChanged: _setScript))),
      ),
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
    required this.onOpenPack,
  });

  final int page;
  final bool listening;
  final String status;
  final bool findStart;
  final VoidCallback onMic;
  final ValueChanged<bool> onFindStartChanged;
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
              tooltip: listening ? 'Stop recitation' : 'Start recitation',
              iconSize: 34,
              color: listening ? Colors.red : null,
              icon: Icon(listening ? Icons.stop_circle : Icons.mic),
              onPressed: onMic,
            ),
            PopupMenuButton<String>(
              onSelected: (value) {
                if (value == 'pack') onOpenPack();
              },
              itemBuilder: (_) => const [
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
