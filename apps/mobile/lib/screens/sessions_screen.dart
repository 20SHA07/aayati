// Saved recitation sessions + progress header — the mobile counterpart of the
// web's session list. All data comes from the shared RecitationSessionStore /
// progress derivation in recitation_core (no cloud, one JSON file per record).
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';

import '../review/review_screen.dart';
import '../sessions/session_store.dart';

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
                _SessionTile(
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
            ],
          );
        },
      ),
    );
  }

  void _deleteWithUndo(BuildContext context, Map<String, dynamic> session) {
    final id = session['id'] as String;
    if (!store.removeSession(id)) return;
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
    return Card(
      margin: const EdgeInsets.all(12),
      child: Padding(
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
    return ListTile(
      title: Text(
          '${session['startWordKey']} → ${session['resumeWordKey'] ?? '—'}'),
      subtitle: Text(
          '${formatDate(session['startedAt'])} · '
          '${stats['confirmedWords'] ?? 0} words · '
          '${((session['durationSeconds'] as num?) ?? 0) ~/ 60} min · '
          '$status${memorization == 'visible' ? '' : ' · $memorization'}'),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextButton(onPressed: onResume, child: const Text('Resume')),
          IconButton(
            icon: const Icon(Icons.delete_outline),
            tooltip: 'Delete session',
            onPressed: onDelete,
          ),
        ],
      ),
    );
  }
}
