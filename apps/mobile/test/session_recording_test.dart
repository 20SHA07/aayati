import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:hifz_mobile/recitation/session_recording.dart';

void main() {
  Float32List tone(int samples) =>
      Float32List.fromList(List.filled(samples, 0.5));

  test('buffer collects PCM, stamps flags, and encodes one WAV take', () {
    final buffer = SessionRecordingBuffer()..begin();
    buffer.addPcm(tone(16000)); // 1 s
    buffer.noteFlag('1:1:3');
    buffer.addPcm(tone(16000));
    final take = buffer.take()!;
    expect(take.seconds, 2);
    expect(take.flags.single['wordKey'], '1:1:3');
    expect(take.flags.single['atSeconds'], 1.0);
    // WAV header: RIFF/WAVE, 16 kHz mono PCM16, 64000-byte data chunk.
    expect(String.fromCharCodes(take.wav.sublist(0, 4)), 'RIFF');
    expect(String.fromCharCodes(take.wav.sublist(8, 12)), 'WAVE');
    expect(take.wav.length, 44 + 64000);
    // A second take is empty — the buffer was drained.
    expect(buffer.take(), isNull);
  });

  test('an untouched or empty buffer produces no take', () {
    expect(SessionRecordingBuffer().take(), isNull);
    expect((SessionRecordingBuffer()..begin()).take(), isNull);
  });

  test('store saves, lists and deletes recordings per session', () async {
    final dir = await Directory.systemTemp.createTemp('recordings-test');
    addTearDown(() => dir.delete(recursive: true));
    final store = SessionRecordingStore.at(dir);
    final buffer = SessionRecordingBuffer()..begin();
    buffer.addPcm(tone(8000));
    buffer.noteFlag('1:1:2');
    final take = buffer.take()!;
    expect(
        await store.save(
            sessionId: 's-1',
            segmentId: 'seg-a',
            startedAt: '2026-09-10T08:00:00.000Z',
            take: take),
        isTrue);
    final items = await store.forSession('s-1');
    expect(items, hasLength(1));
    expect(items.single.segmentId, 'seg-a');
    expect(items.single.seconds, 0.5);
    expect(File(items.single.path).existsSync(), isTrue);
    expect(items.single.flags.single['wordKey'], '1:1:2');
    // Other sessions see nothing; deletion removes the session's files.
    expect(await store.forSession('s-2'), isEmpty);
    await store.deleteSession('s-1');
    expect(await store.forSession('s-1'), isEmpty);
  });
}
