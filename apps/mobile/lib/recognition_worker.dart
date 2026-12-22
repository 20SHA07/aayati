// Speech recognition off the UI thread, as the web app does with its worker:
// one long-lived isolate owns the recognizer, the voice detector and the
// phrase segmenter. The UI only hands it microphone samples, so scrolling and
// highlighting stay smooth while a phrase is being decoded.
import 'dart:async';
import 'dart:isolate';
import 'dart:typed_data';

import 'phrase_segmenter.dart';
import 'recognizer.dart';
import 'silero_vad.dart';

class RecognitionWorker {
  RecognitionWorker._(this._commands, this._events) {
    StreamSubscription<Object?>? sub;
    sub = _events.listen((message) {
      if (message == 'closed') {
        sub?.cancel();
        _results.close();
      } else if (message is SegmentResult) {
        _results.add(message);
      } else if (message == 'finished') {
        _finishing?.complete();
        _finishing = null;
      } else if (message is List && message.first == 'error') {
        _results.addError(Exception(message[1]));
      }
    });
  }

  final SendPort _commands;
  final Stream<Object?> _events;
  final _results = StreamController<SegmentResult>.broadcast();
  Completer<void>? _finishing;
  bool _disposed = false;

  Stream<SegmentResult> get results => _results.stream;

  /// Loads the models in the new isolate; throws if they cannot be loaded.
  static Future<RecognitionWorker> spawn(Map<String, String> paths) async {
    final port = ReceivePort();
    final events = port.asBroadcastStream();
    final hello = events.first;
    final isolate = await Isolate.spawn(
        _run, (port.sendPort, paths),
        debugName: 'recognition');
    final reply = await hello;
    if (reply is! SendPort) {
      isolate.kill();
      port.close();
      throw Exception('Recognizer failed to load: $reply');
    }
    return RecognitionWorker._(reply, events);
  }

  /// Starts a fresh listening session.
  void begin() => _commands.send('begin');

  /// Feeds 16 kHz mono samples.
  void accept(Float32List pcm) => _commands.send(pcm);

  /// Decodes what is left and completes once its results have been delivered.
  Future<void> finish() {
    if (_disposed) return Future.value();
    final done = _finishing = Completer<void>();
    _commands.send('finish');
    // Never leave the mic button waiting on a recognizer that has died.
    return done.future.timeout(const Duration(seconds: 20), onTimeout: () {});
  }

  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    _commands.send('close');
  }
}

Future<void> _run((SendPort, Map<String, String>) setup) async {
  final (out, paths) = setup;
  final QuranRecognizer recognizer;
  try {
    recognizer = QuranRecognizer.create(
      encoder: paths['encoder.onnx']!,
      decoder: paths['decoder.onnx']!,
      joiner: paths['joiner.onnx']!,
      tokens: paths['tokens.txt']!,
    );
  } catch (e) {
    out.send('$e');
    return;
  }
  // The voice detector is optional: without it the energy rule drives alone.
  SpeechDetector? detector;
  try {
    detector = SileroSpeechDetector(paths['silero_vad.onnx']!);
  } catch (_) {
    detector = null;
  }
  final segmenter =
      PhraseSegmenter(decode: recognizer.transcribe, detector: detector);
  final commands = ReceivePort();
  out.send(commands.sendPort);

  void deliver() {
    for (final result in segmenter.drainResults()) {
      out.send(result);
    }
  }

  await for (final message in commands) {
    if (message == 'close') break;
    try {
      if (message == 'begin') {
        segmenter.begin();
      } else if (message == 'finish') {
        segmenter.decodePhrase(isFinal: true);
        segmenter.end();
        deliver();
        out.send('finished');
      } else if (message is Float32List) {
        segmenter.acceptAudio(message);
        segmenter.flushPartial();
        deliver();
      }
    } catch (e) {
      out.send(['error', '$e']);
      if (message == 'finish') out.send('finished');
    }
  }
  commands.close();
  detector?.free();
  recognizer.free();
  out.send('closed');
}
