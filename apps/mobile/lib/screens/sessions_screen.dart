// Saved recitation sessions + progress header — the mobile counterpart of the
// web's session list. All data comes from the shared RecitationSessionStore /
// progress derivation in recitation_core (no cloud, one JSON file per record).
// Session audio (opt-in) plays through just_audio from the local WAV files
// written by SessionRecordingStore.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:just_audio/just_audio.dart';
import 'package:recitation_core/recitation_core.dart';

import '../recitation/session_recording.dart';
import '../review/review_screen.dart';
import '../sessions/session_store.dart';
import '../ui/primitives.dart';

class SessionsScreen extends StatelessWidget {
  const SessionsScreen(
      {super.key, required this.store, this.onResume, this.onPracticeWord});

  final SessionStore store;

  /// In the tab shell these route into the pushed reader; when the screen is
  /// pushed by the reader itself they are null and the results are popped.
  final void Function(Json session)? onResume;
  final void Function(String wordKey)? onPracticeWord;

  Future<void> _openReview(BuildContext context) async {
    // "Practice here" comes back as a ReviewPracticeRequest — forward it to
    // the reader, which anchors a fresh session at that word.
    final request = await Navigator.of(context).push<ReviewPracticeRequest>(
        MaterialPageRoute(builder: (_) => ReviewScreen(store: store)));
    if (request == null || !context.mounted) return;
    if (onPracticeWord != null) {
      onPracticeWord!(request.wordKey);
    } else {
      Navigator.of(context).pop(request);
    }
  }

  String _formatDate(String? iso) {
    final date = iso == null ? null : DateTime.tryParse(iso)?.toLocal();
    if (date == null) return '—';
    return '${date.year}-${_pad(date.month)}-${_pad(date.day)} '
        '${_pad(date.hour)}:${_pad(date.minute)}';
  }

  static String _pad(int value) => value.toString().padLeft(2, '0');

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Sessions'),
        actions: [
          IconButton(
            tooltip: 'Words to review',
            icon: const Icon(Icons.rate_review_outlined),
            onPressed: () => _openReview(context),
          ),
        ],
      ),
      body: ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          final snapshot = store.snapshot;
          final stats = store.progressStats();
          return ListView(
            children: [
              _ProgressHeader(stats: stats),
              if (snapshot.storageError != null)
                Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  child: Text(snapshot.storageError!,
                      style: TextStyle(
                          color: Theme.of(context).colorScheme.error)),
                ),
              if (snapshot.sessions.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(
                      child: Text(
                          'No sessions yet — start a recitation from the reader.')),
                ),
              for (final session in snapshot.sessions)
                Card(
                  margin:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                  clipBehavior: Clip.antiAlias,
                  child: _SessionTile(
                  session: session,
                  formatDate: _formatDate,
                  onResume: () {
                    if (onResume != null) {
                      onResume!(session);
                    } else {
                      Navigator.of(context)
                          .pop<Map<String, dynamic>>(session);
                    }
                  },
                  onDelete: () => _deleteWithUndo(context, session),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }

  void _deleteWithUndo(BuildContext context, Map<String, dynamic> session) {
    final id = session['id'] as String;
    if (!store.removeSession(id)) return;
    // The session record can be restored by Undo; its audio cannot — the
    // recordings are bound to the session and leave with it.
    unawaited(SessionRecordingStore.open()
        .then((store) => store.deleteSession(id)));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text('Session deleted'),
        action: SnackBarAction(
          label: 'Undo',
          onPressed: () => store.undoRemove(session),
        ),
      ),
    );
  }
}

class _ProgressHeader extends StatelessWidget {
  const _ProgressHeader({required this.stats});

  final Map<String, dynamic> stats;

  @override
  Widget build(BuildContext context) {
    final todayMinutes = ((stats['todayDurationSeconds'] as num?) ?? 0) / 60;
    return Padding(
      padding: const EdgeInsets.all(12),
      child: FramedCard(
        child: _ProgressStats(todayMinutes: todayMinutes, stats: stats),
      ),
    );
  }
}

class _ProgressStats extends StatelessWidget {
  const _ProgressStats({required this.todayMinutes, required this.stats});

  final double todayMinutes;
  final Map<String, dynamic> stats;

  @override
  Widget build(BuildContext context) {
    return Padding(
        padding: const EdgeInsets.symmetric(vertical: 14),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: [
            _stat(context, '${stats['currentStreak'] ?? 0}', 'day streak'),
            _stat(context, todayMinutes.toStringAsFixed(0), 'min today'),
            _stat(context, '${stats['todayConfirmedWords'] ?? 0}',
                'words today'),
            _stat(context, '${stats['confirmedWords'] ?? 0}',
                'unique words'),
          ],
        ),
    );
  }

  Widget _stat(BuildContext context, String value, String label) {
    return Column(
      children: [
        Text(value, style: Theme.of(context).textTheme.titleLarge),
        Text(label, style: Theme.of(context).textTheme.bodySmall),
      ],
    );
  }
}

class _SessionTile extends StatelessWidget {
  const _SessionTile({
    required this.session,
    required this.formatDate,
    required this.onResume,
    required this.onDelete,
  });

  final Map<String, dynamic> session;
  final String Function(String?) formatDate;
  final VoidCallback onResume;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final stats = getSessionStats(session);
    final status = session['status'] as String? ?? '';
    final memorization = getSessionPracticeMode(session);
    return ExpansionTile(
      title: Text(
          '${session['startWordKey']} → ${session['resumeWordKey'] ?? '—'}'),
      subtitle: Text(
          '${formatDate(session['startedAt'])} · '
          '${stats['confirmedWords'] ?? 0} words · '
          '${((session['durationSeconds'] as num?) ?? 0) ~/ 60} min · '
          '$status${memorization == 'visible' ? '' : ' · $memorization'}'),
      // Header tap expands to recordings; the actions stay one tap away.
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextButton(onPressed: onResume, child: const Text('Resume')),
          IconButton(
            icon: const Icon(Icons.delete_outline),
            tooltip: 'Delete session',
            onPressed: onDelete,
          ),
          const Icon(Icons.expand_more),
        ],
      ),
      children: [
        _SessionRecordings(sessionId: session['id'] as String),
      ],
    );
  }
}

/// Local audio saved while "Save recitation audio" was on. One clip per
/// microphone activation; flag chips seek to the moment a word was flagged.
class _SessionRecordings extends StatefulWidget {
  const _SessionRecordings({required this.sessionId});

  final String sessionId;

  @override
  State<_SessionRecordings> createState() => _SessionRecordingsState();
}

class _SessionRecordingsState extends State<_SessionRecordings> {
  final AudioPlayer _player = AudioPlayer();
  List<SessionRecordingInfo>? _items;
  String? _playingId;
  StreamSubscription<PlayerState>? _sub;

  @override
  void initState() {
    super.initState();
    SessionRecordingStore.open()
        .then((store) => store.forSession(widget.sessionId))
        .then((items) {
      if (mounted) setState(() => _items = items);
    });
    _sub = _player.playerStateStream.listen((state) {
      if (state.processingState == ProcessingState.completed && mounted) {
        setState(() => _playingId = null);
      }
    });
  }

  @override
  void dispose() {
    _sub?.cancel();
    _player.dispose();
    super.dispose();
  }

  Future<void> _play(SessionRecordingInfo info, [double? atSeconds]) async {
    try {
      if (_playingId == info.segmentId && atSeconds == null) {
        await _player.stop();
        setState(() => _playingId = null);
        return;
      }
      await _player.stop();
      await _player.setFilePath(info.path);
      if (atSeconds != null) {
        await _player
            .seek(Duration(milliseconds: (atSeconds * 1000).round()));
      }
      if (!mounted) return;
      setState(() => _playingId = info.segmentId);
      await _player.play();
    } catch (_) {
      if (mounted) setState(() => _playingId = null);
    }
  }

  static String _clock(double seconds) {
    final total = seconds.floor();
    return '${total ~/ 60}:${(total % 60).toString().padLeft(2, '0')}';
  }

  static String _flagLabel(Json flag) {
    final key = flag['wordKey'];
    final word = key is String ? parseWordKey(key) : null;
    final at = (flag['atSeconds'] as num?)?.toDouble() ?? 0;
    final place = word == null
        ? 'Flagged word'
        : 'Surah ${word.chapterId} · verse ${word.verseId} · word ${word.position}';
    return '$place · ${_clock(at)}';
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    if (items == null) {
      return const Padding(
        padding: EdgeInsets.all(8),
        child: Center(
            child: SizedBox(
                width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))),
      );
    }
    if (items.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < items.length; i++)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    IconButton(
                      tooltip: _playingId == items[i].segmentId
                          ? 'Stop'
                          : 'Play recording',
                      icon: Icon(_playingId == items[i].segmentId
                          ? Icons.stop_circle_outlined
                          : Icons.play_circle_outline),
                      onPressed: () => _play(items[i]),
                    ),
                    Expanded(
                      child: Text(
                          'Recording ${i + 1} · ${_clock(items[i].seconds)}'),
                    ),
                  ],
                ),
                if (items[i].flags.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(left: 16, bottom: 6),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: [
                        for (final flag in items[i].flags)
                          ActionChip(
                            avatar: const Icon(Icons.flag_outlined, size: 14),
                            label: Text(_flagLabel(flag),
                                style: const TextStyle(fontSize: 11)),
                            onPressed: () => _play(
                                items[i],
                                (flag['atSeconds'] as num?)?.toDouble()),
                          ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}
