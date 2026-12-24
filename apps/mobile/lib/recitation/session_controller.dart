// Recitation session orchestration on top of recitation_core — a ChangeNotifier
// mirroring the web reader's receiveTranscript/applyTranscript flow
// (apps/web/app/reader.tsx): the locator runs until a unique passage is found,
// its finals are replayed into a fresh aligner, and from then on partials are
// tentative while finals confirm. The reference window extends 1,024 words at
// a time exactly like the web's extendTrackingReference.
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:recitation_core/recitation_core.dart';

import '../phrase_segmenter.dart';
import '../sessions/session_store.dart';

enum SessionStatus {
  idle,
  findingStart, // locator active
  listening,
  holdingAtIssue,
}

/// 1-based canonical word ordinal ("key" parsing mirrors the web's
/// parseWordKey/wordOrdinal/getWordPage in recitation-sessions.ts).
int? wordOrdinal(String key) {
  try {
    return referenceOrdinal(key) + 1;
  } on ArgumentError {
    return null;
  }
}

/// Page containing a canonical word key, via PAGE_END_ORDINALS binary search —
/// identical rule to the web's getWordPage.
int? wordPage(String key) {
  final ordinal = wordOrdinal(key);
  if (ordinal == null) return null;
  var low = 0;
  var high = pageEndOrdinals.length - 1;
  while (low < high) {
    final middle = (low + high) >> 1;
    if (pageEndOrdinals[middle] < ordinal) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low + 1;
}

String _sessionId() {
  final random = Random.secure();
  final bytes = List<int>.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-'
      '${hex.substring(12, 16)}-${hex.substring(16, 20)}-'
      '${hex.substring(20)}';
}

class SessionController extends ChangeNotifier {
  SessionController({required this.referenceText});

  /// The validated 77,429-word canonical reference (loadRecitationReference).
  final List<String> referenceText;

  /// Normalized forms of every canonical word — the near-match confusion
  /// discount applies only to tokens that are not themselves real words.
  /// Built once; the same set is shared by every aligner instance.
  Set<String>? _knownWords;
  Set<String> get knownWords => _knownWords ??= {
        for (final word in referenceText) ...orthographicForms(word),
      };

  /// Durable session evidence — same journal the web reader drives.
  final ReaderSessionJournal journal = ReaderSessionJournal();

  /// Optional persistence; set by the reader screen once storage is open.
  SessionStore? sessionStore;

  /// Memorization mode for new sessions (hidden-verses practice).
  bool memorization = true;

  /// Web `followPastMistakes`: report a missed/changed word for review but keep
  /// crediting the recitation after it instead of holding at the word.
  bool followPastMistakes = true;

  /// Web `detectTashkeel`: compare engine diacritics with the canonical word
  /// on each final and flag mismatches for review. Speech the engine leaves
  /// unmarked carries no evidence and is never flagged.
  bool detectTashkeel = true;

  /// Web `voice.recording.noteFlag`: invoked with each word key at the moment
  /// it is flagged so a session recording can mark that audio position.
  void Function(String wordKey)? onFlag;

  /// Fixed practice range `{chapterId, firstVerse, lastVerse}` (web:
  /// practiceRange). When set the locator is off, the reference window ends
  /// at practiceEndWordKey(range), and confirming that word completes the
  /// session.
  Json? _practiceRange;
  String? _practiceEndKey;
  bool _practiceComplete = false;
  bool _practiceTest = false;
  Json? get practiceRange => _practiceRange;
  String? get practiceEndKey => _practiceEndKey;
  bool get practiceComplete => _practiceComplete;
  bool get practiceTest => _practiceTest;

  /// Called when the range's last word is confirmed — the screen stops
  /// capture (web: stopRecitation('completed')).
  VoidCallback? onPracticeComplete;

  void clearPractice() {
    _practiceRange = null;
    _practiceEndKey = null;
    _practiceComplete = false;
    _practiceTest = false;
    notifyListeners();
  }

  /// Session kind — 'recitation' counts toward progress; 'sample' never does.
  String _kind = 'recitation';
  String get kind => _kind;

  final _clock = Stopwatch()..start();
  SessionClock _sessionClock() => SessionClock(
      DateTime.now().toUtc().toIso8601String(),
      _clock.elapsedMilliseconds.toDouble());

  void _persistSession() {
    final snapshot = journal.getSnapshot();
    if (snapshot != null) sessionStore?.saveSession(snapshot);
  }

  /// Attach a stored session for resume; returns the exact word to resume at.
  String? attachSession(Json session) {
    journal.restore(session);
    return getRecitationResumeWordKey(session);
  }

  /// The web claims a paused draft before the microphone starts so a storage
  /// conflict cannot orphan confirmed evidence.
  Json? prepareSession(String wordKey, {String kind = 'recitation'}) {
    _kind = kind;
    final draft = journal.prepare(
        {'id': _sessionId(), 'kind': kind, 'wordKey': wordKey, 'memorization': memorization},
        _sessionClock());
    _persistSession();
    return draft;
  }

  /// Call once capture actually started — appends the active segment.
  void captureStarted({bool resume = false, List<String> hintedWordKeys = const []}) {
    final snapshot = journal.getSnapshot();
    if (snapshot == null) return;
    journal.begin({
      'sessionId': snapshot['id'],
      'segmentId': _sessionId(),
      'kind': _kind,
      'wordKey': _startWordKey ?? snapshot['resumeWordKey'],
      'memorization': memorization,
      'hintedWordKeys': hintedWordKeys,
      'resume': resume,
    }, _sessionClock());
    _persistSession();
  }

  /// Checkpoint helper for the screen's 5 s cadence and pause/stop calls.
  Json? checkpoint(String status) {
    final snapshot = journal.checkpoint(status, _sessionClock());
    _persistSession();
    return snapshot;
  }

  /// "Show word"/hint — revealed words never earn unaided-memory credit.
  void recordHint(String wordKey) {
    journal.recordHints([wordKey]);
    _persistSession();
  }

  /// Stop-and-wait: the reciter revealed the held word and moves on. The word
  /// is recorded as a hint (no unaided-memory credit), keeps its review flag,
  /// and following resumes from the next word. Does nothing when no word is held.
  void skipHeldWord() {
    final aligner = _aligner;
    final key = _waitingKey ?? _issueKey;
    if (aligner == null || key == null) return;
    recordHint(key);
    final snapshot = aligner.skipHeldWord();
    _snapshot = snapshot;
    _waitingKey = null;
    _issueKey = null;
    _held = {};
    _confirmed = {...snapshot.confirmedWordKeys, ...snapshot.stableWordKeys};
    _tentative = snapshot.tentativeWordKeys.toSet()..removeAll(_confirmed);
    if (_status == SessionStatus.holdingAtIssue) {
      _status = SessionStatus.listening;
    }
    notifyListeners();
  }

  /// Parses `quran-reference-v1.json` text off the UI isolate.
  static Future<List<String>> loadReference(String json) =>
      compute(loadRecitationReference, json);

  QuranRecitationLocator? _locator;
  QuranTranscriptAligner? _aligner;
  RecitationReferenceWindow? _window;

  /// Canonical text for every word the aligner has seen (web: wordTextRef) —
  /// the grading input for the diacritic check.
  final Map<String, String> _wordText = {};

  SessionStatus _status = SessionStatus.idle;
  Set<String> _confirmed = {};
  Set<String> _tentative = {};
  // Pending words a newer snapshot stopped reporting but no final has judged
  // yet (web: carriedKeysRef) — merged into _tentative so displays keep them.
  Set<String> _held = {};
  String? _waitingKey; // blockedWordKey
  String? _issueKey;
  int _currentPage = 1;
  AlignmentSnapshot? _snapshot;

  /// Utterance ids already replayed by the locator lock (web: locatedFinalIds).
  Set<String> _consumedIds = {};

  SessionStatus get status => _status;
  Set<String> get confirmed => _confirmed;
  Set<String> get tentative => _tentative;
  String? get waitingKey => _waitingKey;
  String? get issueKey => _issueKey;
  String? get issueKind => _snapshot?.issue?.kind;
  /// The recognized word that conflicted with the held position, if any.
  String? get heardText => _snapshot?.issue?.heardText;
  int get currentPage => _currentPage;
  String? get startWordKey => _startWordKey;
  AlignmentSnapshot? get snapshot => _snapshot;
  String? _startWordKey;

  /// Word keys with an open tashkeel flag (web: tashkeelKeys) — the reader
  /// underlines them until the word is heard again with agreeing marks.
  Set<String> get tashkeelKeys {
    if (!detectTashkeel) return const {};
    final words =
        (journal.getSnapshot()?['reviewWords'] as List? ?? const []);
    return {
      for (final word in words)
        if (word is Map &&
            word['reason'] == 'tashkeel' &&
            word['resolvedAt'] == null &&
            word['dismissedAt'] == null)
          word['key'] as String,
    };
  }

  bool get isActive => _status != SessionStatus.idle;

  /// Words already revealed to the reader in hidden-verses (memorization)
  /// mode: tentative/confirmed/held words plus every hinted word. Hinted words
  /// are revealed but never earn unaided-memory credit (the journal tracks
  /// them per segment).
  Set<String> get revealed {
    final set = <String>{..._confirmed, ..._tentative};
    if (_waitingKey != null) set.add(_waitingKey!);
    if (_issueKey != null) set.add(_issueKey!);
    final snapshot = journal.getSnapshot();
    for (final segment
        in (snapshot?['segments'] as List? ?? const []).cast<Map>()) {
      set.addAll(
          ((segment['hintedWordKeys'] as List?) ?? const []).cast<String>());
    }
    return set;
  }

  /// Whether hidden-verses masking applies right now.
  bool get memorizationActive =>
      isActive && memorization && _kind == 'recitation';

  /// Begin a session at [startKey] (or with the locator when [findStart]).
  /// Mirrors the web: findStart builds the locator and no aligner until found.
  /// Pass [resumeSession] to continue a stored recitation — the journal keeps
  /// its evidence and appends a new segment anchored at the exact resume word.
  /// Prepares a fixed-range practice or spot test (web: preparePractice).
  /// The microphone is not started — the next [start] consumes the range.
  void preparePractice(Json range, {bool test = false}) {
    if (!validPracticeRange(range)) {
      throw ArgumentError('Invalid practice range');
    }
    _practiceRange = range;
    _practiceEndKey = practiceEndWordKey(range);
    _practiceComplete = false;
    _practiceTest = test;
    memorization = true; // web preparePractice forces hiddenVerses on
    _startWordKey =
        '${range['chapterId']}:${range['firstVerse']}:1';
    notifyListeners();
  }

  void start({String? startKey, bool findStart = false, Json? resumeSession}) {
    final practiceRange = _practiceRange;
    _practiceEndKey =
        practiceRange == null ? null : practiceEndWordKey(practiceRange);
    _practiceComplete = false;
    if (practiceRange != null) {
      findStart = false;
      startKey ??=
          '${practiceRange['chapterId']}:${practiceRange['firstVerse']}:1';
    }
    _consumedIds = {};
    _confirmed = {};
    _tentative = {};
    _held = {};
    _waitingKey = null;
    _issueKey = null;
    _snapshot = null;
    _locator = null;
    _aligner = null;
    _window = null;
    _wordText.clear();
    _kind = 'recitation';
    final resume = resumeSession != null;
    if (resume) journal.restore(resumeSession);
    final effective = resume
        ? getRecitationResumeWordKey(resumeSession) ?? startKey
        : startKey;
    _startWordKey = effective;
    // The journal anchor mirrors the web's `wordKey` (the selected word, or
    // the first reference word when finding the start).
    final anchor = effective ?? '1:1:1';
    // Validate before claiming a draft (web order): a bad start must not
    // leave a persisted paused session.
    if (!findStart && (effective == null || wordOrdinal(effective) == null)) {
      throw ArgumentError('Invalid recitation start word');
    }
    if (!resume) prepareSession(anchor);
    if (findStart) {
      _locator = QuranRecitationLocator(referenceText);
      _status = SessionStatus.findingStart;
    } else {
      _window = RecitationReferenceWindow(referenceText, effective!,
          _practiceEndKey);
      _aligner = QuranTranscriptAligner(
          const [],
          AlignmentOptions(
              continuePastIssues: followPastMistakes,
              knownWords: knownWords,
              stablePartialUpdates: 2));
      _status = SessionStatus.listening;
      // The web loads the start word's page before listening.
      _currentPage = wordPage(effective) ?? _currentPage;
      _extendWindow();
    }
    captureStarted(resume: resume);
    notifyListeners();
  }

  /// Stop listening and checkpoint the journal (web: stopRecitation).
  void stop({String status = 'paused'}) {
    if (journal.isListening) checkpoint(status);
    _status = SessionStatus.idle;
    _tentative = {};
    _held = {};
    _waitingKey = null;
    _issueKey = null;
    notifyListeners();
    // A checkpoint once the microphone has fully released, like the web's
    // trailing checkpoint after voice.stop().
    final session = journal.getSnapshot();
    if (session != null &&
        (session['segments'] as List).isNotEmpty &&
        session['status'] != 'completed') {
      checkpoint(status);
    }
  }

  /// Change the start word — restarts the session anchors like tapping a word
  /// on the web does before starting.
  void selectStart(String key) {
    if (_status == SessionStatus.listening) start(startKey: key);
    _startWordKey = key;
    final page = wordPage(key);
    if (page != null && page != _currentPage) {
      _currentPage = page;
    }
    notifyListeners();
  }

  /// Feed a segmented transcript result (partial or final).
  void acceptResult(SegmentResult result) {
    final update = TranscriptUpdate(
      utteranceId: result.utteranceId,
      text: result.text,
      isFinal: result.isFinal,
      hardCut: result.hardCut,
    );
    accept(update);
  }

  void accept(TranscriptUpdate update) {
    if (!isActive) return;
    final locator = _locator;
    if (locator != null) {
      final found = locator.accept(update);
      if (found.status != 'located' || found.match == null) {
        return; // still listening / ambiguous / not-found
      }
      final match = found.match!;
      _locator = null; // lock — no later phrase re-runs discovery
      _consumedIds = match.consumedUtteranceIds.toSet();
      journal.locateStart(match.wordKey, _sessionClock());
      _persistSession();
      _window = RecitationReferenceWindow(referenceText, match.wordKey);
      _aligner = QuranTranscriptAligner(
          const [],
          AlignmentOptions(
              continuePastIssues: followPastMistakes,
              knownWords: knownWords,
              stablePartialUpdates: 2));
      _startWordKey = match.wordKey;
      _status = SessionStatus.listening;
      _extendWindow();
      // Only recognized final text is replayed; no words are invented.
      for (final replay in match.replay) {
        _apply(replay, followPage: false);
      }
      final visibleKey =
          _aligner!.getSnapshot().confirmedWordKeys.lastOrNull ?? match.wordKey;
      final page = wordPage(visibleKey);
      if (page != null) _currentPage = page;
      notifyListeners();
      return;
    }
    if (_consumedIds.contains(update.utteranceId)) return;
    _apply(update, followPage: true);
    notifyListeners();
  }

  void _extendWindow() {
    final aligner = _aligner;
    final window = _window;
    if (aligner == null || window == null) return;
    final words = window.take(aligner.getSnapshot().nextWordKey);
    if (words.isNotEmpty) {
      for (final word in words) {
        _wordText[referenceWordKey(word)] = word.text;
      }
      aligner.addReferenceWords(words);
    }
  }

  /// The word due, for keeping it on screen.
  String? followKey;

  void _apply(TranscriptUpdate update, {required bool followPage}) {
    final aligner = _aligner;
    if (aligner == null) return;
    _extendWindow();
    final previous = _snapshot;
    final snapshot = aligner.update(update);
    _snapshot = snapshot;
    // Only durable finals become evidence; partials never reach the journal.
    if (update.isFinal) {
      journal.recordFinal(snapshot.toJson(), _sessionClock());
      _persistSession();
      // Recording marks: every flagged word stamps its audio position.
      for (final key in <String?>[
        snapshot.blockedWordKey,
        snapshot.issue?.wordKey,
        ...snapshot.issues.map((item) => item.wordKey),
      ]) {
        if (key != null) onFlag?.call(key);
      }
      // Diacritic check (web: applyTranscript): only letters the engine
      // actually vocalized count; unmarked text flags nothing.
      if (detectTashkeel && snapshot.matchedWordKeys.isNotEmpty) {
        final reports = gradeTashkeel([
          for (final key in snapshot.matchedWordKeys)
            if (_wordText[key] != null) {'key': key, 'text': _wordText[key]},
        ], update.text)
            .where((report) => report.gradedLetters > 0)
            .toList();
        if (reports.isNotEmpty) {
          journal.recordTashkeel([
            for (final report in reports)
              {
                'key': report.wordKey,
                'heardText': report.heardText,
                'correct': report.diffs.isEmpty,
              },
          ], _sessionClock());
          for (final report in reports) {
            if (report.diffs.isNotEmpty) onFlag?.call(report.wordKey);
          }
          _persistSession();
        }
      }
    }
    final confirmedNow = snapshot.confirmedWordKeys.toSet();
    final tentativeNow = snapshot.tentativeWordKeys.toSet();
    // Pending-word hold (web: carried tentative in applyTranscript): tentative
    // words a newer snapshot stops reporting keep their pending mark until the
    // next final decides them — a revised or truncated decode is not proof
    // they were never spoken. A held word leaves by being confirmed, by
    // matching tentatively again, or by reaching a second final unconfirmed.
    // Holds never cross an issue: its waiting marking explains the change.
    final suppressHold = !followPage ||
        snapshot.issue != null ||
        snapshot.blockedWordKey != null;
    final dropped = suppressHold || previous == null
        ? const <String>{}
        : previous.tentativeWordKeys
            .where(
                (key) => !confirmedNow.contains(key) && !tentativeNow.contains(key))
            .toSet();
    final held =
        suppressHold ? <String>{} : (Set<String>.of(_held)..addAll(dropped));
    if (update.isFinal) {
      held.removeWhere((key) =>
          !dropped.contains(key) &&
          !confirmedNow.contains(key) &&
          !tentativeNow.contains(key));
    }
    held.removeWhere(
        (key) => confirmedNow.contains(key) || tentativeNow.contains(key));
    _held = held;
    // Words that stayed matched through several partials count as followed at
    // once; saved credit still waits for the final transcript.
    _confirmed = {...confirmedNow, ...snapshot.stableWordKeys};
    _tentative = tentativeNow
      ..addAll(held)
      ..removeAll(_confirmed);
    _waitingKey = snapshot.blockedWordKey;
    _issueKey = snapshot.issue?.wordKey;
    // In continue mode an issue is review evidence, not a hold (web:
    // waitingWordKey excludes alignment.issue when continuesPastIssues).
    if (snapshot.blockedWordKey != null ||
        (snapshot.issue != null && !snapshot.continuesPastIssues)) {
      _status = SessionStatus.holdingAtIssue;
    } else if (_status == SessionStatus.holdingAtIssue) {
      _status = SessionStatus.listening;
    }
    // Fixed-range practice completes when its last word is confirmed and no
    // issue is open (web: practiceEndWordKey check in applyTranscript).
    if (update.isFinal &&
        _practiceEndKey != null &&
        !_practiceComplete &&
        snapshot.issue == null &&
        snapshot.confirmedWordKeys.contains(_practiceEndKey)) {
      _practiceComplete = true;
      onPracticeComplete?.call();
    }
    // followConfirmedPage equivalent: only forward, only to the next page, as
    // soon as the word due is on it.
    if (followPage && _confirmed.isNotEmpty) {
      final key = snapshot.blockedWordKey ??
          snapshot.nextWordKey ??
          snapshot.confirmedWordKeys.lastOrNull;
      followKey = key;
      final page = key == null ? null : wordPage(key);
      if (page != null && page == _currentPage + 1) {
        _currentPage = page;
      }
    }
  }
}
