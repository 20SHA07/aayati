// Unified app preferences in `<documents>/prefs.json` — the mobile counterpart
// of the web's `hifz-preferences-v2`. Defaults match `defaultPreferences` in
// apps/web/app/app-model.ts wherever the key exists; reader-only fields
// (reading mode, listening reciter/repeats) were merged from reader-prefs.json.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

enum ReadingMode { book, text }

enum AppTheme { auto, light, dark }

class AppPrefs extends ChangeNotifier {
  AppPrefs._(this._file);

  final File _file;

  // Recitation
  bool autoFindStart = true;
  bool detectMistakes = true;
  bool detectTashkeel = true;
  bool saveAudio = false;
  bool pauseOnMistake = false;
  bool followPastMistakes = false;
  bool correctedHighlight = true;
  bool resumableSessions = false;

  // Mic-start mode chooser: 'recitation' follows the words; 'tajweed' also
  // shows the waiting word's tajweed rules and offers a practice drill.
  String recitationMode = 'recitation';
  bool askRecitationMode = true;

  // Feedback
  bool mistakeSound = true;
  bool mistakeVibrate = true;
  bool sessionSound = true;
  bool sessionVibrate = true;
  bool connectionSound = true;
  bool connectionVibrate = true;
  bool testingSound = true;
  bool testingVibrate = true;

  // Mushaf / marking
  ReadingMode readingMode = ReadingMode.book;
  String mushafScript = 'qpc-v4';
  bool tajweedColors = false;
  bool showTranslation = false;

  // 'quran-en' is the bundled Saheeh International text; any other id refers
  // to a downloaded file served by QuranResources.
  String translationId = 'quran-en';
  String tafsirId = 'en-tafsir-mokhtasar';
  String wordTranslationId = 'en-wbw-qul';

  // Verses the reader saved and their notes, keyed 'chapter:verse'.
  Set<String> bookmarks = {};
  Map<String, String> verseNotes = {};
  bool mistakeHistory = false;
  bool similarPhrases = false;

  // Hidden verses (memorization mode)
  bool hiddenVerses = false;
  bool hideMarkers = false;

  // Listening
  String listeningReciter = 'alafasy';
  double listeningSpeed = 1;
  int listeningRepeats = 1;

  // Appearance
  String language = 'English';
  AppTheme theme = AppTheme.light;

  // Notifications (preference is stored; scheduling is not connected)
  bool streakReminder = false;

  // Troubleshooting (opt-in only; diagnostics stay in memory until the user
  // explicitly shares the files — mirroring the web recorder contract).
  bool voiceDiagnostics = false;
  bool rawMicrophone = false;

  // ---- persistence ------------------------------------------------------

  static Future<AppPrefs> open() async {
    final existing = _instance;
    if (existing != null) return existing;
    final documents = await getApplicationDocumentsDirectory();
    final prefs = AppPrefs.at(File('${documents.path}/prefs.json'));
    await prefs.load();
    return _instance = prefs;
  }

  static AppPrefs? _instance;

  /// Test seam: a store over an arbitrary file.
  @visibleForTesting
  factory AppPrefs.at(File file) => AppPrefs._(file);

  /// Reads the file into the fields; safe to call again to pick up changes
  /// written by another part of the app.
  Future<void> load() async {
    Map<String, dynamic>? json;
    try {
      final decoded = jsonDecode(await _file.readAsString());
      if (decoded is Map) json = decoded.cast<String, dynamic>();
    } catch (_) {
      // Missing or damaged prefs keep the defaults.
    }
    if (json == null) {
      // One-time merge of the earlier reader-prefs.json file.
      try {
        final legacy = File(
            '${_file.parent.path}/reader-prefs.json');
        final decoded = jsonDecode(await legacy.readAsString());
        if (decoded is Map) json = decoded.cast<String, dynamic>();
      } catch (_) {
        json = null;
      }
    }
    if (json == null) return;
    _apply(json);
  }

  void _apply(Map<String, dynamic> json) {
    bool b(String key, bool fallback) =>
        json[key] is bool ? json[key] as bool : fallback;
    autoFindStart = b('autoFindStart', autoFindStart);
    detectMistakes = b('detectMistakes', detectMistakes);
    detectTashkeel = b('detectTashkeel', detectTashkeel);
    saveAudio = b('saveAudio', saveAudio);
    pauseOnMistake = b('pauseOnMistake', pauseOnMistake);
    followPastMistakes = b('followPastMistakes', followPastMistakes);
    correctedHighlight = b('correctedHighlight', correctedHighlight);
    resumableSessions = b('resumableSessions', resumableSessions);
    if (json['recitationMode'] == 'recitation' ||
        json['recitationMode'] == 'tajweed') {
      recitationMode = json['recitationMode'] as String;
    }
    askRecitationMode = b('askRecitationMode', askRecitationMode);
    mistakeSound = b('mistakeSound', mistakeSound);
    mistakeVibrate = b('mistakeVibrate', mistakeVibrate);
    sessionSound = b('sessionSound', sessionSound);
    sessionVibrate = b('sessionVibrate', sessionVibrate);
    connectionSound = b('connectionSound', connectionSound);
    connectionVibrate = b('connectionVibrate', connectionVibrate);
    testingSound = b('testingSound', testingSound);
    testingVibrate = b('testingVibrate', testingVibrate);
    readingMode =
        json['readingMode'] == 'text' ? ReadingMode.text : ReadingMode.book;
    if (json['mushafScript'] is String) {
      mushafScript = json['mushafScript'] as String;
    }
    tajweedColors = b('tajweedColors', tajweedColors);
    showTranslation = b('showTranslation', showTranslation);
    if (json['translationId'] is String) {
      translationId = json['translationId'] as String;
    }
    if (json['tafsirId'] is String) {
      tafsirId = json['tafsirId'] as String;
    }
    if (json['wordTranslationId'] is String) {
      wordTranslationId = json['wordTranslationId'] as String;
    }
    final savedBookmarks = json['bookmarks'];
    if (savedBookmarks is List) {
      bookmarks = savedBookmarks.whereType<String>().toSet();
    }
    final savedNotes = json['verseNotes'];
    if (savedNotes is Map) {
      verseNotes = {
        for (final entry in savedNotes.entries)
          if (entry.key is String && entry.value is String)
            entry.key as String: entry.value as String,
      };
    }
    mistakeHistory = b('mistakeHistory', mistakeHistory);
    similarPhrases = b('similarPhrases', similarPhrases);
    hiddenVerses = b('hiddenVerses', hiddenVerses);
    hideMarkers = b('hideMarkers', hideMarkers);
    if (json['listeningReciter'] is String) {
      listeningReciter = json['listeningReciter'] as String;
    }
    if (json['listeningSpeed'] is num) {
      listeningSpeed = (json['listeningSpeed'] as num).toDouble();
    }
    listeningRepeats = switch (json['listeningRepeats']) {
      1 || 2 || 3 || 5 || 10 => json['listeningRepeats'] as int,
      _ => 1,
    };
    if (json['language'] is String) {
      language = json['language'] as String;
    }
    theme = switch (json['theme']) {
      'Light' => AppTheme.light,
      'Dark' => AppTheme.dark,
      _ => AppTheme.auto,
    };
    // Light became the default; move an inherited 'Auto' over once.
    if (json['themeDefaultVersion'] != 1 && theme == AppTheme.auto) {
      theme = AppTheme.light;
    }
    streakReminder = b('streakReminder', streakReminder);
    voiceDiagnostics = b('voiceDiagnostics', voiceDiagnostics);
    rawMicrophone = b('rawMicrophone', rawMicrophone);
  }

  Map<String, dynamic> toJson() => {
        'version': 1,
        'autoFindStart': autoFindStart,
        'detectMistakes': detectMistakes,
        'detectTashkeel': detectTashkeel,
        'saveAudio': saveAudio,
        'pauseOnMistake': pauseOnMistake,
        'followPastMistakes': followPastMistakes,
        'correctedHighlight': correctedHighlight,
        'resumableSessions': resumableSessions,
        'recitationMode': recitationMode,
        'askRecitationMode': askRecitationMode,
        'mistakeSound': mistakeSound,
        'mistakeVibrate': mistakeVibrate,
        'sessionSound': sessionSound,
        'sessionVibrate': sessionVibrate,
        'connectionSound': connectionSound,
        'connectionVibrate': connectionVibrate,
        'testingSound': testingSound,
        'testingVibrate': testingVibrate,
        'readingMode': readingMode == ReadingMode.text ? 'text' : 'book',
        'mushafScript': mushafScript,
        'tajweedColors': tajweedColors,
        'themeDefaultVersion': 1,
        'showTranslation': showTranslation,
        'translationId': translationId,
        'tafsirId': tafsirId,
        'wordTranslationId': wordTranslationId,
        'bookmarks': bookmarks.toList(),
        'verseNotes': verseNotes,
        'mistakeHistory': mistakeHistory,
        'similarPhrases': similarPhrases,
        'hiddenVerses': hiddenVerses,
        'hideMarkers': hideMarkers,
        'listeningReciter': listeningReciter,
        'listeningSpeed': listeningSpeed,
        'listeningRepeats': listeningRepeats,
        'language': language,
        'theme': switch (theme) {
          AppTheme.light => 'Light',
          AppTheme.dark => 'Dark',
          AppTheme.auto => 'Auto',
        },
        'streakReminder': streakReminder,
        'voiceDiagnostics': voiceDiagnostics,
        'rawMicrophone': rawMicrophone,
      };

  void save() {
    notifyListeners();
    try {
      _file.writeAsStringSync(jsonEncode(toJson()));
    } catch (_) {
      // Optional persistence; the choice still applies for this session.
    }
  }
}
