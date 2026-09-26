'use client';

import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { HomeTab, Page, Preferences, SettingKey } from './app-model';
import { defaultPreferences } from './app-model';
import { GoalEditorPage, HomePages, MemorizationDetailPage, NewGoalPage } from './home-pages';
import type { SavedGoal } from './home-pages';
import { ReaderPage } from './reader';
import { AccountPage, AddSessionSheet, PremiumPage, SettingDetailPage, SettingsHubPage, StreakSheet } from './settings-pages';
import { BrandMark, Toast } from './ui';

function Splash() {
  return <div className="launch-splash"><div className="basmala-logo" dir="rtl">بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ</div><div className="splash-brand"><BrandMark /><b>HIFZ</b></div></div>;
}

export default function HifzApp() {
  const [showSplash, setShowSplash] = useState(true);
  const [pages, setPages] = useState<Page[]>([{ kind: 'home' }]);
  const [activeTab, setActiveTab] = useState<HomeTab>('Dashboard');
  const [overlay, setOverlay] = useState<null | 'streak' | 'add-session'>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [goals, setGoals] = useState<SavedGoal[]>([]);
  const [goalsReady, setGoalsReady] = useState(false);

  const current = pages[pages.length - 1];
  const push = (page: Page) => setPages((stack) => [...stack, page]);
  const back = () => setPages((stack) => stack.length > 1 ? stack.slice(0, -1) : stack);
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(null), 1900); };
  const updatePreferences = (patch: Partial<Preferences>) => setPreferences((currentPreferences) => ({ ...currentPreferences, ...patch }));

  useEffect(() => { const timer = window.setTimeout(() => setShowSplash(false), 1150); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { const timer = window.setTimeout(() => { try { const saved = window.localStorage.getItem('hifz-preferences-v2'); if (saved) setPreferences({ ...defaultPreferences, ...JSON.parse(saved) as Partial<Preferences> }); } catch { /* local storage is optional */ } finally { setPreferencesReady(true); } }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (!preferencesReady) return; try { window.localStorage.setItem('hifz-preferences-v2', JSON.stringify(preferences)); } catch { /* local storage is optional */ } }, [preferences, preferencesReady]);
  useEffect(() => { const timer = window.setTimeout(() => { try { const saved = window.localStorage.getItem('hifz-goals-v1'); if (saved) setGoals(JSON.parse(saved) as SavedGoal[]); } catch { /* local storage is optional */ } finally { setGoalsReady(true); } }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (!goalsReady) return; try { window.localStorage.setItem('hifz-goals-v1', JSON.stringify(goals)); } catch { /* local storage is optional */ } }, [goals, goalsReady]);

  function openSetting(key: SettingKey) { push({ kind: 'setting', key }); }
  function homeGoalEditor(intent: 'memorize' | 'review', origin: 'memorization' | 'review') { push({ kind: 'goal-editor', intent, origin }); }
  function completeGoal(goal: SavedGoal) { setGoals((currentGoals) => [goal, ...currentGoals]); setPages([{ kind: 'home' }]); setActiveTab('Goals'); notify('Goal created'); }

  let page: React.ReactNode;
  if (current.kind === 'home') page = <HomePages activeTab={activeTab} goals={goals} onTabChange={setActiveTab} onAccount={() => push({ kind: 'account' })} onSettings={() => push({ kind: 'settings' })} onReader={() => push({ kind: 'reader' })} onPremium={() => push({ kind: 'premium' })} onStreak={() => setOverlay('streak')} onAddSession={() => setOverlay('add-session')} onNewGoal={() => push({ kind: 'new-goal' })} onMemorizationDetail={() => push({ kind: 'memorization-detail' })} onGoalEditor={homeGoalEditor} />;
  else if (current.kind === 'new-goal') page = <NewGoalPage onBack={back} onCustom={() => push({ kind: 'goal-editor', intent: 'review', origin: 'custom' })} />;
  else if (current.kind === 'goal-editor') page = <GoalEditorPage intent={current.intent} origin={current.origin} onBack={back} onCommit={completeGoal} />;
  else if (current.kind === 'memorization-detail') page = <MemorizationDetailPage onBack={back} />;
  else if (current.kind === 'account') page = <AccountPage onBack={back} onPremium={() => push({ kind: 'premium' })} />;
  else if (current.kind === 'settings') page = <SettingsHubPage onBack={back} onSetting={openSetting} />;
  else if (current.kind === 'setting') page = <SettingDetailPage settingKey={current.key} onBack={back} preferences={preferences} updatePreferences={updatePreferences} />;
  else if (current.kind === 'premium') page = <PremiumPage onClose={back} onSubscribe={() => notify('Subscription checkout is a demo in this build')} />;
  else page = <ReaderPage preferences={preferences} updatePreferences={updatePreferences} onBack={back} onSettings={() => push({ kind: 'settings' })} />;

  if (showSplash) return <Splash />;
  return (
    <div className="site-canvas">
      <div className={`mobile-product theme-${preferences.theme.toLowerCase()}`}>
        {page}
        {overlay === 'streak' ? <StreakSheet onClose={() => setOverlay(null)} /> : null}
        {overlay === 'add-session' ? <AddSessionSheet onClose={() => setOverlay(null)} onConfirm={(duration) => { setOverlay(null); notify(`${duration}-minute session added`); }} /> : null}
        {toast ? <Toast>{toast}</Toast> : null}
        <div className="prototype-safety" aria-label="Prototype status"><ShieldCheck size={12} /><span>Demo</span></div>
      </div>
    </div>
  );
}
