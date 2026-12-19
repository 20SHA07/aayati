// Settings hub + detail pages — mobile counterpart of the web
// settings-pages.tsx sections, with the same copy where the capability
// exists. Account/Community/Reminders are represented by a single
// "not available in this build" note (the web shows demo UI there).
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';

import '../diagnostics/diagnostics.dart';
import '../mushaf/mushaf_script.dart';
import '../prefs.dart';
import '../recitation/session_recording.dart';
import '../tajweed/tajweed.dart';
import '../resources/quran_resources.dart';
import '../ui/primitives.dart';
import 'pack_screen.dart';

/// The recorder the reader fills while diagnostics are on — in memory only.
final diagnosticsRecorder = RecitationDiagnosticsRecorder();

const _languages = [
  'English', 'العربية', 'Français', 'Bahasa Melayu', 'Bahasa Indonesia',
  'Русский', 'Türkçe', 'Español', 'Deutsch', 'Hausa', 'اردو', 'Português',
];

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key, required this.prefs});

  final AppPrefs prefs;

  void _open(BuildContext context, Widget page) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));
  }

  @override
  Widget build(BuildContext context) {
    Widget tile(IconData icon, String title, Widget page,
            {bool danger = false}) =>
        ListTile(
          leading: Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: danger
                  ? Theme.of(context).colorScheme.errorContainer
                  : Theme.of(context).colorScheme.primaryContainer,
            ),
            child: Icon(icon,
                size: 17,
                color: danger
                    ? Theme.of(context).colorScheme.error
                    : Theme.of(context).colorScheme.primary),
          ),
          title: Text(title,
              style: danger
                  ? TextStyle(color: Theme.of(context).colorScheme.error)
                  : null),
          trailing: const Icon(Icons.chevron_right, size: 18),
          onTap: () => _open(context, page),
        );
    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        children: [
          _section(context, 'Experiences', [
            tile(Icons.mic_none, 'Recitation', RecitationSettings(prefs: prefs)),
            tile(Icons.play_arrow, 'Listening', ListeningSettings(prefs: prefs)),
          ]),
          _section(context, 'Quran Appearance', [
            tile(Icons.menu_book_outlined, 'Mushaf Layout',
                MushafSettings(prefs: prefs)),
            tile(Icons.visibility_off_outlined, 'Hidden Verses',
                HiddenSettings(prefs: prefs)),
            tile(Icons.highlight_outlined, 'Marking',
                MarkingSettings(prefs: prefs)),
          ]),
          _section(context, 'Appearance', [
            tile(Icons.language, 'Language', LanguageSettings(prefs: prefs)),
            tile(Icons.wb_sunny_outlined, 'Theme', ThemeSettings(prefs: prefs)),
          ]),
          _section(context, 'Notifications', [
            tile(Icons.notifications_outlined, 'Reminders',
                RemindersSettings(prefs: prefs)),
          ]),
          _section(context, 'Sounds & Haptics', [
            tile(Icons.report_outlined, 'Mistake Feedback',
                MistakeSettings(prefs: prefs)),
            tile(Icons.mic, 'Session Start & Stop',
                const _Unavailable('Session start and stop sounds and vibration are not available.')),
            tile(Icons.cloud_outlined, 'Dropped Connection',
                const _Unavailable('Connection sounds and vibration are not available. Recitation recognition works offline after the voice pack is ready.')),
            tile(Icons.headphones_outlined, 'Spot Testing',
                const _Unavailable('Spot-test sounds and vibration are not available.')),
          ]),
          _section(context, 'Downloads', [
            tile(Icons.download_outlined, 'Voice pack',
                const RecitationScreen()),
            tile(Icons.translate_outlined, 'Translations',
                ResourcePicker(prefs: prefs, tafsir: false)),
            tile(Icons.menu_book_outlined, 'Tafsir',
                ResourcePicker(prefs: prefs, tafsir: true)),
            tile(Icons.headphones_outlined, 'Reciters',
                const _Unavailable('The two bundled segment reciters stream online in Listen & practice. Offline recitation downloads are not connected yet.')),
          ]),
          _section(context, 'Account', [
            tile(Icons.person_outline, 'Account',
                const _Unavailable('Accounts, groups and reminders are not connected in this build. Your practice stays on this device. Every feature is free.')),
          ]),
          _section(context, 'Privacy', [
            tile(Icons.lock_outline, 'Data Usage',
                const _Unavailable('Your microphone audio is processed in memory on this device. It is never uploaded or used for training, and a recording is only saved when you turn on “Save recitation audio” — those clips stay on this device and are removed with their session. Saved sessions keep matched words, practice time and review suggestions on this device only.')),
            tile(Icons.delete_outline, 'Delete All Audio Data',
                const _DeleteAudioData(), danger: true),
          ]),
        ],
      ),
    );
  }

  Widget _section(BuildContext context, String title, List<Widget> children) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 20, 16, 6),
          child: Overline(title),
        ),
        Card(
          margin: const EdgeInsets.symmetric(horizontal: 12),
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              for (var i = 0; i < children.length; i++) ...[
                if (i > 0) const Divider(indent: 56),
                children[i],
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// Deletes every saved session recording on the device. Diagnostics audio is
/// in-memory only and needs no cleanup; session records are untouched.
class _DeleteAudioData extends StatelessWidget {
  const _DeleteAudioData();

  Future<void> _delete(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Delete all saved recordings?'),
        content: const Text(
            'Every saved recitation recording is removed from this device. Saved sessions and progress are kept.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.of(dialog).pop(false),
              child: const Text('Cancel')),
          FilledButton(
              onPressed: () => Navigator.of(dialog).pop(true),
              child: const Text('Delete')),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    await (await SessionRecordingStore.open()).deleteAll();
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('All saved recordings deleted.')));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Delete All Audio Data')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
              'Saved recitation recordings live on this device only, under Sessions. Session history, matched words and review suggestions are not audio and stay untouched.'),
          const SizedBox(height: 20),
          FilledButton.icon(
            icon: const Icon(Icons.delete_outline),
            label: const Text('Delete all saved recordings'),
            onPressed: () => _delete(context),
          ),
        ],
      ),
    );
  }
}

class _Unavailable extends StatelessWidget {
  const _Unavailable(this.message);

  final String message;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Not available')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Text('$message\n\nThis is not available in this build.'),
      ),
    );
  }
}

Widget _scaffold(String title, List<Widget> children) => Scaffold(
      appBar: AppBar(title: Text(title)),
      body: ListView(padding: const EdgeInsets.all(8), children: children),
    );

class _Toggle extends StatelessWidget {
  const _Toggle(
      {required this.title,
      this.subtitle,
      required this.value,
      this.onChanged});

  final String title;
  final String? subtitle;
  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) => SwitchListTile(
        title: Text(title),
        subtitle: subtitle == null ? null : Text(subtitle!),
        value: value,
        onChanged: onChanged,
      );
}

class RecitationSettings extends StatelessWidget {
  const RecitationSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Recitation', [
      _Toggle(
        title: 'Find my starting place',
        subtitle:
            'At the start of a new session, recite a clear phrase from anywhere in the Quran. The app finds that place once, then follows your reading. Common phrases need a few more words.',
        value: prefs.autoFindStart,
        onChanged: (v) {
          prefs.autoFindStart = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Highlight words to review',
        subtitle:
            'Mark words the recognizer may have missed. These are suggestions to revisit, not a pronunciation score.',
        value: prefs.detectMistakes,
        onChanged: (v) {
          prefs.detectMistakes = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Check vowels and endings',
        subtitle:
            'When the recognizer reports Arabic diacritics, compare them with the page and flag words whose vowels differ. Speech without diacritics is never flagged.',
        value: prefs.detectTashkeel,
        onChanged: (v) {
          prefs.detectTashkeel = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Pause the microphone at a mistake',
        subtitle:
            'Stop listening when a finished phrase provides enough evidence of a missed, different, or extra word. Tap the microphone to retry.',
        value: prefs.pauseOnMistake,
        onChanged: (v) {
          prefs.pauseOnMistake = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Keep following after a mistake',
        subtitle:
            'Mark the word for review and keep following your recitation. Turn this off to wait at the word until you repeat it.',
        value: prefs.followPastMistakes,
        onChanged: (v) {
          prefs.followPastMistakes = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Show corrected words in green',
        subtitle:
            'A short green glow shows when the word has been heard again.',
        value: prefs.correctedHighlight,
        onChanged: (v) {
          prefs.correctedHighlight = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Resume word following',
        subtitle:
            'Continue the current session when restarting from the saved position.',
        value: prefs.resumableSessions,
        onChanged: (v) {
          prefs.resumableSessions = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Save recitation audio',
        subtitle:
            'Keep each session’s microphone recording on this device and play it back from Sessions. Flagged words get tap-to-hear marks. Off means audio is never kept.',
        value: prefs.saveAudio,
        onChanged: (v) {
          prefs.saveAudio = v;
          prefs.save();
        },
      ),
      const Divider(),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
        child: Text('Troubleshooting',
            style: Theme.of(context).textTheme.titleSmall),
      ),
      _Toggle(
        title: 'Recitation diagnostics',
        subtitle:
            'Keep this recitation’s microphone audio and engine decisions in memory so you can save and share them. Off by default; nothing is uploaded or stored.',
        value: prefs.voiceDiagnostics,
        onChanged: (v) {
          prefs.voiceDiagnostics = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Raw microphone',
        subtitle:
            'Disable audio pre-processing (echo cancellation, noise suppression, gain) while capturing. The default applies the platform processing.',
        value: prefs.rawMicrophone,
        onChanged: (v) {
          prefs.rawMicrophone = v;
          prefs.save();
        },
      ),
      ListTile(
        leading: const Icon(Icons.file_download_outlined),
        title: const Text('Save diagnostic files'),
        subtitle: const Text('Share the JSON log and WAV for the last '
            'recorded session.'),
        onTap: () => shareDiagnostics(context),
      ),
    ]);
  }
}

/// Shares the diagnostic JSON + WAV via the platform share sheet. The files
/// are written to a temp directory only at the moment the user taps Save —
/// the recorder never persists anything itself. An optional tester note is
/// embedded in the JSON meta so the receiver knows what was being attempted.
Future<void> shareDiagnostics(BuildContext context) async {
  if (!diagnosticsRecorder.hasData) {
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
        content: Text('No diagnostic recording yet. Turn on diagnostics '
            'and recite first.')));
    return;
  }
  final noteController = TextEditingController();
  final note = await showDialog<String>(
    context: context,
    builder: (dialog) => AlertDialog(
      title: const Text('Add a note to the report?'),
      content: TextField(
        controller: noteController,
        autofocus: true,
        maxLines: 3,
        decoration: const InputDecoration(
            hintText: 'What went wrong? What were you doing? (optional)'),
      ),
      actions: [
        TextButton(
            onPressed: () => Navigator.of(dialog).pop(),
            child: const Text('Cancel')),
        FilledButton(
            onPressed: () =>
                Navigator.of(dialog).pop(noteController.text.trim()),
            child: const Text('Share')),
      ],
    ),
  );
  if (note == null || !context.mounted) return;
  if (note.isNotEmpty) {
    diagnosticsRecorder.event('tester-note', {'text': note});
  }
  final directory = await Directory.systemTemp.createTemp('hifz-diag');
  final jsonFile = File('${directory.path}/diagnostic.json')
    ..writeAsStringSync(diagnosticsRecorder.exportJson());
  final files = [XFile(jsonFile.path, mimeType: 'application/json')];
  final wav = diagnosticsRecorder.exportWav();
  if (wav != null) {
    final wavFile = File('${directory.path}/diagnostic.wav')
      ..writeAsBytesSync(wav);
    files.add(XFile(wavFile.path, mimeType: 'audio/wav'));
  }
  await SharePlus.instance.share(ShareParams(files: files));
}

class ListeningSettings extends StatelessWidget {
  const ListeningSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  static const _speeds = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75];

  @override
  Widget build(BuildContext context) {
    return _scaffold('Listening', [
      RadioGroup<String>(
        groupValue: prefs.listeningReciter,
        onChanged: (v) {
          prefs.listeningReciter = v!;
          prefs.save();
        },
        child: const Column(
          children: [
            RadioListTile<String>(
              title: Text('Mishari Al-Afasy'),
              value: 'alafasy',
            ),
            RadioListTile<String>(
              title: Text('Mahmoud Husary (Murattal)'),
              value: 'husary',
            ),
          ],
        ),
      ),
      const Padding(
        padding: EdgeInsets.fromLTRB(16, 4, 16, 8),
        child: Text(
            'These voices stream online with word-by-word timing. Other reciters in the practice list play whole ayahs without word highlight.'),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
        child:
            Text('Play speed', style: Theme.of(context).textTheme.titleSmall),
      ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        child: Wrap(
          spacing: 8,
          children: [
            for (final speed in _speeds)
              ChoiceChip(
                label: Text('$speed×'),
                selected: prefs.listeningSpeed == speed,
                onSelected: (_) {
                  prefs.listeningSpeed = speed;
                  prefs.save();
                },
              ),
          ],
        ),
      ),
    ]);
  }
}

class MushafSettings extends StatelessWidget {
  const MushafSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Mushaf Layout', [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
        child: Text('Reading layout',
            style: Theme.of(context).textTheme.titleSmall),
      ),
      RadioGroup<ReadingMode>(
        groupValue: prefs.readingMode,
        onChanged: (v) {
          prefs.readingMode = v!;
          prefs.save();
        },
        child: const Column(
          children: [
            RadioListTile<ReadingMode>(
              title: Text('Book'),
              subtitle: Text('Madani Mushaf (1405) page images'),
              value: ReadingMode.book,
            ),
            RadioListTile<ReadingMode>(
              title: Text('Quran Text'),
              subtitle: Text('Resizable flowing Unicode text'),
              value: ReadingMode.text,
            ),
          ],
        ),
      ),
      const Padding(
        padding: EdgeInsets.fromLTRB(16, 4, 16, 8),
        child: Text(
            'For colours on the printed page, turn on Tajweed Quran under Marking.'),
      ),
      _Toggle(
        title: 'Show translation',
        subtitle:
            'Shows the selected translation under each verse in the Quran Text layout.',
        value: prefs.showTranslation,
        onChanged: (v) {
          prefs.showTranslation = v;
          prefs.save();
        },
      ),
      const Divider(),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
        child:
            Text('Script', style: Theme.of(context).textTheme.titleSmall),
      ),
      FutureBuilder<MushafManifest>(
        future: MushafManifest.load(),
        builder: (context, snapshot) {
          final scripts = snapshot.data?.scripts ?? [fallbackScript];
          return RadioGroup<String>(
            groupValue: prefs.mushafScript,
            onChanged: (v) {
              prefs.mushafScript = v!;
              prefs.save();
              saveSelectedScript(v);
            },
            child: Column(
              children: [
                for (final script in scripts)
                  RadioListTile<String>(
                    title: Text(script.name),
                    subtitle: Text(
                        '${script.pages} pages · ${script.linesPerPage} lines'),
                    value: script.id,
                  ),
              ],
            ),
          );
        },
      ),
    ]);
  }
}

class HiddenSettings extends StatelessWidget {
  const HiddenSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Hidden Verses', [
      const Padding(
        padding: EdgeInsets.all(16),
        child: Text(
            'Hide the words that you haven’t recited yet, to practice your memorization.'),
      ),
      _Toggle(
        title: 'Hide verses',
        value: prefs.hiddenVerses,
        onChanged: (v) {
          prefs.hiddenVerses = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Hide verse markers',
        value: prefs.hideMarkers,
        onChanged: prefs.hiddenVerses
            ? (v) {
                prefs.hideMarkers = v;
                prefs.save();
              }
            : null,
      ),
    ]);
  }
}

class MarkingSettings extends StatelessWidget {
  const MarkingSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Marking', [
      _Toggle(
        title: 'Tajweed Quran',
        subtitle:
            'Read from the printed tajweed mushaf, with each rule in its own colour (Book layout).',
        value: prefs.mushafScript == 'qpc-v4-tajweed',
        onChanged: (v) {
          prefs.mushafScript = v ? 'qpc-v4-tajweed' : 'qpc-v1';
          prefs.save();
          saveSelectedScript(prefs.mushafScript);
        },
      ),
      _Toggle(
        title: 'Show Tajweed colors',
        subtitle:
            'Colour the recitation rules in the Arabic text.',
        value: prefs.tajweedColors,
        onChanged: (v) {
          prefs.tajweedColors = v;
          prefs.save();
        },
      ),
      ExpansionTile(
        title: const Text('Tajweed legend'),
        children: [
          for (final entry in tajweedLegend)
            ListTile(
              dense: true,
              leading: CircleAvatar(
                radius: 8,
                backgroundColor:
                    tajweedColors[entry.rule] ?? Colors.transparent,
              ),
              title: Text(entry.name),
              subtitle: Text(entry.note),
            ),
        ],
      ),
      _Toggle(
        title: 'Highlight mistake history',
        subtitle:
            'Highlight words from your saved review history. False alarms you dismissed are excluded.',
        value: prefs.mistakeHistory,
        onChanged: (v) {
          prefs.mistakeHistory = v;
          prefs.save();
        },
      ),
      _Toggle(
        title: 'Show similar phrases',
        subtitle:
            'Find other verses that share three or more Arabic words with the verse you are reading.',
        value: prefs.similarPhrases,
        onChanged: (v) {
          prefs.similarPhrases = v;
          prefs.save();
        },
      ),
    ]);
  }
}

class LanguageSettings extends StatelessWidget {
  const LanguageSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Language', [
      RadioGroup<String>(
        groupValue: prefs.language,
        onChanged: (v) {
          prefs.language = v!;
          prefs.save();
        },
        child: Column(
          children: [
            for (final language in _languages)
              RadioListTile<String>(title: Text(language), value: language),
          ],
        ),
      ),
      if (prefs.language != 'English')
        const Padding(
          padding: EdgeInsets.all(16),
          child: Text(
              'Your language preference is saved. Interface translations are not available yet.'),
        ),
    ]);
  }
}

class ThemeSettings extends StatelessWidget {
  const ThemeSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Theme', [
      RadioGroup<AppTheme>(
        groupValue: prefs.theme,
        onChanged: (v) {
          prefs.theme = v!;
          prefs.save();
        },
        child: Column(
          children: [
            for (final (label, value) in [
              ('Auto (Light/Dark)', AppTheme.auto),
              ('Light', AppTheme.light),
              ('Dark', AppTheme.dark),
            ])
              RadioListTile<AppTheme>(title: Text(label), value: value),
          ],
        ),
      ),
    ]);
  }
}

class RemindersSettings extends StatelessWidget {
  const RemindersSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Reminders', [
      _Toggle(
        title: 'Streak Reminder',
        value: prefs.streakReminder,
        onChanged: (v) {
          prefs.streakReminder = v;
          prefs.save();
        },
      ),
      const Padding(
        padding: EdgeInsets.all(16),
        child: Text(
            'Your preference is saved here. System notifications are not connected in this build.'),
      ),
    ]);
  }
}

class MistakeSettings extends StatelessWidget {
  const MistakeSettings({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  Widget build(BuildContext context) {
    return _scaffold('Mistake Feedback', [
      _Toggle(
        title: 'Play a sound',
        subtitle:
            'Play a sound when a finished phrase provides enough evidence that a word needs repeating.',
        value: prefs.mistakeSound,
        onChanged: (v) {
          prefs.mistakeSound = v;
          prefs.save();
        },
      ),
      ListTile(
        leading: const Icon(Icons.play_arrow),
        title: const Text('Preview'),
        onTap: () => SystemSound.play(SystemSoundType.alert),
      ),
      _Toggle(
        title: 'Vibrate my device',
        subtitle:
            'Vibrate when a word needs repeating, if your device supports vibration.',
        value: prefs.mistakeVibrate,
        onChanged: (v) {
          prefs.mistakeVibrate = v;
          prefs.save();
          if (v) HapticFeedback.mediumImpact();
        },
      ),
    ]);
  }
}

/// Translation/tafsir catalog picker — the mobile counterpart of the web
/// settings' DownloadList. Entries are grouped by language; tapping a row
/// selects the id in prefs and (for translations) downloads the file so it
/// works offline. Tafsir chapters download lazily when opened.
class ResourcePicker extends StatefulWidget {
  const ResourcePicker(
      {super.key, required this.prefs, required this.tafsir, this.resources});

  final AppPrefs prefs;
  final bool tafsir;
  final QuranResources? resources;

  @override
  State<ResourcePicker> createState() => _ResourcePickerState();
}

class _ResourcePickerState extends State<ResourcePicker> {
  QuranResources get _resources =>
      widget.resources ?? QuranResources.instance;

  bool get _tafsir => widget.tafsir;

  Future<List<dynamic>> _catalog() => _tafsir
      ? _resources.tafsirCatalog()
      : _resources.translationCatalog();

  String _idOf(dynamic entry) => _tafsir
      ? (entry as TafsirEntry).id
      : (entry as TranslationEntry).id;

  String _nameOf(dynamic entry) => _tafsir
      ? (entry as TafsirEntry).name
      : (entry as TranslationEntry).name;

  String _languageNameOf(dynamic entry) => _tafsir
      ? (entry as TafsirEntry).languageName
      : (entry as TranslationEntry).languageName;

  String _selectedId() =>
      _tafsir ? widget.prefs.tafsirId : widget.prefs.translationId;

  void _select(String id) {
    if (_tafsir) {
      widget.prefs.tafsirId = id;
    } else {
      widget.prefs.translationId = id;
      // Fetch in the background so the translation is cached offline.
      _resources.downloadTranslation(id).then((_) {
        if (mounted) setState(() {});
      });
    }
    widget.prefs.save();
    setState(() {});
  }

  Widget _downloadIcon(dynamic entry) {
    final path = _tafsir
        ? null
        : QuranResources.translationPath((entry as TranslationEntry).id);
    if (path == null) {
      return const Icon(Icons.cloud_download_outlined, size: 20);
    }
    return FutureBuilder<bool>(
      future: _resources.isDownloaded(path),
      builder: (context, snapshot) {
        if (snapshot.data == true) {
          return IconButton(
            icon: const Icon(Icons.delete_outline, size: 20),
            tooltip: 'Delete download',
            onPressed: () async {
              await _resources.remove(path);
              if (mounted) setState(() {});
            },
          );
        }
        return IconButton(
          icon: const Icon(Icons.download_outlined, size: 20),
          tooltip: 'Download',
          onPressed: () => _resources.downloadTranslation(
              (entry as TranslationEntry).id).then((_) {
            if (mounted) setState(() {});
          }),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_tafsir ? 'Tafsir' : 'Translations')),
      body: FutureBuilder<List<dynamic>>(
        future: _catalog(),
        builder: (context, snapshot) {
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final entries = snapshot.data!;
          if (entries.isEmpty) {
            return const Padding(
              padding: EdgeInsets.all(20),
              child: Text(
                  'The catalog could not be loaded. Start the web dev server or set QURAN_RESOURCES_URL.'),
            );
          }
          final groups = <String, List<dynamic>>{};
          for (final entry in entries) {
            groups.putIfAbsent(_languageNameOf(entry), () => []).add(entry);
          }
          return ListView(
            children: [
              RadioGroup<String>(
                groupValue: _selectedId(),
                onChanged: (id) => _select(id!),
                child: Column(
                  children: [
                    if (!_tafsir)
                      const RadioListTile<String>(
                        value: 'quran-en',
                        title: Text(
                            'Umm Muhammad, Saheeh International'),
                        subtitle: Text('Included'),
                      ),
                    for (final group in groups.entries)
                      ExpansionTile(
                        title: Text('${group.key} (${group.value.length})'),
                        initiallyExpanded: group.key == 'English' ||
                            group.key == 'العربية',
                        children: [
                          for (final entry in group.value)
                            RadioListTile<String>(
                              value: _idOf(entry),
                              title: Text(_nameOf(entry)),
                              secondary: _downloadIcon(entry),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}
