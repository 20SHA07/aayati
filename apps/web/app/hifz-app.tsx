'use client';

import { useEffect, useRef, useState } from 'react';
import { useKeepAwake } from './use-keep-awake';
import { BookOpen, Brain, CalendarCheck, ChartNoAxesCombined, ChevronRight, House, Settings, UserCircle2 } from 'lucide-react';
import type { HomeTab, ManualSession, Page, Preferences, SettingKey } from './app-model';
import { defaultPreferences } from './app-model';
import { GoalEditorPage, HomePages, MemorizationDetailPage, NewGoalPage } from './home-pages';
import type { SavedGoal } from './home-pages';
import { ReaderPage } from './reader';
import { ReviewPage, SessionDetailPage } from './session-pages';
import { parseWordKey } from './recitation-sessions';
import { AccountPage, AddSessionSheet, SettingDetailPage, SettingsHubPage, StreakSheet } from './settings-pages';
import { BrandMark, Toast } from './ui';

type WebDestination = HomeTab | 'reader' | 'settings' | 'account';
const webSections = [
  { name: 'Home', icon: House }, { name: 'Plan', icon: CalendarCheck },
  { name: 'Memorize', icon: Brain }, { name: 'Activity', icon: ChartNoAxesCombined },
] as const;

function WebNavigation({ current, onOpen, blocked }: { current: WebDestination; onOpen: (destination: WebDestination) => void; blocked: boolean }) {
  return <aside className="web-sidebar" inert={blocked}>
    <button className="web-brand" type="button" onClick={() => onOpen('Home')} aria-label="Aayati home"><BrandMark /><span>Aayati</span></button>
    <button className={`web-reader-link ${current === 'reader' ? 'active' : ''}`} aria-current={current === 'reader' ? 'page' : undefined} type="button" onClick={() => onOpen('reader')}><BookOpen size={23} /><span>Open Quran</span><ChevronRight size={18} /></button>
    <nav aria-label="Workspace navigation">{webSections.map(({ name, icon: Icon }) => <button key={name} type="button" className={current === name ? 'active' : ''} aria-current={current === name ? 'page' : undefined} onClick={() => onOpen(name)}><Icon size={21} /><span>{name}</span></button>)}</nav>
    <div className="web-sidebar-footer"><button type="button" className={`web-settings-link ${current === 'settings' ? 'active' : ''}`} aria-current={current === 'settings' ? 'page' : undefined} onClick={() => onOpen('settings')}><Settings size={21} /><span>Settings</span></button><button type="button" className={`web-profile ${current === 'account' ? 'active' : ''}`} aria-current={current === 'account' ? 'page' : undefined} onClick={() => onOpen('account')}><UserCircle2 size={33} /><span><b>My account</b><small>On this device</small></span><ChevronRight size={17} /></button></div>
  </aside>;
}

const mobileTabs = [
  { name: 'Home' as const, icon: House }, { name: 'Plan' as const, icon: CalendarCheck },
  null,
  { name: 'Memorize' as const, icon: Brain }, { name: 'Activity' as const, icon: ChartNoAxesCombined },
];

function HomeTabBar({ current, onOpen }: { current: HomeTab; onOpen: (destination: WebDestination) => void }) {
  const bar = useRef<HTMLElement>(null);
  const tabs = mobileTabs.filter((tab): tab is NonNullable<typeof tab> => tab !== null);
  return <nav ref={bar} className="home-tabbar" aria-label="Main sections" role="tablist">
    {mobileTabs.map((tab) => tab === null
      ? <button key="quran" className="tabbar-reader" type="button" role="tab" aria-selected={false} aria-label="Open Quran reader" tabIndex={-1} onClick={() => onOpen('reader')}><BookOpen size={26} /></button>
      : <button className={current === tab.name ? 'active' : ''} key={tab.name} role="tab" aria-selected={current === tab.name} aria-controls="home-tab-panel" tabIndex={current === tab.name ? 0 : -1} onKeyDown={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const next = tabs[(tabs.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]; onOpen(next.name); Array.from(bar.current?.querySelectorAll<HTMLElement>('button') || [])[mobileTabs.indexOf(next)]?.focus(); } }} onClick={() => onOpen(tab.name)} type="button"><tab.icon size={22} /><span>{tab.name}</span></button>)}
  </nav>;
}

function Splash({ leaving = false }: { leaving?: boolean }) {
  return <div className={`launch-splash splash-overlay girih-wash ${leaving ? 'leaving' : ''}`} aria-hidden={leaving}><div className="basmala-logo" role="img" aria-label="Bismillah ir-Rahman ir-Rahim" /><div className="splash-brand"><BrandMark /><b>Aayati</b></div></div>;
}

export default function HifzApp() {
  useKeepAwake();
  const [showSplash, setShowSplash] = useState(true);
  const [splashGone, setSplashGone] = useState(false);
  const [pages, setPages] = useState<Page[]>([{ kind: 'home' }]);
  const [activeTab, setActiveTab] = useState<HomeTab>('Home');
  const [overlay, setOverlay] = useState<null | 'streak' | 'add-session'>(null);
  const [toast, setToast] = useState<{ text: string; leaving: boolean } | null>(null);
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [goals, setGoals] = useState<SavedGoal[]>([]);
  const [manualSessions, setManualSessions] = useState<ManualSession[]>([]);
  const [localDataError, setLocalDataError] = useState<string | null>(null);
  const unsavedDataKeys = useRef(new Set<string>());
  const [ready, setReady] = useState(false);
  const [systemDark, setSystemDark] = useState(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastLeaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabScroll = useRef<Partial<Record<HomeTab, number>>>({});
  const activeTabRef = useRef(activeTab);
  const routeElements = useRef<Array<HTMLDivElement | null>>([]);
  const returnFocus = useRef<Array<HTMLElement | null>>([]);
  const pendingFocus = useRef<{ index: number; trigger?: HTMLElement | null; resetScroll?: boolean } | null>(null);

  const push = (page: Page) => {
    returnFocus.current[pages.length] = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pendingFocus.current = { index: pages.length };
    setPages((stack) => [...stack, page]);
  };
  const back = () => {
    if (pages.length <= 1) return;
    pendingFocus.current = { index: pages.length - 2, trigger: returnFocus.current[pages.length - 1] };
    setPages((stack) => stack.slice(0, -1));
  };
  const notify = (message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    if (toastLeaveTimer.current) clearTimeout(toastLeaveTimer.current);
    setToast({ text: message, leaving: false });
    toastLeaveTimer.current = setTimeout(() => setToast((current) => current ? { ...current, leaving: true } : current), 3040);
    toastTimer.current = setTimeout(() => setToast(null), 3200);
  };
  const updatePreferences = (patch: Partial<Preferences>) => setPreferences((current) => ({ ...current, ...patch }));
  const openReaderAt = (chapterId: number, verseId = 1, recitePrompt = false) => push({ kind: 'reader', chapterId, verseId, recitePrompt });
  const openSession = (sessionId: string) => push({ kind: 'session-detail', sessionId });
  const resumeSession = (resumeSessionId: string) => push({ kind: 'reader', resumeSessionId });
  const openReview = () => push({ kind: 'review' });
  const practiceWord = (reviewWordKey: string) => {
    const word = parseWordKey(reviewWordKey);
    if (word) push({ kind: 'reader', chapterId: word.chapterId, verseId: word.verseId, reviewWordKey });
  };
  function saveLocalData(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      unsavedDataKeys.current.delete(key);
      if (!unsavedDataKeys.current.size) setLocalDataError(null);
      return true;
    }
    catch {
      unsavedDataKeys.current.add(key);
      setLocalDataError('These changes could not be saved on this device. Keep this page open, free up browser storage, then retry.');
      return false;
    }
  }
  function updateGoals(next: SavedGoal[]) { setGoals(next); return saveLocalData('hifz-goals-v1', next); }
  function updateManualSessions(next: ManualSession[]) { setManualSessions(next); return saveLocalData('hifz-sessions-v1', next); }
  const openSetting = (key: SettingKey) => push({ kind: 'setting', key });
  function openWebSection(destination: WebDestination) {
    if (destination === 'reader' || destination === 'settings' || destination === 'account') {
      if (pages.at(-1)?.kind === destination) return;
      returnFocus.current = [null, document.activeElement instanceof HTMLElement ? document.activeElement : null];
      pendingFocus.current = { index: 1, resetScroll: true };
      setPages([{ kind: 'home' }, { kind: destination }]);
    } else {
      pendingFocus.current = { index: 0 };
      returnFocus.current = [];
      setActiveTab(destination);
      setPages([{ kind: 'home' }]);
    }
    setOverlay(null);
  }

  // Restore each tab's scroll position on switch (saved by the listener below).
  useEffect(() => {
    activeTabRef.current = activeTab;
    const viewport = routeElements.current[0];
    if (viewport) viewport.scrollTop = tabScroll.current[activeTab] ?? 0;
  }, [activeTab]);

  useEffect(() => {
    const viewport = routeElements.current[0];
    if (!viewport) return;
    const save = () => { tabScroll.current[activeTabRef.current] = viewport.scrollTop; };
    viewport.addEventListener('scroll', save, { passive: true });
    return () => viewport.removeEventListener('scroll', save);
  }, []);

  useEffect(() => {
    const destination = pendingFocus.current;
    if (!destination || showSplash) return;
    pendingFocus.current = null;
    const frame = requestAnimationFrame(() => {
      const route = routeElements.current[destination.index];
      if (!route || route.hidden) return;
      if (destination.resetScroll) route.scrollTop = 0;
      const trigger = destination.trigger;
      if (trigger?.isConnected && route.contains(trigger) && trigger.getClientRects().length) {
        trigger.focus({ preventScroll: true });
        return;
      }
      const heading = Array.from(route.querySelectorAll<HTMLElement>('h1, [role="tab"][aria-selected="true"], main.reader-page')).find((element) => element.getClientRects().length > 0);
      const target = heading || route;
      if (heading?.matches('h1') && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pages, showSplash]);

  useEffect(() => {
    const timer = setTimeout(() => setShowSplash(false), 650);
    return () => { clearTimeout(timer); if (toastTimer.current) clearTimeout(toastTimer.current); if (toastLeaveTimer.current) clearTimeout(toastLeaveTimer.current); };
  }, []);
  // Fade the splash out over the live app instead of a hard swap.
  useEffect(() => {
    if (showSplash) return;
    const timer = setTimeout(() => setSplashGone(true), 260);
    return () => clearTimeout(timer);
  }, [showSplash]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const sync = () => setSystemDark(media.matches);
    const timer = setTimeout(() => {
      sync();
      try {
        const saved = JSON.parse(localStorage.getItem('hifz-preferences-v2') || 'null');
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
          const merged = { ...defaultPreferences, ...saved } as Preferences;
          if (!['Auto', 'Light', 'Dark'].includes(merged.theme)) merged.theme = defaultPreferences.theme;
          // Settings saved before stop-and-wait became the default kept "keep going" with no way to know
          // the default had changed. Move them once; a later choice in Settings or the start sheet sticks.
          if (saved.mistakeModeVersion !== defaultPreferences.mistakeModeVersion) {
            merged.followPastMistakes = false; merged.detectMistakes = true; merged.mistakeSound = true;
            merged.mistakeModeVersion = defaultPreferences.mistakeModeVersion;
          }
          // Light (cream) became the default. A saved 'Auto' was the old default, so move it once.
          if (saved.themeDefaultVersion !== defaultPreferences.themeDefaultVersion) {
            if (merged.theme === 'Auto') merged.theme = 'Light';
            merged.themeDefaultVersion = defaultPreferences.themeDefaultVersion;
          }
          // The word-by-word engine (letter by letter reveal) became the default. Turn it on once.
          if (saved.followDefaultVersion !== defaultPreferences.followDefaultVersion) {
            merged.followEngine = true;
            merged.followDefaultVersion = defaultPreferences.followDefaultVersion;
          }
          // The closer vowel check slows the engine and marked many correct words in fast recitation. Turn it off once.
          if (saved.vowelDefaultVersion !== defaultPreferences.vowelDefaultVersion) {
            merged.vowelCheck = false;
            merged.vowelDefaultVersion = defaultPreferences.vowelDefaultVersion;
          }
          setPreferences(merged);
        }
      } catch { /* A corrupt record must not prevent opening the app. */ }
      try {
        const saved = JSON.parse(localStorage.getItem('hifz-goals-v1') || '[]');
        if (Array.isArray(saved)) setGoals(saved.filter((goal) => goal && typeof goal.id === 'string' && typeof goal.name === 'string'));
      } catch { /* Browser storage is optional. */ }
      try {
        const saved = JSON.parse(localStorage.getItem('hifz-sessions-v1') || '[]');
        if (Array.isArray(saved)) setManualSessions(saved.filter((session) => session && typeof session.id === 'string' && Number.isFinite(session.duration)));
      } catch { /* Browser storage is optional. */ }
      setReady(true);
    }, 0);
    media.addEventListener('change', sync);
    return () => { clearTimeout(timer); media.removeEventListener('change', sync); };
  }, []);
  useEffect(() => { if (ready) { try { localStorage.setItem('hifz-preferences-v2', JSON.stringify(preferences)); } catch { /* Optional storage. */ } } }, [preferences, ready]);
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key && unsavedDataKeys.current.has(event.key)) return;
      try {
        if (event.key === 'hifz-sessions-v1') {
          const saved = JSON.parse(event.newValue || '[]');
          if (Array.isArray(saved)) setManualSessions(saved.filter((session) => session && typeof session.id === 'string' && Number.isFinite(session.duration)));
        } else if (event.key === 'hifz-goals-v1') {
          const saved = JSON.parse(event.newValue || '[]');
          if (Array.isArray(saved)) setGoals(saved.filter((goal) => goal && typeof goal.id === 'string' && typeof goal.name === 'string'));
        }
      } catch { /* Keep the current data if another tab writes a damaged record. */ }
    }
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);

  function completeGoal(goal: SavedGoal) {
    const saved = updateGoals([goal, ...goals]);
    pendingFocus.current = { index: 0 };
    returnFocus.current = [];
    setPages([{ kind: 'home' }]);
    setActiveTab('Plan');
    notify(saved ? 'Goal created' : 'Goal created for this visit · saving needs attention');
  }
  function addSession(duration: number, metadata?: Omit<ManualSession, 'id' | 'duration'>) {
    const session: ManualSession = {
      id: crypto.randomUUID(), duration,
      startVerse: metadata?.startVerse || '1:1', endVerse: metadata?.endVerse || '1:7',
      startedAt: metadata?.startedAt || new Date().toISOString(), memory: metadata?.memory ?? false,
    };
    const saved = updateManualSessions([session, ...manualSessions]);
    setOverlay(null);
    notify(saved ? `${duration}-minute session added to Activity` : 'Session added for this visit · saving needs attention');
  }
  function renderPage(current: Page, index: number) {
    if (current.kind === 'home') return <HomePages activeTab={activeTab} goals={goals} manualSessions={manualSessions} onSessionsChange={updateManualSessions} onGoalsChange={updateGoals} onSessionOpen={openSession} onResumeSession={resumeSession} onReview={openReview} onTabChange={setActiveTab} onSettings={() => push({ kind: 'settings' })} darkMode={theme === 'dark'} onToggleTheme={() => updatePreferences({ theme: theme === 'dark' ? 'Light' : 'Dark' })} onReader={() => push({ kind: 'reader' })} onReaderAt={openReaderAt} onPractice={() => push({ kind: 'reader', initialPracticeOpen: true })} onStreak={() => setOverlay('streak')} onReminders={() => openSetting('reminders')} onAddSession={() => setOverlay('add-session')} onNewGoal={() => push({ kind: 'new-goal' })} onMemorizationDetail={() => push({ kind: 'memorization-detail' })} onGoalEditor={(intent, origin) => push({ kind: 'goal-editor', intent, origin })} />;
    if (current.kind === 'new-goal') return <NewGoalPage onBack={back} onCustom={() => push({ kind: 'goal-editor', intent: 'review', origin: 'custom' })} />;
    if (current.kind === 'goal-editor') return <GoalEditorPage intent={current.intent} origin={current.origin} onBack={back} onCommit={completeGoal} />;
    if (current.kind === 'memorization-detail') return <MemorizationDetailPage onBack={back} manualSessions={manualSessions} onReview={openReview} />;
    if (current.kind === 'session-detail') return <SessionDetailPage sessionId={current.sessionId} onBack={back} onResume={resumeSession} onPractice={practiceWord} onReview={openReview} preferences={preferences} />;
    if (current.kind === 'review') return <ReviewPage onBack={back} onPractice={practiceWord} />;
    if (current.kind === 'account') return <AccountPage onBack={back} />;
    if (current.kind === 'settings') return <SettingsHubPage onAccount={() => push({ kind: 'account' })} onBack={back} onSetting={openSetting} onReader={() => { if (pages[index - 1]?.kind === 'reader') back(); else push({ kind: 'reader' }); }} />;
    if (current.kind === 'setting') return <SettingDetailPage settingKey={current.key} onBack={back} preferences={preferences} updatePreferences={updatePreferences} onSetting={openSetting} />;
    return <ReaderPage isActive={index === pages.length - 1} initialPracticeOpen={current.initialPracticeOpen} recitePrompt={current.recitePrompt} initialChapterId={current.chapterId} initialVerseId={current.verseId} resumeSessionId={current.resumeSessionId} reviewWordKey={current.reviewWordKey} onSessionSaved={openSession} onReview={openReview} preferences={preferences} updatePreferences={updatePreferences} onBack={back} onSettings={() => push({ kind: 'settings' })} />;
  }

  const theme = preferences.theme === 'Auto' ? (systemDark ? 'dark' : 'light') : preferences.theme.toLowerCase();
  const currentPage = pages.at(-1)!;
  const webDestination: WebDestination = currentPage.kind === 'reader' ? 'reader' : currentPage.kind === 'settings' || currentPage.kind === 'setting' ? 'settings' : currentPage.kind === 'account' ? 'account' : currentPage.kind === 'memorization-detail' || currentPage.kind === 'review' ? 'Memorize' : currentPage.kind === 'session-detail' ? 'Activity' : currentPage.kind === 'new-goal' || currentPage.kind === 'goal-editor' ? 'Plan' : activeTab;
  return <div className="app-canvas"><div className={`app-root theme-${theme} ${currentPage.kind === 'reader' ? 'reader-active' : ''}`}>
    <WebNavigation current={webDestination} onOpen={openWebSection} blocked={overlay !== null} />
    <div className="app-stage">
    {pages.map((page, index) => <div className={`route-viewport route-${page.kind}`} key={`${index}-${page.kind}`} ref={(element) => { routeElements.current[index] = element; }} tabIndex={-1} hidden={index !== pages.length - 1}>{renderPage(page, index)}</div>)}
    {currentPage.kind === 'home' ? <HomeTabBar current={activeTab} onOpen={openWebSection} /> : null}
    {overlay === 'streak' ? <StreakSheet manualSessions={manualSessions} onClose={() => setOverlay(null)} /> : null}
    {overlay === 'add-session' ? <AddSessionSheet onClose={() => setOverlay(null)} onConfirm={addSession} /> : null}
    {toast ? <Toast leaving={toast.leaving}>{toast.text}</Toast> : null}
    {localDataError ? <div className="local-data-warning" role="alert"><span>{localDataError}</span><button type="button" onClick={() => { const savedGoals = saveLocalData('hifz-goals-v1', goals); const savedSessions = saveLocalData('hifz-sessions-v1', manualSessions); if (!savedGoals || !savedSessions) setLocalDataError('Changes are still only available during this visit. Free up browser storage and retry.'); }}>Retry saving</button></div> : null}
    </div>
    {!splashGone ? <Splash leaving={!showSplash} /> : null}
  </div></div>;
}

