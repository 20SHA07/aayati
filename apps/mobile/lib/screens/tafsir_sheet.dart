// Per-verse tafsir view — the mobile counterpart of the web reader's
// TafsirSheet. Downloads tafsir chapters on demand through QuranResources;
// the selected tafsir id persists in AppPrefs.tafsirId.
import 'package:flutter/material.dart';

import '../prefs.dart';
import '../resources/quran_resources.dart';

class TafsirSheet extends StatefulWidget {
  const TafsirSheet({
    super.key,
    required this.prefs,
    required this.chapterId,
    required this.verseId,
    this.resources,
  });

  final AppPrefs prefs;
  final int chapterId;
  final int verseId;
  final QuranResources? resources;

  @override
  State<TafsirSheet> createState() => _TafsirSheetState();
}

class _TafsirSheetState extends State<TafsirSheet> {
  QuranResources get _resources =>
      widget.resources ?? QuranResources.instance;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar:
          AppBar(title: Text('Tafsir ${widget.chapterId}:${widget.verseId}')),
      body: FutureBuilder<List<TafsirEntry>>(
        future: _resources.tafsirCatalog(),
        builder: (context, snapshot) {
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final catalog = snapshot.data!;
          if (catalog.isEmpty) {
            return const Padding(
              padding: EdgeInsets.all(20),
              child: Text(
                  'The tafsir catalog could not be loaded. Start the web dev server or set QURAN_RESOURCES_URL.'),
            );
          }
          final selected = catalog
              .where((t) => t.id == widget.prefs.tafsirId)
              .firstOrNull;
          final tafsir = selected ?? catalog.first;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              DropdownButtonFormField<String>(
                initialValue: tafsir.id,
                decoration: const InputDecoration(labelText: 'Tafsir'),
                items: [
                  for (final entry in catalog)
                    DropdownMenuItem(
                        value: entry.id,
                        child: Text(
                            '${entry.name} — ${entry.languageName}')),
                ],
                onChanged: (id) {
                  if (id == null) return;
                  widget.prefs.tafsirId = id;
                  widget.prefs.save();
                  setState(() {});
                },
              ),
              const SizedBox(height: 16),
              FutureBuilder<List<String>?>(
                key: ValueKey(tafsir.id),
                future:
                    _resources.tafsirChapter(tafsir.id, widget.chapterId),
                builder: (context, tafsirSnapshot) {
                  if (!tafsirSnapshot.hasData) {
                    return const Center(
                        child: Padding(
                      padding: EdgeInsets.all(24),
                      child: CircularProgressIndicator(),
                    ));
                  }
                  final ayahs = tafsirSnapshot.data;
                  if (ayahs == null ||
                      widget.verseId < 1 ||
                      widget.verseId > ayahs.length) {
                    return const Text(
                        'This tafsir is not available offline yet — connect to the web dev server once to download it.');
                  }
                  final rtl =
                      tafsir.language == 'ar' || tafsir.language == 'ur';
                  return SelectableText(
                    stripHtml(ayahs[widget.verseId - 1]),
                    textDirection:
                        rtl ? TextDirection.rtl : TextDirection.ltr,
                    style: Theme.of(context)
                        .textTheme
                        .bodyMedium
                        ?.copyWith(height: 1.6),
                  );
                },
              ),
            ],
          );
        },
      ),
    );
  }
}
