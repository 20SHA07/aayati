// Reader preferences persisted next to the script selection (mushaf-script.txt)
// in the app documents directory: reading mode, tajweed colouring, and the
// listening reciter/repeat choices.
import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

enum ReadingMode { book, text }

class ReaderPrefs {
  ReaderPrefs({
    this.readingMode = ReadingMode.book,
    this.tajweedColors = false,
    this.listeningReciter = 'alafasy',
    this.listeningRepeats = 1,
  });

  ReadingMode readingMode;
  bool tajweedColors;
  String listeningReciter;
  int listeningRepeats;

  static ReaderPrefs fromJson(Map<String, dynamic> json) => ReaderPrefs(
        readingMode: json['readingMode'] == 'text'
            ? ReadingMode.text
            : ReadingMode.book,
        tajweedColors: json['tajweedColors'] == true,
        listeningReciter: json['listeningReciter'] is String
            ? json['listeningReciter'] as String
            : 'alafasy',
        listeningRepeats: switch (json['listeningRepeats']) {
          1 || 2 || 3 => json['listeningRepeats'] as int,
          _ => 1,
        },
      );

  Map<String, dynamic> toJson() => {
        'readingMode': readingMode == ReadingMode.text ? 'text' : 'book',
        'tajweedColors': tajweedColors,
        'listeningReciter': listeningReciter,
        'listeningRepeats': listeningRepeats,
      };
}

Future<File> _prefsFile() async =>
    File('${(await getApplicationDocumentsDirectory()).path}/reader-prefs.json');

Future<ReaderPrefs> loadReaderPrefs() async {
  try {
    final raw = await (await _prefsFile()).readAsString();
    return ReaderPrefs.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  } catch (_) {
    return ReaderPrefs();
  }
}

Future<void> saveReaderPrefs(ReaderPrefs prefs) async {
  try {
    await (await _prefsFile()).writeAsString(jsonEncode(prefs.toJson()));
  } catch (_) {
    // Optional persistence; choices still apply for this session.
  }
}
