import 'package:flutter/cupertino.dart' show CupertinoScrollBehavior;
import 'package:flutter/material.dart';
import 'package:recitation_core/recitation_core.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import 'goals/goals_store.dart';
import 'memorization/memorization_store.dart';
import 'prefs.dart';
import 'screens/activity_screen.dart';
import 'screens/goals_screen.dart';
import 'screens/home_screen.dart';
import 'screens/memorization_screen.dart';
import 'screens/reader_screen.dart';
import 'screens/sessions_screen.dart';
import 'screens/settings_screen.dart';
import 'review/review_screen.dart';
import 'sessions/session_store.dart';
import 'stores/manual_sessions.dart';
import 'theme.dart';
import 'ui/routes.dart';
import 'widgets/tab_bar.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  // The screen stays on while the app is in front; the system takes over again
  // once it is in the background.
  WakelockPlus.enable().catchError((_) {});
  runApp(const HifzApp());
}

/// App root: loads the unified preferences (prefs.json) once, applies the
/// theme choice app-wide, then hands off to the tab shell.
class HifzApp extends StatefulWidget {
  const HifzApp({super.key});

  @override
  State<HifzApp> createState() => _HifzAppState();
}

class _HifzAppState extends State<HifzApp> {
  AppPrefs? _prefs;

  @override
  void initState() {
    super.initState();
    AppPrefs.open().then((prefs) => setState(() => _prefs = prefs));
  }

  @override
  Widget build(BuildContext context) {
    final prefs = _prefs;
    if (prefs == null) {
      return MaterialApp(
        theme: HifzTheme.light(),
        darkTheme: HifzTheme.dark(),
        home: const Scaffold(body: Center(child: _BrandMark())),
      );
    }
    return ListenableBuilder(
      listenable: prefs,
      builder: (context, _) => MaterialApp(
        title: 'Aayati',
        theme: HifzTheme.light(),
        darkTheme: HifzTheme.dark(),
        scrollBehavior: const CupertinoScrollBehavior(),
        themeMode: switch (prefs.theme) {
          AppTheme.light => ThemeMode.light,
          AppTheme.dark => ThemeMode.dark,
          AppTheme.auto => ThemeMode.system,
        },
        home: HomeShell(prefs: prefs),
      ),
    );
  }
}

/// Bottom-tab shell — Home / Plan / Memorize / Activity, plus a centred
/// Quran action that opens the reader. Sessions stays reachable from
/// Activity. (Community intentionally omitted: no backend.) The reader opens
/// as a pushed full-screen route from any tab, so its session state is alive
/// for exactly the lifetime of that route.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.prefs});

  final AppPrefs prefs;

  @override
  State<HomeShell> createState() => HomeShellState();
}

class HomeShellState extends State<HomeShell> {
  int _tab = 0;
  SessionStore? _sessions;
  GoalsStore? _goals;
  ManualSessionStore? _manual;
  MemorizationStore? _memorization;

  @override
  void initState() {
    super.initState();
    _openStores();
  }

  Future<void> _openStores() async {
    final sessions = await SessionStore.open();
    final goals = await GoalsStore.open();
    final manual = await ManualSessionStore.open();
    final memorization = await MemorizationStore.open();
    if (mounted) {
      setState(() {
        _sessions = sessions;
        _goals = goals;
        _manual = manual;
        _memorization = memorization;
      });
    }
  }

  /// Pushes the reader full-screen. [resume] continues a saved session at its
  /// exact open word; [reviewWordKey] anchors a fresh session at a review
  /// word (locator off); [practiceRange] arms a fixed-range practice run.
  void openReader(
      {Json? resume,
      String? reviewWordKey,
      Json? practiceRange,
      bool practiceTest = false}) {
    pushRoute(
      context,
      (_) => ReaderScreen(
          prefs: widget.prefs,
          resume: resume,
          reviewWordKey: reviewWordKey,
          practiceRange: practiceRange,
          practiceTest: practiceTest),
    );
  }

  /// "Play from this word" / Listen quick actions — the reader's practice
  /// sheet handles listening; from a tab we open the reader at the ayah.
  void openReaderAt(int chapter, int verse) =>
      openReader(reviewWordKey: '$chapter:$verse:1');

  @override
  Widget build(BuildContext context) {
    final sessions = _sessions;
    final goals = _goals;
    final manual = _manual;
    final memorization = _memorization;
    if (sessions == null ||
        goals == null ||
        manual == null ||
        memorization == null) {
      return const Scaffold(body: Center(child: _BrandMark()));
    }
    final pages = <Widget>[
      HomeScreen(
        sessions: sessions,
        goals: goals,
        manualSessions: manual,
        memorization: memorization,
        onRecite: openReader,
        onListen: () => openReaderAt(1, 1),
        onOpenReview: () => _openReview(context),
        onToggleTheme: () {
          final dark = Theme.of(context).brightness == Brightness.dark;
          widget.prefs.theme = dark ? AppTheme.light : AppTheme.dark;
          widget.prefs.save();
        },
        onOpenSettings: () => pushRoute(
            context, (_) => SettingsScreen(prefs: widget.prefs)),
        onResumeSession: (session) => openReader(resume: session),
        onReaderAt: openReaderAt,
        onTabChange: (tab) => setState(() => _tab = tab),
      ),
      GoalsScreen(goals: goals, sessions: sessions),
      MemorizationScreen(
          sessions: sessions,
          manualSessions: manual,
          memorization: memorization,
          onOpenReview: () => _openReview(context)),
      ActivityScreen(
          sessions: sessions,
          manualSessions: manual,
          onOpenSession: (session) => openReader(resume: session),
          onReaderAt: openReaderAt,
          onOpenSessions: () => pushRoute(
              context,
              (_) => SessionsScreen(
                  store: sessions,
                  onResume: (session) => openReader(resume: session),
                  onPracticeWord: (key) =>
                      openReader(reviewWordKey: key)))),
    ];
    return Scaffold(
      // The tabs have no app bar, so keep them clear of the status bar.
      body: SafeArea(
          bottom: false, child: IndexedStack(index: _tab, children: pages)),
      bottomNavigationBar: HifzTabBar(
        tab: _tab,
        onTab: (tab) => setState(() => _tab = tab),
        onOpenReader: openReader,
      ),
    );
  }

  /// Review queue quick action from Home/Memorization: opens the review
  /// screen, then forwards a "Practice here" request to the reader.
  Future<void> _openReview(BuildContext context) async {
    final sessions = _sessions;
    if (sessions == null) return;
    final request = await pushRoute<ReviewPracticeRequest>(
        context, (_) => ReviewScreen(store: sessions));
    if (request != null) openReader(reviewWordKey: request.wordKey);
  }
}

/// Brand mark shown while prefs/stores load: gold 8-point star over the
/// wordmark, on the surface colour.
class _BrandMark extends StatelessWidget {
  const _BrandMark();

  @override
  Widget build(BuildContext context) {
    final hifz = Theme.of(context).extension<HifzColors>()!;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.graphic_eq, color: hifz.gold, size: 40),
        const SizedBox(height: 10),
        Text('Aayati', style: hifzDisplay(context, 28)),
      ],
    );
  }
}
