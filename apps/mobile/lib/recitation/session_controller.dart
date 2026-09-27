// Recitation session orchestration on top of recitation_core — a ChangeNotifier
// mirroring the web reader's receiveTranscript/applyTranscript flow
// (apps/web/app/reader.tsx): the locator runs until a unique passage is found,
// its finals are replayed into a fresh aligner, and from then on partials are
// tentative while finals confirm. The reference window extends 1,024 words at
// a time exactly like the web's extendTrackingReference.
import 'package:flutter/foundation.dart';
import 'package:recitation_core/recitation_core.dart';

import '../phrase_segmenter.dart';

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

class SessionController extends ChangeNotifier {
  SessionController({required this.referenceText});

  /// The validated 77,429-word canonical reference (loadRecitationReference).
  final List<String> referenceText;

  /// Parses `quran-reference-v1.json` text off the UI isolate.
  static Future<List<String>> loadReference(String json) =>
      compute(loadRecitationReference, json);

  QuranRecitationLocator? _locator;
  QuranTranscriptAligner? _aligner;
  RecitationReferenceWindow? _window;

  SessionStatus _status = SessionStatus.idle;
  Set<String> _confirmed = {};
  Set<String> _tentative = {};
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

  bool get isActive => _status != SessionStatus.idle;

  /// Begin a session at [startKey] (or with the locator when [findStart]).
  /// Mirrors the web: findStart builds the locator and no aligner until found.
  void start({String? startKey, bool findStart = false}) {
    _consumedIds = {};
    _confirmed = {};
    _tentative = {};
    _waitingKey = null;
    _issueKey = null;
    _snapshot = null;
    _locator = null;
    _aligner = null;
    _window = null;
    _startWordKey = startKey;
    if (findStart) {
      _locator = QuranRecitationLocator(referenceText);
      _status = SessionStatus.findingStart;
    } else {
      if (startKey == null || wordOrdinal(startKey) == null) {
        throw ArgumentError('Invalid recitation start word');
      }
      _window = RecitationReferenceWindow(referenceText, startKey);
      _aligner = QuranTranscriptAligner(const []);
      _status = SessionStatus.listening;
      // The web loads the start word's page before listening.
      _currentPage = wordPage(startKey) ?? _currentPage;
      _extendWindow();
    }
    notifyListeners();
  }

  void stop() {
    _status = SessionStatus.idle;
    _tentative = {};
    _waitingKey = null;
    _issueKey = null;
    notifyListeners();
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
      _window = RecitationReferenceWindow(referenceText, match.wordKey);
      _aligner = QuranTranscriptAligner(const []);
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
    if (words.isNotEmpty) aligner.addReferenceWords(words);
  }

  void _apply(TranscriptUpdate update, {required bool followPage}) {
    final aligner = _aligner;
    if (aligner == null) return;
    _extendWindow();
    final snapshot = aligner.update(update);
    _snapshot = snapshot;
    _confirmed = snapshot.confirmedWordKeys.toSet();
    _tentative = snapshot.tentativeWordKeys.toSet();
    _waitingKey = snapshot.blockedWordKey;
    _issueKey = snapshot.issue?.wordKey;
    if (snapshot.blockedWordKey != null || snapshot.issue != null) {
      _status = SessionStatus.holdingAtIssue;
    } else if (_status == SessionStatus.holdingAtIssue) {
      _status = SessionStatus.listening;
    }
    // followConfirmedPage equivalent: only forward, only to the next page,
    // only on finals, using the confirmed/blocked word's page.
    if (followPage && update.isFinal) {
      final key = snapshot.blockedWordKey ??
          (snapshot.confirmedWordKeys.isEmpty
              ? null
              : snapshot.confirmedWordKeys.last);
      final page = key == null ? null : wordPage(key);
      if (page != null && page == _currentPage + 1) {
        _currentPage = page;
      }
    }
  }
}
