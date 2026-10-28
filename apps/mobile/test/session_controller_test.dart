import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/recitation/session_controller.dart';
import 'package:recitation_core/recitation_core.dart';

List<String> _loadReference() {
  final json = File('../../packages/quran-data/assets/quran-reference-v1.json')
      .readAsStringSync();
  return loadRecitationReference(json);
}

TranscriptUpdate _final(String id, String text) =>
    TranscriptUpdate(utteranceId: id, text: text, isFinal: true);

void main() {
  late List<String> reference;
  setUpAll(() => reference = _loadReference());

  test('112:1–4 as one final confirms all 15 words, no hold', () {
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    // The web loads the start word's page when listening begins.
    expect(controller.currentPage, 604);
    controller.accept(_final('u1', 'قل هو الله أحد الله الصمد لم يلد ولم يولد ولم يكن له كفوا أحد'));
    expect(controller.confirmed.length, 15);
    expect(controller.confirmed, contains('112:1:1'));
    expect(controller.confirmed, contains('112:4:1'));
    expect(controller.waitingKey, isNull);
    expect(controller.issueKey, isNull);
    expect(controller.status, SessionStatus.listening);
    // 112 lives on page 604 — the web auto-turns one page at a time, so the
    // page only moves when confirmed words reach the next page.
    expect(controller.currentPage, 604);
  });

  test('omitting a word holds at the skipped word', () {
    // Hold mode: the app default keeps following (followPastMistakes).
    final controller = SessionController(referenceText: reference)
      ..followPastMistakes = false;
    controller.start(startKey: '112:1:1');
    // Expected: قل هو الله أحد الله الصمد — drop word 3 (الله, 112:1:3).
    // Two later exact words (أحد الله) are the omission evidence; the
    // hypothesis stops at the held word so they are never confirmed.
    controller.accept(_final('u1', 'قل هو أحد الله الصمد'));
    expect(controller.waitingKey, '112:1:3');
    expect(controller.issueKey, '112:1:3');
    expect(controller.snapshot?.issue?.kind, 'skipped');
    expect(controller.confirmed, containsAll(['112:1:1', '112:1:2']));
    expect(controller.confirmed, isNot(contains('112:1:3')));
    expect(controller.confirmed, isNot(contains('112:1:4')));
    expect(controller.status, SessionStatus.holdingAtIssue);
  });

  test('skipHeldWord reveals the held word, earns no credit and carries on', () {
    final controller = SessionController(referenceText: reference)
      ..followPastMistakes = false;
    controller.start(startKey: '112:1:1');
    controller.accept(_final('u1', 'قل هو أحد الله الصمد'));
    expect(controller.status, SessionStatus.holdingAtIssue);
    expect(controller.waitingKey, '112:1:3');

    controller.skipHeldWord();
    expect(controller.status, SessionStatus.listening);
    expect(controller.waitingKey, isNull);
    expect(controller.issueKey, isNull);
    expect(controller.confirmed, isNot(contains('112:1:3')),
        reason: 'the revealed word earns no credit');
    expect(controller.confirmed, containsAll(['112:1:1', '112:1:2']));

    // Speech after the skip is followed again from the next word.
    controller.accept(_final('u2', 'أحد الله الصمد'));
    expect(controller.confirmed, containsAll(['112:1:4', '112:2:1', '112:2:2']));
    expect(controller.confirmed, isNot(contains('112:1:3')));
    expect(controller.status, SessionStatus.listening);
  });

  test('skipHeldWord does nothing when no word is held', () {
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    controller.accept(_final('u1', 'قل هو الله'));
    final before = controller.confirmed.toSet();
    controller.skipHeldWord();
    expect(controller.confirmed, before);
    expect(controller.status, SessionStatus.listening);
  });

  test('followPastMistakes flags the missed word while later words confirm',
      () {
    // App default: the word is review evidence, not a hold.
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    controller.accept(_final('u1', 'قل هو أحد الله الصمد'));
    expect(controller.status, SessionStatus.listening);
    expect(controller.waitingKey, isNull);
    expect(controller.issueKey, '112:1:3');
    expect(controller.snapshot?.issue?.kind, 'skipped');
    expect(controller.confirmed,
        containsAll(['112:1:1', '112:1:2', '112:1:4', '112:2:1', '112:2:2']));
    expect(controller.confirmed, isNot(contains('112:1:3')));
  });

  test('a hold exposes correction-card data (key, kind, heardText)', () {
    final controller = SessionController(referenceText: reference)
      ..followPastMistakes = false;
    controller.start(startKey: '112:1:1');
    // Recite a WRONG fourth word: اعلم instead of أحد (112:1:4).
    controller.accept(_final('u1', 'قل هو الله اعلم'));
    expect(controller.status, SessionStatus.holdingAtIssue);
    // Card fields the reader renders:
    expect(controller.issueKey ?? controller.waitingKey, '112:1:4');
    expect(controller.issueKind, 'different');
    expect(controller.heardText, 'اعلم');
  });

  test('card data is never invented: getters stay null when no issue', () {
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    controller.accept(const TranscriptUpdate(
        utteranceId: 'u1', text: 'قل هو', isFinal: false));
    expect(controller.issueKey, isNull);
    expect(controller.issueKind, isNull);
    expect(controller.heardText, isNull);
  });

  test('partials are tentative only, not confirmed', () {
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    controller.accept(const TranscriptUpdate(
        utteranceId: 'u1', text: 'قل هو', isFinal: false));
    expect(controller.tentative, containsAll(['112:1:1', '112:1:2']));
    expect(controller.confirmed, isEmpty);
  });

  test('locator finds a place and locks (find my starting place)', () {
    final controller = SessionController(referenceText: reference);
    controller.start(findStart: true);
    expect(controller.status, SessionStatus.findingStart);
    controller.accept(_final('u1', 'قل هو الله أحد'));
    expect(controller.status, SessionStatus.listening);
    expect(controller.startWordKey, '112:1:1');
    expect(controller.confirmed, containsAll(['112:1:1', '112:1:4']));
    // The locating utterance was consumed; replaying it must do nothing.
    controller.accept(_final('u1', 'قل هو الله أحد'));
    expect(controller.confirmed.length, 4);
  });

  test('start → final → pause → resume keeps the hold and evidence', () {
    final controller = SessionController(referenceText: reference)
      ..followPastMistakes = false;
    controller.start(startKey: '112:1:1');
    controller.accept(_final('u1', 'قل هو الله اعلم')); // wrong 4th word
    expect(controller.status, SessionStatus.holdingAtIssue);
    controller.stop();
    final saved = controller.journal.getSnapshot()!;
    // The open issue is the resume anchor — the web's exact-word resume.
    expect(saved['status'], 'paused');
    expect(getRecitationResumeWordKey(saved), '112:1:4');
    expect((saved['reviewWords'] as List).single['issueKind'], 'different');
    // Resuming restores the journal; confirmed evidence survives.
    final resumed = SessionController(referenceText: reference);
    resumed.start(resumeSession: saved);
    expect(resumed.startWordKey, '112:1:4');
    expect(resumed.journal.getSnapshot()?['status'], 'active');
    expect(
        (resumed.journal.getSnapshot()?['segments'] as List).length, 2);
    expect(resumed.journal.getSnapshot()?['confirmedWordKeys'],
        containsAll(['112:1:1', '112:1:2', '112:1:3']));
  });

  test('practice range completes at its last word; later speech is not in '
      'the reference window', () {
    final controller = SessionController(referenceText: reference);
    var completions = 0;
    controller.onPracticeComplete = () => completions++;
    controller.preparePractice(
        {'chapterId': 112, 'firstVerse': 1, 'lastVerse': 1});
    expect(controller.practiceTest, isFalse);
    expect(controller.practiceEndKey, '112:1:4');
    controller.start();
    expect(controller.startWordKey, '112:1:1');
    // Overshooting the range still ends at its last word — the window was
    // built with practiceEndWordKey, so 112:2 words can never confirm.
    controller.accept(_final(
        'u1', 'قل هو الله أحد الله الصمد لم يلد ولم يولد'));
    expect(controller.practiceComplete, isTrue);
    expect(completions, 1);
    expect(controller.confirmed, contains('112:1:4'));
    expect(controller.confirmed, isNot(contains('112:2:1')));
    expect(controller.journal.getSnapshot()?['confirmedWordKeys'],
        isNot(contains('112:2:1')));
  });

  test('spot test marks the strip as a test and anchors at the drawn verse', () {
    final controller = SessionController(referenceText: reference);
    controller.preparePractice(
        {'chapterId': 112, 'firstVerse': 3, 'lastVerse': 3},
        test: true);
    expect(controller.practiceTest, isTrue);
    controller.start();
    expect(controller.startWordKey, '112:3:1');
  });

  test('vocalized finals flag real vowel mismatches for review', () {
    final controller = SessionController(referenceText: reference);
    final flags = <String>[];
    controller.onFlag = flags.add;
    controller.start(startKey: '112:1:1');
    // 112:1 = قُلۡ هُوَ ٱللَّهُ أَحَدٌ — heard أَحَدَ ends the last word
    // with a fatha instead of tanween-damm.
    controller.accept(_final('u1', 'قُلْ هُوَ اللَّهُ أَحَدَ'));
    expect(controller.confirmed.length, 4);
    expect(controller.tashkeelKeys, contains('112:1:4'));
    expect(flags, contains('112:1:4'));
    final review = (controller.journal.getSnapshot()!['reviewWords'] as List)
        .cast<Map>();
    final flag =
        review.where((word) => word['key'] == '112:1:4').single;
    expect(flag['reason'], 'tashkeel');
    expect(flag['heardText'], 'أَحَدَ');
    // The tashkeel flag never disturbs word following.
    expect(controller.status, SessionStatus.listening);
    expect(controller.issueKey, isNull);
  });

  test('agreeing and unmarked diacritics flag nothing', () {
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    controller.accept(_final('u1', 'قُلْ هُوَ اللَّهُ أَحَدٌ'));
    expect(controller.tashkeelKeys, isEmpty);
    controller.accept(_final('u2', 'ٱللَّهُ ٱلصَّمَدُ'));
    controller.accept(_final('u3', 'لم يلد ولم يولد')); // unmarked: no evidence
    expect(
        (controller.journal.getSnapshot()!['reviewWords'] as List)
            .where((word) => (word as Map)['reason'] == 'tashkeel'),
        isEmpty);
  });

  test('detectTashkeel off leaves vowel mismatches unflagged', () {
    final controller = SessionController(referenceText: reference)
      ..detectTashkeel = false;
    controller.start(startKey: '112:1:1');
    controller.accept(_final('u1', 'قُلْ هُوَ اللَّهُ أَحَدَ'));
    expect(controller.tashkeelKeys, isEmpty);
    expect(
        (controller.journal.getSnapshot()!['reviewWords'] as List),
        isEmpty);
  });

  test('recordHint reveals the word but flags it in the journal', () {
    final controller = SessionController(referenceText: reference);
    controller.start(startKey: '112:1:1');
    controller.recordHint('112:1:1');
    expect(controller.revealed, contains('112:1:1'));
    final snapshot = controller.journal.getSnapshot()!;
    final segment = (snapshot['segments'] as List).last as Map;
    expect(segment['hintedWordKeys'], contains('112:1:1'));
  });
}
