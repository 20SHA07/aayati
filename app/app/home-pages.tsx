'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Edit3,
  ExternalLink,
  Flame,
  Fingerprint,
  Headphones,
  Leaf,
  Mic2,
  Network,
  Plus,
  Play,
  Settings,
  Sparkles,
  Target,
  Trophy,
  UserCircle2,
  X,
} from 'lucide-react';
import { chapters } from './data';
import type { HomeTab, ManualSession } from './app-model';
import { BrandMark, SectionTitle, Segmented, SubpageHeader, ToggleSettingRow } from './ui';
import { getGoalProgress, getProgressStats, getProgressStatsForPeriod, type RecitationSession } from './recitation-sessions';
import { useRecitationSessions } from './use-recitation-sessions';

const homeTabs: HomeTab[] = ['Dashboard', 'Goals', 'Memorization', 'Activity', 'Community'];

export type SavedGoal = {
  id: string;
  name: string;
  action: 'memorize' | 'review' | 'recite';
  pages: number;
  frequency: number;
  unit?: 'pages' | 'verses';
  interval?: 'day' | 'week';
  range?: 'quran' | 'baqarah' | 'amma' | 'pages';
  firstPage?: number;
  lastPage?: number;
  startAt?: string;
  strict?: boolean;
  recitation?: boolean;
  offPlatform?: boolean;
  reading?: boolean;
  listening?: boolean;
  completion?: string;
  fallingBehind?: string;
  rounding?: string;
  archived?: boolean;
};

type HomePagesProps = {
  activeTab: HomeTab;
  goals: SavedGoal[];
  manualSessions?: ManualSession[];
  onSessionsChange?: (sessions: ManualSession[]) => void;
  onGoalsChange?: (goals: SavedGoal[]) => void;
  onReminders?: () => void;
  onReaderAt?: (chapter: number, verse: number) => void;
  onSessionOpen: (id: string) => void;
  onResumeSession: (id: string) => void;
  onReview: () => void;
  onTabChange: (tab: HomeTab) => void;
  onAccount: () => void;
  onSettings: () => void;
  onReader: () => void;
  onPractice?: () => void;
  onPremium: () => void;
  onStreak: () => void;
  onAddSession: () => void;
  onNewGoal: () => void;
  onMemorizationDetail: () => void;
  onGoalEditor: (intent: 'memorize' | 'review', origin: 'memorization' | 'review') => void;
};

type ProgressStats = ReturnType<typeof getProgressStats>;
type SessionData = { sessions: RecitationSession[]; stats: ProgressStats; now: Date };
const NO_MANUAL_SESSIONS: ManualSession[] = [];

function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function dateFromKey(value: string) { const [year, month, day] = value.split('-').map(Number); return new Date(year, month - 1, day); }
function goalPeriodLabel(start: string, end: string) { const last = dateFromKey(end); last.setDate(last.getDate() - 1); const first = dateFromKey(start).toLocaleDateString(); return dateKey(last) === start ? first : `${first} – ${last.toLocaleDateString()}`; }
function durationLabel(seconds: number) { const total = Math.max(0, Math.floor(seconds)); return total >= 3600 ? `${Math.floor(total / 3600)}h ${Math.floor(total % 3600 / 60)}m` : total >= 60 ? `${Math.floor(total / 60)}m${total % 60 ? ` ${total % 60}s` : ''}` : `${total}s`; }
function percentLabel(value: number) { return `${Number(value.toFixed(1))}%`; }
function verseLabel(key: string) { const [chapter, verse] = key.split(':').map(Number); return `${chapters.find((item) => item.id === chapter)?.transliteration || 'Quran'} ${verse || 1}`; }
function passageLabel(first: string, last?: string | null) { const start = first.split(':').slice(0, 2).join(':'); const end = last?.split(':').slice(0, 2).join(':'); if (!end || start === end) return verseLabel(start); return start.split(':')[0] === end.split(':')[0] ? `${verseLabel(start)}–${end.split(':')[1]}` : `${verseLabel(start)} – ${verseLabel(end)}`; }
function sessionLabel(session: RecitationSession) { return passageLabel(session.startWordKey, session.confirmedWordKeys.at(-1) || session.startWordKey); }
function sessionMode(session: RecitationSession) { return session.kind === 'sample' ? 'Sample test' : session.memorization ? 'Memorization practice' : 'Recitation'; }
function sessionState(session: RecitationSession) { return session.status === 'active' ? 'In progress' : session.status === 'interrupted' ? 'Interrupted' : session.status === 'paused' ? 'Paused' : 'Completed'; }
function useCurrentDate() { const [now, setNow] = useState(() => new Date()); useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []); return now; }

function GoalProgress({ goal, sessions, manualSessions, now }: { goal: SavedGoal; sessions: RecitationSession[]; manualSessions: ManualSession[]; now: Date }) {
  const progress = getGoalProgress(goal, sessions, manualSessions, now);
  return <span className="session-goal-progress"><span>{progress.upcoming ? `Starts ${new Date(goal.startAt || now).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : `${progress.value} / ${progress.target} ${progress.unit} this period`}{progress.complete && !progress.upcoming ? <Check size={16} aria-label="Period target reached" /> : null}</span><progress max={100} value={progress.percent} aria-label={`${goal.name}: ${percentLabel(progress.percent)} of current target`} /></span>;
}

function useLocalState<T,>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const read = () => { try { const saved = window.localStorage.getItem(key); if (saved) setValue(JSON.parse(saved) as T); } catch { /* Storage is optional. */ } };
    const onLocalChange = (event: Event) => { const detail = (event as CustomEvent<{ key: string; value: T }>).detail; if (detail.key === key) setValue(detail.value); };
    const onStorage = (event: StorageEvent) => { if (event.key === key) read(); };
    const timer = window.setTimeout(read, 0);
    window.addEventListener('hifz-local-state', onLocalChange);
    window.addEventListener('storage', onStorage);
    return () => { window.clearTimeout(timer); window.removeEventListener('hifz-local-state', onLocalChange); window.removeEventListener('storage', onStorage); };
  }, [key]);
  function update(next: T) {
    setValue(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep this session usable. */ }
    window.dispatchEvent(new CustomEvent('hifz-local-state', { detail: { key, value: next } }));
  }
  return [value, update] as const;
}

function HomeDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return <dialog ref={dialog} className="home-dialog" aria-label={title} onCancel={onClose} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="home-dialog-content"><header><h2>{title}</h2><button type="button" aria-label="Close" onClick={onClose}><X size={22} /></button></header>{children}</div></dialog>;
}

function HomeHeader({ activeTab, onTabChange, onAccount, onSettings, onReader }: Pick<HomePagesProps, 'activeTab' | 'onTabChange' | 'onAccount' | 'onSettings' | 'onReader'>) {
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => { tabs.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }, [activeTab]);
  return (
    <header className="home-header">
      <div className="header-controls">
        <button type="button" aria-label="Open Quran reader" onClick={onReader}><ArrowLeft size={19} /></button>
        <BrandMark />
        <span className="header-spacer" />
        <button type="button" aria-label="Account" onClick={onAccount}><UserCircle2 size={21} /></button>
        <button type="button" aria-label="Settings" onClick={onSettings}><Settings size={20} /></button>
      </div>
      <nav ref={tabs} className="home-tabs" aria-label="Main sections" role="tablist">
        {homeTabs.map((tab, index) => <button className={activeTab === tab ? 'active' : ''} key={tab} role="tab" aria-selected={activeTab === tab} aria-controls="home-tab-panel" tabIndex={activeTab === tab ? 0 : -1} onKeyDown={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + homeTabs.length) % homeTabs.length; onTabChange(homeTabs[next]); (tabs.current?.children[next] as HTMLElement)?.focus(); } }} onClick={() => onTabChange(tab)} type="button">{tab}</button>)}
      </nav>
    </header>
  );
}

function StreakCard({ onOpen, onAdd, onReminders, stats, now }: { onOpen: () => void; onAdd: () => void; onReminders: () => void; stats: ProgressStats; now: Date }) {
  const days = Array.from({ length: 7 }, (_, index) => { const day = new Date(now); day.setDate(day.getDate() - 6 + index); return { key: dateKey(day), label: day.toLocaleDateString('en', { weekday: 'short' }), active: stats.days.some((item) => item.date === dateKey(day) && item.sessions > 0) }; });
  return (
    <div className="streak-card refined-streak">
      <button className="streak-main" type="button" onClick={onOpen} aria-label={`Current streak, ${stats.currentStreak} days. View streak details`}>
      <span className="streak-flame-wrap"><span className={`streak-flame ${stats.currentStreak ? '' : 'streak-unstarted'}`}><Flame size={35} fill="currentColor" /></span><b>{stats.currentStreak} {stats.currentStreak === 1 ? 'Day' : 'Days'}</b></span>
      <span className="streak-center">
        <span className="week-track">
        <span className="week-days">{days.map((day, index) => <small key={day.key} className={index === 6 ? 'current-day' : ''}>{day.label}</small>)}</span>
        <span className="week-diamonds">{days.map((day, index) => <i key={day.key} className={day.active ? 'filled' : index === 6 ? 'today' : ''} title={`${day.key}: ${day.active ? 'Practiced' : 'No activity'}`}><span>{day.active ? <Check size={18} strokeWidth={4} /> : ''}</span></i>)}</span></span>
        <span className="streak-meta"><small>Longest Streak <strong>{stats.longestStreak} {stats.longestStreak === 1 ? 'Day' : 'Days'}</strong></small></span>
      </span>
      </button>
      <span className="streak-actions">
        <button type="button" aria-label="Streak reminders" onClick={onReminders}><Bell size={27} /></button>
        <button type="button" aria-label="Add session" onClick={onAdd}><Plus size={22} /></button>
      </span>
    </div>
  );
}

function Highlights({ onOpen, hasSession }: { onOpen: (kind: 'testing' | 'video' | 'badge') => void; hasSession: boolean }) {
  return (
    <div className="horizontal-cards" aria-label="Highlights">
      <button className="highlight-card testing" type="button" onClick={() => onOpen('testing')}>
        <span className="highlight-kicker"><b>Product</b><small>• Testing Mode</small></span>
        <span className="bubble-art" aria-hidden="true"><i /><i /><i /><i /><i /><Sparkles size={35} /></span>
        <strong>New Feature</strong><p>Test your memorization randomly from anywhere in the Quran.</p>
        <span className="highlight-link">TEST YOURSELF NOW! <ExternalLink size={12} /></span>
      </button>
      <button className="highlight-card video" type="button" onClick={() => onOpen('video')}>
        <span className="highlight-kicker"><b>YouTube</b><small>• Study</small></span><span className="video-art"><Headphones size={42} /></span>
        <strong>Build a Quran habit that lasts</strong><p>A guided look at building a lasting Quran routine.</p>
        <span className="highlight-link">WATCH VIDEO <ExternalLink size={12} /></span>
      </button>
      <button className="highlight-card badge" type="button" onClick={() => onOpen('badge')}>
        <span className="highlight-kicker"><b>Milestone</b><small>• {hasSession ? 'Reached' : 'Your next step'}</small></span><span className="badge-art"><Trophy size={45} /></span>
        <strong>Your first session</strong><p>{hasSession ? 'You have begun your Quran practice.' : 'Save your first Quran practice session.'}</p>
        <span className="highlight-link">VIEW BADGE <ChevronRight size={12} /></span>
      </button>
    </div>
  );
}

export function GroupCard() {
  const [groups, setGroups] = useLocalState<Array<{ id: string; name: string; code: string }>>('hifz-local-groups-v1', []);
  const [mode, setMode] = useState<'join' | 'create' | 'list' | null>(null);
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (mode === 'create') { setGroups([...groups, { id: `group-${Date.now()}`, name: value.trim(), code: Math.random().toString(36).slice(2, 8).toUpperCase() }]); setValue(''); setMode('list'); }
    else { const group = groups.find((item) => item.code === value.trim().toUpperCase()); setMessage(group ? `Found ${group.name}. This group is saved on this device.` : 'No local group matches that code. Online invitations are not connected in this demo.'); }
  }
  return (
    <>
    <div className="group-card">
      <Network size={31} />
      <p className="arabic-quote" dir="rtl">وَفِي ذَٰلِكَ فَلْيَتَنَافَسِ الْمُتَنَافِسُونَ</p>
      <blockquote>&ldquo;And in that let the competitors compete.&rdquo; <span>(Quran 83:26)</span></blockquote>
      <p>Join or start a group and compete with your family and friends to see who reads the most on the leaderboard. Enjoy the motivation and rewards of reading together!</p>
      <button type="button" onClick={() => { setMode('join'); setValue(''); setMessage(''); }}>JOIN A GROUP</button><button type="button" onClick={() => { setMode('create'); setValue(''); setMessage(''); }}>CREATE A GROUP</button>
    </div>
    {groups.length ? <button className="local-groups-link" type="button" onClick={() => setMode('list')}><Network size={22} /> My local groups ({groups.length}) <ChevronRight size={22} /></button> : null}
    {mode ? <HomeDialog title={mode === 'list' ? 'My Local Groups' : mode === 'create' ? 'Create a Group' : 'Join a Group'} onClose={() => setMode(null)}><p className="home-helper">Groups in this demo stay on this device. Online invitations and shared leaderboards are not connected.</p>{mode === 'list' ? <div className="local-group-list">{groups.map((group) => <div key={group.id}><Network size={25} /><span><b>{group.name}</b><small>1 member · Code {group.code}</small></span><button type="button" aria-label={`Remove ${group.name}`} onClick={() => setGroups(groups.filter((item) => item.id !== group.id))}><X size={20} /></button></div>)}</div> : <form onSubmit={submit}><label className="home-field">{mode === 'create' ? 'Group name' : 'Local group code'}<input required maxLength={60} value={value} onChange={(event) => setValue(event.target.value)} placeholder={mode === 'create' ? 'Our Quran circle' : 'Enter a code'} /></label><button className="home-primary" type="submit">{mode === 'create' ? 'Create local group' : 'Find group'}</button>{message ? <p role="status">{message}</p> : null}</form>}</HomeDialog> : null}
    </>
  );
}

function ProgressGrid({ onMemorization, onActivity, stats }: { onMemorization: () => void; onActivity: () => void; stats: ProgressStats }) {
  const percentage = useMemorizationPercentage();
  return (
    <div className="progress-grid">
      <button type="button" onClick={onActivity}><span><BookOpen size={25} /></span><small>Quran Coverage</small><strong>{percentLabel(stats.completionPercent)}</strong></button>
      <button type="button" onClick={onMemorization}><span><Target size={18} /></span><small>Your Memory Marks</small><strong>{percentage}%</strong></button>
      <button type="button" onClick={onActivity}><span><Clock3 size={25} /></span><small>Practice Time</small><strong>{durationLabel(stats.durationSeconds)}</strong></button>
      <button type="button" onClick={onActivity}><span><Mic2 size={25} /></span><small>Complete Verses</small><strong>{stats.completedVerseKeys.length.toLocaleString()}</strong></button>
    </div>
  );
}

function AchievementRow({ onOpen, stats }: { onOpen: (name: string) => void; stats: ProgressStats }) {
  return (
    <div className="achievement-row">
      <button className={stats.sessionCount ? '' : 'milestone-pending'} type="button" onClick={() => onOpen('First Session')}><span className="medal one">1</span><small>First Session</small><em>{stats.sessionCount ? 'Reached' : 'Not yet'}</em></button>
      <button className={stats.memorizedVerseKeys.length ? '' : 'milestone-pending'} type="button" onClick={() => onOpen('Memory Practice')}><span className="medal rocket"><Sparkles size={34} /></span><small>Memory Practice</small><em>{stats.memorizedVerseKeys.length ? 'Reached' : 'Not yet'}</em></button>
    </div>
  );
}

function SessionNextActions({ sessions, stats, onResumeSession, onReview }: Pick<HomePagesProps, 'onResumeSession' | 'onReview'> & Pick<SessionData, 'sessions' | 'stats'>) {
  const resumable = sessions.filter((session) => session.kind === 'recitation' && session.resumeWordKey && (session.status === 'paused' || session.status === 'interrupted')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!resumable && !stats.reviewQueue.length) return null;
  return <section className="session-next-actions" aria-label="Continue your practice">{resumable ? <button className="resume-session-card" type="button" onClick={() => onResumeSession(resumable.id)}><span className="session-next-icon"><Play size={24} /></span><span><small>Continue where you paused</small><b>{verseLabel(resumable.resumeWordKey!)}</b><em>{durationLabel(resumable.durationSeconds)} saved · {resumable.confirmedWordKeys.length} confirmed words</em></span><ChevronRight size={22} /></button> : null}{stats.reviewQueue.length ? <button className="review-queue-card" type="button" onClick={onReview}><Target size={23} /><span><b>{stats.reviewQueue.length} {stats.reviewQueue.length === 1 ? 'word' : 'words'} to revisit</b><small>Review skipped or uncertain words</small></span><ChevronRight size={22} /></button> : null}</section>;
}

function RecordedSessionCard({ session, onOpen }: { session: RecitationSession; onOpen: () => void }) {
  return <button className="activity-row refined-session" type="button" onClick={onOpen}><span className="session-mode">{sessionMode(session)}<small>{sessionState(session)}</small></span><span className="activity-icon"><Mic2 size={27} /></span><span className="session-copy"><b>{sessionLabel(session)}</b><em>{durationLabel(session.durationSeconds)} · {session.confirmedWordKeys.length} confirmed words</em></span><footer><small>{new Date(session.startedAt).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small><b>View Session <ChevronRight size={18} /></b></footer></button>;
}

function DashboardPage(props: HomePagesProps & SessionData & { showInfo: (title: string, content: ReactNode) => void; closeInfo: () => void; showAchievement: (name: string) => void }) {
  const { onPremium, onStreak, onAddSession, onNewGoal, onMemorizationDetail } = props;
  const openReader = (chapter: number, verse: number) => { props.closeInfo(); if (props.onReaderAt) props.onReaderAt(chapter, verse); else props.onReader(); };
  const openGoal = () => { props.closeInfo(); onNewGoal(); };
  function highlight(kind: 'testing' | 'video' | 'badge') {
    if (kind === 'badge') props.showAchievement('First Session');
    else if (kind === 'video') props.showInfo('A lasting Quran habit', <><Headphones className="home-dialog-hero" size={54} /><p>Choose a regular time, begin with a small portion, and keep returning to it.</p><p className="home-helper">The reference video is not included in this demo.</p><button className="home-primary" type="button" onClick={openGoal}>Set a daily goal</button></>);
    else if (props.onPractice) props.onPractice();
    else props.showInfo('Test Your Memorization', <><Target className="home-dialog-hero" size={54} /><p>Open a randomly selected short surah and practice recalling its verses.</p><p className="home-helper">Start reciting in the reader to follow your words. Recognition helps track practice; it does not assess mastery.</p><button className="home-primary" type="button" onClick={() => openReader(99 + Math.floor(Math.random() * 16), 1)}>Open a practice passage</button></>);
  }
  const recent = [...props.sessions.map((session) => ({ type: 'recitation' as const, session })), ...(props.manualSessions || []).map((session) => ({ type: 'manual' as const, session }))].sort((a, b) => b.session.startedAt.localeCompare(a.session.startedAt))[0];
  return (
    <main className="dashboard-page">
      <section className="welcome-block">
        <div className="greeting-row"><h1>Salam, Musa!</h1><button className="trial-badges" type="button" aria-label="View Premium" onClick={onPremium}><Sparkles size={20} /><b>PREMIUM</b></button></div>
        <p>{props.stats.todayDurationSeconds ? `${durationLabel(props.stats.todayDurationSeconds)} of Quran practice today. Keep returning to what matters.` : 'A little each day, a lasting connection with the Quran.'}</p>
      </section>
      <StreakCard onOpen={onStreak} onAdd={onAddSession} onReminders={props.onReminders || props.onSettings} stats={props.stats} now={props.now} />
      <SessionNextActions {...props} />
      <section className="dashboard-section dashboard-highlights"><SectionTitle title="Highlights" /><Highlights onOpen={highlight} hasSession={props.stats.sessionCount > 0} /></section>
      <section className="dashboard-section dashboard-goals">
        <SectionTitle title="Today’s Goals" action="See All" onAction={() => props.onTabChange('Goals')} />
        <button className="start-goal" type="button" onClick={onNewGoal}>START A NEW GOAL <Plus size={16} /></button>
        {props.goals.filter((goal) => !goal.archived && !getGoalProgress(goal, props.sessions, props.manualSessions || [], props.now).upcoming).slice(0, 2).map((goal) => <button className="dashboard-saved-goal" type="button" key={goal.id} onClick={() => props.onTabChange('Goals')}><Target size={22} /><span><b>{goal.name}</b><small>{goalDescription(goal)}</small><GoalProgress goal={goal} sessions={props.sessions} manualSessions={props.manualSessions || []} now={props.now} /></span><ChevronRight size={22} /></button>)}
        <button className="goal-row" type="button" onClick={() => openReader(48, 15)}><span className="goal-sun">☀</span><span><b>Ayah a Day.</b><small>Al-Fath 15</small></span><ChevronRight size={23} /></button>
      </section>
      <section className="dashboard-section dashboard-groups"><SectionTitle title="My Groups" action="See All" onAction={() => props.onTabChange('Community')} /><GroupCard /></section>
      <section className="dashboard-section dashboard-progress"><SectionTitle title="Progress" /><ProgressGrid onMemorization={onMemorizationDetail} onActivity={() => props.onTabChange('Activity')} stats={props.stats} /><p className="home-helper">Coverage combines confirmed recitation and your manual session records. Memory marks are your own assessment.</p></section>
      <section className="dashboard-section dashboard-activity">
        <SectionTitle title="Activity" action="See All" onAction={() => props.onTabChange('Activity')} />
        {recent?.type === 'recitation' ? <RecordedSessionCard session={recent.session} onOpen={() => props.onSessionOpen(recent.session.id)} /> : recent?.type === 'manual' ? <button className="activity-row refined-session" type="button" onClick={() => props.onTabChange('Activity')}><span className="session-mode">Manually added · {recent.session.memory ? 'Memorization' : 'Recitation'}</span><span className="activity-icon"><Leaf size={28} /></span><span className="session-copy"><b>{passageLabel(recent.session.startVerse, recent.session.endVerse)}</b><em>{durationLabel(recent.session.duration * 60)}</em></span><footer><small>{new Date(recent.session.startedAt).toLocaleDateString()}</small><b>View History <ChevronRight size={18} /></b></footer></button> : <div className="session-empty"><BookOpen size={30} /><b>Your practice starts here</b><p>Saved recitations and manually added sessions will appear here.</p><button className="home-secondary" type="button" onClick={props.onReader}>Open Quran reader</button></div>}
      </section>
      <section className="dashboard-section dashboard-achievements"><SectionTitle title="Milestones" action="See All" onAction={() => props.showAchievement('Milestones')} /><AchievementRow onOpen={props.showAchievement} stats={props.stats} /></section>
      <button className="help-link" type="button" onClick={() => props.showInfo('Help Center', <div className="help-topics"><details open><summary>Start your Quran routine</summary><p>Choose Goals to create a plan, or open the Quran reader to begin a recitation.</p></details><details><summary>What is saved?</summary><p>Your recitations, review words, preferences, goals, manual memory marks and local groups stay in this browser. Sample tests do not count toward progress.</p></details><details><summary>How is progress counted?</summary><p>A verse is complete when all of its words are confirmed, or when you add it in a manual session. Recognition coverage tracks practice; it is not proof of memorization.</p></details></div>)}><CircleHelp size={21} /> Help Center</button>
    </main>
  );
}

function goalDescription(goal: SavedGoal) { return `${goal.action[0].toUpperCase()}${goal.action.slice(1)} · ${goal.pages} ${goal.unit || 'pages'} every ${goal.frequency === 1 ? '' : `${goal.frequency} `}${goal.interval || 'day'}${goal.frequency === 1 ? '' : 's'}`; }

function GoalBucket({ label, goals = [], onOpen, sessions, manualSessions, now }: { label: string; goals?: SavedGoal[]; onOpen: (goal: SavedGoal) => void; sessions: RecitationSession[]; manualSessions: ManualSession[]; now: Date }) {
  return <section className="goal-bucket"><small>{label}</small>{goals.length ? goals.map((goal) => <button className="memo-goal-card" type="button" key={goal.id} onClick={() => onOpen(goal)}><span><b>{goal.name}</b><small>{goalDescription(goal)}</small><GoalProgress goal={goal} sessions={sessions} manualSessions={manualSessions} now={now} /></span><ChevronRight size={22} /></button>) : <div>None</div>}</section>;
}

function GoalsPage({ onNewGoal, goals, onGoalsChange, onReader, sessions, manualSessions = NO_MANUAL_SESSIONS, now }: Pick<HomePagesProps, 'onNewGoal' | 'goals' | 'onGoalsChange' | 'onReader' | 'manualSessions'> & SessionData) {
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [selected, setSelected] = useState<SavedGoal | null>(null);
  const active = goals.filter((goal) => !goal.archived);
  const upcoming = active.filter((goal) => getGoalProgress(goal, sessions, manualSessions, now).upcoming);
  const today = active.filter((goal) => !upcoming.some((item) => item.id === goal.id));
  const selectedQuantity = selected ? goalQuantity(selected) : 604;
  const selectedValid = !!selected && selected.name.trim().length > 0 && goalScheduleValid(selected) && !(selected.recitation === false && selected.offPlatform === false);
  const selectedProgress = selected ? getGoalProgress(selected, sessions, manualSessions, now) : null;
  const bucketProps = { sessions, manualSessions, now, onOpen: setSelected };
  function save(event: React.FormEvent) { event.preventDefault(); if (!selected || !selectedValid) return; onGoalsChange?.(goals.map((goal) => goal.id === selected.id ? { ...selected, name: selected.name.trim() } : goal)); setSelected(null); }
  return (
    <main className="tab-page goals-page">
      <button className="start-goal" type="button" onClick={onNewGoal}>START A NEW GOAL <Plus size={16} /></button>
      <section className="goals-section"><h1>Active</h1><p>Progress updates from the sessions included in each goal. Tap a goal for details.</p><GoalBucket label="CURRENT GOALS" goals={today} {...bucketProps} /><GoalBucket label="UPCOMING GOALS" goals={upcoming} {...bucketProps} /></section>
      <button className="accordion-title" type="button" aria-expanded={archivedOpen} onClick={() => setArchivedOpen((value) => !value)}><span><b>Archived</b><small>Goals you completed or are no longer working towards.</small></span><ChevronDown className={archivedOpen ? 'rotated' : ''} size={25} /></button>
      {archivedOpen ? <GoalBucket label="ARCHIVED GOALS" goals={goals.filter((goal) => goal.archived)} {...bucketProps} /> : null}
      {selected ? <HomeDialog title="Your Goal" onClose={() => setSelected(null)}><div className="goal-progress-summary"><GoalProgress goal={selected} sessions={sessions} manualSessions={manualSessions} now={now} /><p>{selectedProgress?.totalValue} {selectedProgress?.unit} covered since this goal began.</p><small>{rangeName(selected.range || 'quran')} · {selectedProgress ? goalPeriodLabel(selectedProgress.periodStart, selectedProgress.periodEnd) : ''}</small></div><form onSubmit={save}><label className="home-field">Goal name<input required maxLength={80} value={selected.name} onChange={(event) => setSelected({ ...selected, name: event.target.value })} /></label><div className="home-field-pair"><label className="home-field">{selected.unit || 'Pages'} per period<input type="number" min={1} max={selectedQuantity} required value={selected.pages} onChange={(event) => setSelected({ ...selected, pages: Number(event.target.value) })} /></label><label className="home-field">Every {selected.interval || 'day'}(s)<input type="number" min={1} max={365} required value={selected.frequency} onChange={(event) => setSelected({ ...selected, frequency: Number(event.target.value) })} /></label></div><ToggleSettingRow title="Strict Quran order" description="Count words from the start of this range in order" value={!!selected.strict} onChange={(strict) => setSelected({ ...selected, strict })} /><ToggleSettingRow title="Recitation sessions" value={selected.recitation !== false} onChange={(recitation) => setSelected({ ...selected, recitation })} /><ToggleSettingRow title="Manually added sessions" value={selected.offPlatform !== false} onChange={(offPlatform) => setSelected({ ...selected, offPlatform })} /><p className="home-helper">Only complete {selected.unit || 'pages'} count. {selected.action === 'recite' ? 'Saved recitations and included manual records count.' : 'Only memorization-mode recitations and manual records marked as memorization count.'} Sample tests, reading and listening do not count. Your period stays anchored to the starting date.</p><button className="home-primary" type="submit" disabled={!selectedValid || (selected.recitation === false && selected.offPlatform === false)}>Save changes</button><button className="home-secondary" type="button" onClick={() => { setSelected(null); onReader(); }}>Open Quran reader</button><button className="home-secondary" type="button" onClick={() => { onGoalsChange?.(goals.map((goal) => goal.id === selected.id ? { ...goal, archived: !goal.archived } : goal)); setSelected(null); }}>{selected.archived ? 'Restore goal' : 'Archive goal'}</button></form></HomeDialog> : null}
    </main>
  );
}

function MemorizationPage({ onDetail, onGoalEditor, onManageGoals, onReview, goals, stats }: { onDetail: () => void; onGoalEditor: HomePagesProps['onGoalEditor']; onManageGoals: () => void; onReview: () => void; goals: SavedGoal[]; stats: ProgressStats }) {
  const percentage = useMemorizationPercentage();
  const [memoOpen, setMemoOpen] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(true);
  return (
    <main className="tab-page memorization-page">
      <button className="completion-card" type="button" onClick={onDetail}><span><small>Your Memorization Marks</small><strong>{percentage}%</strong></span><ChevronRight size={19} /><i><em style={{ width: `${percentage}%` }} /></i></button>
      <section className="memory-coverage-summary"><h2>Recorded practice</h2><p><strong>{stats.memorizedVerseKeys.length}</strong> complete verses practiced in memorization mode</p><p className="home-helper">This tracks practice coverage, separately from your own memory marks. It is not an assessment of mastery.</p><button className="home-secondary" type="button" onClick={onReview}>{stats.reviewQueue.length ? `Review ${stats.reviewQueue.length} words` : 'Open review'}</button></section>
      <h1 className="page-section-title">Goals</h1>
      <section className="memo-goal-block">
        <button className="accordion-title" type="button" aria-expanded={memoOpen} onClick={() => setMemoOpen(!memoOpen)}><span><b>Memorization</b></span><ChevronDown className={memoOpen ? 'rotated' : ''} size={25} /></button>
        {memoOpen ? <button className="memo-goal-card" type="button" onClick={() => goals.some((goal) => goal.action === 'memorize' && !goal.archived) ? onManageGoals() : onGoalEditor('memorize', 'memorization')}><span><b>Memorization Goal</b><small>{goals.find((goal) => goal.action === 'memorize' && !goal.archived)?.name || 'Not Set'}</small></span><ChevronRight size={28} /></button> : null}
      </section>
      <section className="memo-goal-block">
        <button className="accordion-title" type="button" aria-expanded={reviewOpen} onClick={() => setReviewOpen(!reviewOpen)}><span><b>Review</b></span><ChevronDown className={reviewOpen ? 'rotated' : ''} size={25} /></button>
        {reviewOpen ? <button className="memo-goal-card" type="button" onClick={() => goals.some((goal) => goal.action === 'review' && !goal.archived) ? onManageGoals() : onGoalEditor('review', 'review')}><span><b>Review Goal</b><small>{goals.find((goal) => goal.action === 'review' && !goal.archived)?.name || 'Not Set'}</small></span><ChevronRight size={28} /></button> : null}
      </section>
    </main>
  );
}

function ActivityChart({ title, stats, now }: { title: 'Verses' | 'Engagement'; stats: ProgressStats; now: Date }) {
  const [range, setRange] = useState('Last 7 Days');
  const ranges = ['Last 7 Days', 'Last 90 Days', 'Weekly', 'Monthly'];
  const bins = Array.from({ length: range === 'Last 7 Days' ? 7 : 6 }, (_, index) => {
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    if (range === 'Last 7 Days') { start.setDate(start.getDate() - 6 + index); end.setTime(start.getTime()); end.setDate(end.getDate() + 1); }
    else if (range === 'Last 90 Days') { start.setDate(start.getDate() - 89 + index * 15); end.setTime(start.getTime()); end.setDate(end.getDate() + 15); }
    else if (range === 'Weekly') { start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (5 - index) * 7); end.setTime(start.getTime()); end.setDate(end.getDate() + 7); }
    else { start.setDate(1); start.setMonth(start.getMonth() - 5 + index); end.setTime(start.getTime()); end.setMonth(end.getMonth() + 1); }
    const days = stats.days.filter((day) => day.date >= dateKey(start) && day.date < dateKey(end));
    return { key: dateKey(start), label: start.toLocaleDateString('en', range === 'Last 7 Days' ? { weekday: 'short' } : range === 'Monthly' ? { month: 'short' } : { month: 'short', day: 'numeric' }), value: days.reduce((sum, day) => sum + (title === 'Engagement' ? day.durationSeconds : day.completedVerses), 0) };
  });
  const maximum = Math.max(title === 'Engagement' ? 60 : 4, ...bins.map((bin) => bin.value));
  const ticks = Array.from({ length: 5 }, (_, index) => Math.ceil(maximum * (4 - index) / 4));
  return <section className="refined-chart session-chart"><div className="analytics-heading"><h2>{title === 'Verses' ? 'Verses Practiced' : title}</h2><label className="chart-range-control"><span className="sr-only">{title} date range</span><select value={range} onChange={(event) => setRange(event.target.value)}>{ranges.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={18} aria-hidden="true" /></label></div><div className="chart-canvas"><div className="chart-axis-labels" aria-hidden="true">{ticks.map((tick, index) => <span key={index}>{title === 'Engagement' ? durationLabel(tick) : tick}</span>)}</div><div className="chart-plot"><div className="chart-grid-lines" aria-hidden="true"><i /><i /><i /><i /><i /></div><div className="mini-bars">{bins.map((bin) => <div key={bin.key} title={`${bin.label}: ${title === 'Engagement' ? durationLabel(bin.value) : `${bin.value} complete verses`}`}><i aria-hidden="true" style={{ height: bin.value ? `${Math.max(1, bin.value / maximum * 100)}%` : 0 }} /><small aria-hidden="true">{bin.label}</small><span className="sr-only">{bin.label}: {title === 'Engagement' ? durationLabel(bin.value) : `${bin.value} complete verses`}</span></div>)}</div></div></div><p className="home-helper">{title === 'Verses' ? 'Complete verses per day, including manual records. Revisiting a verse on another day counts as practice again.' : 'Active practice time from saved recitations and manual records, grouped by the date each recording segment starts.'}</p></section>;
}

function ActivityPage(props: Pick<HomePagesProps, 'onStreak' | 'onAddSession' | 'onReminders' | 'onSettings' | 'manualSessions' | 'onSessionsChange' | 'onReader' | 'onReaderAt' | 'onSessionOpen' | 'onResumeSession' | 'onReview'> & SessionData & { showAchievement: (name: string) => void }) {
  const periods = ['DAY', 'WEEK', 'MONTH', 'YEAR', 'LIFETIME'];
  const [period, setPeriod] = useState('LIFETIME');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyKind, setHistoryKind] = useState('All');
  const [month, setMonth] = useState(() => new Date(props.now.getFullYear(), props.now.getMonth(), 1));
  const [heatDay, setHeatDay] = useState<string | null>(null);
  const [selectedSession, setSelectedSession] = useState<ManualSession | null>(null);
  const [removedSession, setRemovedSession] = useState<ManualSession | null>(null);
  const manualSessions = props.manualSessions || NO_MANUAL_SESSIONS;
  const cutoff = new Date(props.now);
  cutoff.setHours(0, 0, 0, 0);
  if (period === 'WEEK') cutoff.setDate(cutoff.getDate() - ((cutoff.getDay() + 6) % 7));
  else if (period === 'MONTH') cutoff.setDate(1);
  else if (period === 'YEAR') cutoff.setMonth(0, 1);
  else if (period === 'LIFETIME') cutoff.setFullYear(1970, 0, 1);
  const cutoffTime = cutoff.getTime();
  const filteredStats = useMemo(() => getProgressStatsForPeriod(props.sessions, manualSessions, new Date(cutoffTime), props.now), [props.sessions, manualSessions, cutoffTime, props.now]);
  const statistics = [['Practice Time', durationLabel(filteredStats.durationSeconds)], ['Quran Coverage', percentLabel(filteredStats.completionPercent)], ['Complete Verses', filteredStats.completedVerseKeys.length.toLocaleString()], ['Words Covered', filteredStats.confirmedWords.toLocaleString()], ['Complete Pages', String(filteredStats.completedPages.length)], ['Practice Sessions', String(filteredStats.sessionCount)], ['Active Days', String(filteredStats.activeDays.length)], ['Memory Practice Verses', String(filteredStats.memorizedVerseKeys.length)]];
  const records = [...props.sessions.map((session) => ({ type: 'recitation' as const, session })), ...manualSessions.map((session) => ({ type: 'manual' as const, session }))].sort((a, b) => (b.type === 'recitation' ? b.session.updatedAt : b.session.startedAt).localeCompare(a.type === 'recitation' ? a.session.updatedAt : a.session.startedAt));
  const shownRecords = records.filter((record) => historyKind === 'All' || (historyKind === 'Manual' ? record.type === 'manual' : record.type === 'recitation' && (historyKind === 'Samples' ? record.session.kind === 'sample' : record.session.kind === 'recitation')));
  const monthName = month.toLocaleDateString('en', { month: 'long', year: 'numeric' });
  const dayCount = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const todayKey = dateKey(props.now);
  const selectedDay = props.stats.days.find((day) => day.date === heatDay);
  function changeMonth(offset: number) { setMonth(new Date(month.getFullYear(), month.getMonth() + offset, 1)); setHeatDay(null); }
  return (
    <main className="tab-page activity-page real-activity-page">
      <StreakCard onOpen={props.onStreak} onAdd={props.onAddSession} onReminders={props.onReminders || props.onSettings} stats={props.stats} now={props.now} />
      <SessionNextActions {...props} />
      <button className="metric-link refined-history-link" type="button" onClick={() => setHistoryOpen(true)}><span>Session History<strong>{records.length}</strong><small>{props.sessions.filter((session) => session.kind === 'sample').length ? 'Includes labelled sample tests' : 'Saved on this device'}</small></span><ChevronRight size={28} /></button>
      <SectionTitle title="Milestones" action="See All" onAction={() => props.showAchievement('Milestones')} /><AchievementRow onOpen={props.showAchievement} stats={props.stats} />
      <section className="activity-tracker"><h2>Activity Tracker</h2><div className="tracker-calendar real-calendar"><header><button type="button" aria-label="Previous month" onClick={() => changeMonth(-1)}><ChevronLeft size={23} /></button><b>{monthName}</b><button type="button" aria-label="Next month" disabled={month.getFullYear() === props.now.getFullYear() && month.getMonth() === props.now.getMonth()} onClick={() => changeMonth(1)}><ChevronRight size={23} /></button></header><div className="calendar-weekdays" aria-hidden="true">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-days">{Array.from({ length: month.getDay() }, (_, index) => <span key={`blank-${index}`} />)}{Array.from({ length: dayCount }, (_, index) => { const date = new Date(month.getFullYear(), month.getMonth(), index + 1); const key = dateKey(date); const activity = props.stats.days.find((day) => day.date === key); const active = !!activity?.sessions; return <button type="button" key={key} aria-pressed={heatDay === key} className={`${active ? 'has-activity' : ''} ${key === todayKey ? 'is-today' : ''}`} disabled={key > todayKey} aria-label={`${date.toLocaleDateString('en', { month: 'long', day: 'numeric' })}: ${active ? `${activity.sessions} sessions, ${durationLabel(activity.durationSeconds)}` : 'no recorded practice'}`} onClick={() => setHeatDay(key)}>{index + 1}{active ? <i aria-hidden="true" /> : null}</button>; })}</div><p className="tracker-selection" role="status">{heatDay ? `${dateFromKey(heatDay).toLocaleDateString('en', { month: 'short', day: 'numeric' })}: ${selectedDay ? `${selectedDay.sessions} ${selectedDay.sessions === 1 ? 'session' : 'sessions'} · ${durationLabel(selectedDay.durationSeconds)} · ${selectedDay.completedVerses} complete verses` : 'No recorded practice'}` : 'Select a day to view your practice.'}</p></div></section>
      <ActivityChart title="Verses" stats={props.stats} now={props.now} />
      <ActivityChart title="Engagement" stats={props.stats} now={props.now} />
      <section className="statistics-card"><h2>Statistics</h2><div className="statistics-content"><div className="period-tabs" role="group" aria-label="Statistics period">{periods.map((item) => <button aria-pressed={period === item} className={period === item ? 'active' : ''} type="button" key={item} onClick={() => setPeriod(item)}>{item}</button>)}</div><div className="stats-list">{statistics.map(([label, value], index) => <div key={label}><b>{value}</b><span aria-hidden="true">{index === 0 ? <Clock3 /> : index === 1 || index === 4 ? <BookOpen /> : index === 6 ? <Flame /> : <Mic2 />}</span><small>{label}</small></div>)}</div></div><p className="home-helper">Unique coverage within the selected period. Recording segments count on their starting date. Manual records count as reported; sample tests are excluded. Memory practice tracks recitation in memorization mode, not mastery.</p></section>
      {historyOpen ? <HomeDialog title="Session History" onClose={() => setHistoryOpen(false)}><div className="session-history-filters" role="group" aria-label="Session type">{['All', 'Recitations', 'Manual', 'Samples'].map((kind) => <button type="button" key={kind} aria-pressed={historyKind === kind} onClick={() => setHistoryKind(kind)}>{kind}</button>)}</div><p className="home-helper">Sample tests are kept separate from real progress and goals.</p><div className="session-history-list">{shownRecords.map((record) => record.type === 'recitation' ? <button type="button" key={record.session.id} onClick={() => { setHistoryOpen(false); props.onSessionOpen(record.session.id); }}><Mic2 size={23} /><span><b>{sessionLabel(record.session)}</b><small>{sessionMode(record.session)} · {sessionState(record.session)}</small><small>{durationLabel(record.session.durationSeconds)} · {new Date(record.session.startedAt).toLocaleDateString()}</small></span><ChevronRight size={21} /></button> : <button type="button" key={record.session.id} onClick={() => { setHistoryOpen(false); setSelectedSession(record.session); }}><Leaf size={23} /><span><b>{passageLabel(record.session.startVerse, record.session.endVerse)}</b><small>Manually added · {record.session.memory ? 'Memorization' : 'Recitation'}</small><small>{durationLabel(record.session.duration * 60)} · {new Date(record.session.startedAt).toLocaleDateString()}</small></span><ChevronRight size={21} /></button>)}</div>{!shownRecords.length ? <div className="session-empty"><BookOpen size={30} /><p>{records.length ? 'No sessions match this filter.' : 'Your saved practice will appear here.'}</p></div> : null}</HomeDialog> : null}
      {removedSession ? <div className="home-undo" role="status">Session removed.<button type="button" onClick={() => { props.onSessionsChange?.([removedSession, ...manualSessions.filter((item) => item.id !== removedSession.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt))); setRemovedSession(null); }}>Undo</button></div> : null}
      {selectedSession ? <HomeDialog title="Manual Session" onClose={() => setSelectedSession(null)}><div className="home-info-card"><strong>{durationLabel(selectedSession.duration * 60)}</strong><span>{passageLabel(selectedSession.startVerse, selectedSession.endVerse)}</span><span>{new Date(selectedSession.startedAt).toLocaleString()}</span><span>{selectedSession.memory ? 'Memorization practice' : 'Off-platform recitation'}</span></div><p className="home-helper">You added this session manually. Its verse range and time contribute to progress as reported.</p><button className="home-secondary" type="button" onClick={() => { const [chapter, verse] = selectedSession.startVerse.split(':').map(Number); setSelectedSession(null); if (props.onReaderAt) props.onReaderAt(chapter, verse); else props.onReader(); }}>Open this passage</button>{props.onSessionsChange ? <button className="home-secondary" type="button" onClick={() => { props.onSessionsChange?.(manualSessions.filter((session) => session.id !== selectedSession.id)); setRemovedSession(selectedSession); setSelectedSession(null); }}>Remove session</button> : null}</HomeDialog> : null}
    </main>
  );
}

function CommunityPage() {
  const [metric, setMetric] = useState<'Engagement' | 'Completions'>('Engagement');
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(2);
  const [selected, setSelected] = useState<string | null>(null);
  const months = ['Muharram', 'Safar', 'Rabi’ al-Awwal', 'Rabi’ al-Thani', 'Jumada al-Ula', 'Jumada al-Thani', 'Rajab', 'Sha’ban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah'];
  const rows = [['1', 'Quran Companions', '61h 18m'], ['2', 'People of Fajr', '49h 03m'], ['3', 'Ahl Al-Quran', '42h 47m'], ['4', 'Daily Ayah Circle', '35h 12m'], ['5', 'The Steadfast', '31h 55m'], ['6', 'Light Upon Light', '28h 40m'], ['7', 'Together in Quran', '24h 08m'], ['8', 'Morning Reciters', '20h 45m'], ['9', 'Pages of Light', '18h 32m'], ['10', 'Our Quran Journey', '16h 09m']];
  useEffect(() => { const timer = window.setTimeout(() => setLoading(false), 450); return () => window.clearTimeout(timer); }, [metric, month]);
  function changeMetric(next: 'Engagement' | 'Completions') { if (next !== metric) { setMetric(next); setLoading(true); } }
  return (
    <main className="tab-page community-page">
      <SectionTitle title="My Groups" /><GroupCard />
      <section className="leaderboard-section"><h1>Global Group Leaderboard</h1><div className="hijri-month"><button type="button" aria-label="Previous month" onClick={() => { setMonth(month - 1); setLoading(true); }}><ChevronLeft size={24} /></button><span><b>{months[((month % 12) + 12) % 12]}</b><small>{1448 + Math.floor(month / 12)}</small></span><button type="button" aria-label="Next month" disabled={month >= 2} onClick={() => { setMonth(month + 1); setLoading(true); }}><ChevronRight size={24} /></button></div><p><b>Last updated:</b> Monday, August 24, 3:56 AM <span>(local time)</span></p>
        <Segmented value={metric} options={['Engagement', 'Completions']} onChange={changeMetric} />
        <div className="leaderboard"><header><small>Pos</small><small>Name</small><small>Activity</small></header>{loading ? Array.from({ length: 7 }, (_, index) => <div className="leader-skeleton" key={index}><i /><i /><i /></div>) : month !== 2 ? <p className="leaderboard-empty">No demo leaderboard is available for this month.</p> : rows.map(([rank, name, value], index) => <button type="button" className="leader-row" key={rank} onClick={() => setSelected(name)}><span className={`rank rank-${rank}`}>{index < 3 ? ['🥇', '🥈', '🥉'][index] : rank}</span><b><span aria-hidden="true">{['🌊', '🌙', '📚', '☀️', '🌿', '✨', '🌸', '📖', '🕋', '🌱'][index]}</span>{name}</b><span>{metric === 'Engagement' ? value : `${Math.max(1, 12 - Number(rank))}`}<small>{metric === 'Completions' ? 'KHATMAS' : ''}</small></span></button>)}</div>
        <p className="home-helper">Sample groups and activity. Online leaderboards are not connected.</p>
      </section>
      {selected ? <HomeDialog title={selected} onClose={() => setSelected(null)}><Network className="home-dialog-hero" size={54} /><p>This is a sample group in the demo leaderboard.</p><p className="home-helper">Create a local group in My Groups to save your own circle. Online membership is not available yet.</p></HomeDialog> : null}
    </main>
  );
}

export function HomePages(props: HomePagesProps) {
  const [info, setInfo] = useState<{ title: string; content: ReactNode } | null>(null);
  const { sessions, ready, storageError } = useRecitationSessions();
  const now = useCurrentDate();
  const manualSessions = props.manualSessions || NO_MANUAL_SESSIONS;
  const stats = useMemo(() => getProgressStats(sessions, manualSessions, now), [sessions, manualSessions, now]);
  const sessionData = { sessions, stats, now };
  function showInfo(title: string, content: ReactNode) { setInfo({ title, content }); }
  function showAchievement(name: string) { const memory = name === 'Memory Practice'; const reached = memory ? stats.memorizedVerseKeys.length > 0 : stats.sessionCount > 0; showInfo(name, name === 'Milestones' ? <><p>Your milestones reflect the practice saved on this device.</p><AchievementRow onOpen={showAchievement} stats={stats} /><p className="home-helper">Sample tests are excluded. These milestones celebrate practice, not an assessment of memorization.</p></> : <div className="achievement-detail"><span className={`medal ${reached ? 'one' : 'milestone-pending'}`}>{memory ? <Sparkles size={38} /> : '1'}</span><h3>{name}</h3><p>{memory ? 'Practice a complete verse in memorization mode.' : 'Save your first recitation or manually added Quran session.'}</p><span className={`earned-badge ${reached ? '' : 'milestone-pending'}`}>{reached ? <Check size={16} /> : <Target size={16} />}{reached ? 'Reached in your saved practice' : 'Your next step'}</span><p className="home-helper">Sample tests do not count toward milestones.</p></div>); }
  return (
    <>
      <HomeHeader {...props} />
      <div id="home-tab-panel" role="tabpanel" aria-label={props.activeTab}>
      {storageError ? <p className="home-storage-warning" role="alert">{storageError}</p> : null}
      {!ready ? <p className="home-storage-loading" role="status">Loading your saved practice…</p> : null}
      {props.activeTab !== 'Dashboard' ? <h1 className="web-page-heading">{props.activeTab}</h1> : null}
      {props.activeTab === 'Dashboard' ? <DashboardPage {...props} {...sessionData} showInfo={showInfo} closeInfo={() => setInfo(null)} showAchievement={showAchievement} /> : null}
      {props.activeTab === 'Goals' ? <GoalsPage {...props} {...sessionData} /> : null}
      {props.activeTab === 'Memorization' ? <MemorizationPage goals={props.goals} stats={stats} onReview={props.onReview} onDetail={props.onMemorizationDetail} onGoalEditor={props.onGoalEditor} onManageGoals={() => props.onTabChange('Goals')} /> : null}
      {props.activeTab === 'Activity' ? <ActivityPage {...props} {...sessionData} showAchievement={showAchievement} /> : null}
      {props.activeTab === 'Community' ? <CommunityPage /> : null}
      </div>
      {info ? <HomeDialog title={info.title} onClose={() => setInfo(null)}>{info.content}</HomeDialog> : null}
    </>
  );
}

type Suggestion = { name: string; range: 'baqarah' | 'amma' };
const suggestedGoals: Suggestion[] = [{ name: 'Surah Baqarah Challenge', range: 'baqarah' }, { name: 'Juz Amma Challenge', range: 'amma' }];
function Suggestions({ onSelect }: { onSelect: (suggestion: Suggestion) => void }) {
  return <div className="suggestion-carousel">{suggestedGoals.map((suggestion, index) => <button type="button" key={suggestion.name} onClick={() => onSelect(suggestion)}><span className={`suggestion-orb ${index ? 'second' : ''}`}><span className="garden-arch" /><span className="suggestion-symbol">{index ? <BookOpen size={28} /> : <Sparkles size={28} />}</span></span><b>{suggestion.name}</b><small>A little each day, a lasting routine.</small></button>)}</div>;
}

export function NewGoalPage({ onBack, onCustom }: { onBack: () => void; onCustom: () => void }) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  function customize() { if (suggestion) { try { window.sessionStorage.setItem('hifz-goal-suggestion', JSON.stringify(suggestion)); } catch { /* Suggestions are optional. */ } setSuggestion(null); onCustom(); } }
  return <main className="subpage goal-intro-page"><SubpageHeader title="New Goal" onBack={onBack} /><div className="subpage-scroll"><section className="goal-hero"><div className="goal-hero-glow" /><div className="intention-garden" aria-hidden="true"><i /><i /><i /><span /></div><h1>Bismillah,</h1><p>Musa, let&apos;s get you started with setting your intention for your new goal.</p><blockquote>&ldquo;The most beloved deeds to Allah are those that are consistent, even if they are small.&rdquo;</blockquote><small>Sahih Bukhari, Book 81, Hadith 53</small></section><button className="primary-action" type="button" onClick={onCustom}>Start custom goal</button><section className="suggestions-block"><h2>Suggestions</h2><p>Try the following suggested goals to get started quickly.</p><Suggestions onSelect={setSuggestion} /></section></div>{suggestion ? <HomeDialog title={suggestion.name} onClose={() => setSuggestion(null)}><p>Review two pages each day. Adjust the pace and schedule before committing.</p><button className="home-primary" type="button" onClick={customize}>Customize this goal</button></HomeDialog> : null}</main>;
}

type GoalDraft = Required<Omit<SavedGoal, 'id' | 'archived'>>;
function localDateTime() { const date = new Date(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); }
function goalBounds(goal: Pick<SavedGoal, 'range' | 'firstPage' | 'lastPage'>) {
  const first = goal.firstPage ?? 1;
  const last = goal.lastPage ?? 604;
  return goal.range === 'baqarah' ? { pages: 48, verses: 286, first: 2, last: 49 } : goal.range === 'amma' ? { pages: 23, verses: 564, first: 582, last: 604 } : goal.range === 'pages' ? { pages: Math.max(1, last - first + 1), verses: 6236, first, last } : { pages: 604, verses: 6236, first: 1, last: 604 };
}
function goalQuantity(goal: Pick<SavedGoal, 'range' | 'firstPage' | 'lastPage' | 'unit'>) { const bounds = goalBounds(goal); return goal.unit === 'verses' ? bounds.verses : bounds.pages; }
function goalScheduleValid(goal: Pick<SavedGoal, 'range' | 'firstPage' | 'lastPage' | 'unit' | 'pages' | 'frequency'>) {
  const bounds = goalBounds(goal);
  const validRange = goal.range !== 'pages' || (goal.unit !== 'verses' && Number.isInteger(bounds.first) && Number.isInteger(bounds.last) && bounds.first >= 1 && bounds.last <= 604 && bounds.last >= bounds.first);
  return validRange && Number.isInteger(goal.pages) && goal.pages > 0 && goal.pages <= goalQuantity(goal) && Number.isInteger(goal.frequency) && goal.frequency > 0 && goal.frequency <= 365;
}
function rangeName(range: GoalDraft['range']) { return range === 'baqarah' ? 'Al-Baqarah' : range === 'amma' ? 'Juz Amma' : range === 'pages' ? 'selected pages' : 'the Quran'; }
function calendarDuration(start: Date, end: Date) {
  const finalDay = new Date(end); finalDay.setDate(finalDay.getDate() + 1);
  let months = (finalDay.getFullYear() - start.getFullYear()) * 12 + finalDay.getMonth() - start.getMonth();
  const anchor = new Date(start); anchor.setMonth(start.getMonth() + months);
  if (anchor > finalDay) { months -= 1; anchor.setTime(start.getTime()); anchor.setMonth(start.getMonth() + months); }
  const days = Math.round((finalDay.getTime() - anchor.getTime()) / 86400000);
  return months > 0 ? `${months} ${months === 1 ? 'month' : 'months'}${days ? ` ${days} ${days === 1 ? 'day' : 'days'}` : ''}` : `${days} ${days === 1 ? 'day' : 'days'}`;
}

function LongPressCommit({ onCommit, disabled }: { onCommit: () => void; disabled: boolean }) {
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState('');
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  function start() { if (disabled || timer.current !== null) return; fired.current = false; setHint(''); setHolding(true); timer.current = window.setTimeout(() => { fired.current = true; timer.current = null; setHolding(false); onCommit(); }, 950); }
  const cancel = useCallback(() => { setHolding(false); if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } }, []);
  useEffect(() => {
    const onVisibilityChange = () => { if (document.hidden) cancel(); };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => { if (timer.current !== null) window.clearTimeout(timer.current); window.removeEventListener('blur', cancel); document.removeEventListener('visibilitychange', onVisibilityChange); };
  }, [cancel]);
  useEffect(() => { if (disabled) { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } const reset = window.setTimeout(() => setHolding(false), 0); return () => window.clearTimeout(reset); } }, [disabled]);
  return <div className="commit-section"><h2>Confirm</h2><button className={`fingerprint-commit ${holding ? 'holding' : ''}`} type="button" disabled={disabled} aria-label="Hold for one second to create this goal" onPointerDown={(event) => { if (!event.isPrimary || event.button !== 0 || disabled) return; event.currentTarget.setPointerCapture(event.pointerId); start(); }} onPointerUp={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={(event) => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); start(); } }} onKeyUp={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); cancel(); } }} onBlur={cancel} onClick={() => { if (!fired.current) setHint('Keep holding for one second to create your goal.'); }}><Fingerprint size={70} strokeWidth={1.6} /></button><b>PRESS AND HOLD</b><small>your thumb to commit</small><p role="status">{hint || (disabled ? 'Choose a valid portion and at least one included session type.' : 'You can also hold Enter or Space.')}</p></div>;
}

export function GoalEditorPage({ intent, origin, onBack, onCommit }: { intent: 'memorize' | 'review'; origin: 'custom' | 'memorization' | 'review'; onBack: () => void; onCommit: (goal: SavedGoal) => void }) {
  const [draft, setDraft] = useState<GoalDraft>({ name: '', action: intent, pages: 2, frequency: 1, unit: 'pages', interval: 'day', range: 'quran', firstPage: 1, lastPage: 604, startAt: '', strict: false, recitation: true, offPlatform: true, reading: false, listening: false, completion: 'Manually', fallingBehind: 'Do not readjust', rounding: 'Down' });
  const [advanced, setAdvanced] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => { setDraft((current) => ({ ...current, startAt: localDateTime() })); if (origin === 'custom') { try { const value = window.sessionStorage.getItem('hifz-goal-suggestion'); if (value) { const suggestion = JSON.parse(value) as Suggestion; setDraft((current) => ({ ...current, name: suggestion.name, range: suggestion.range })); window.sessionStorage.removeItem('hifz-goal-suggestion'); } } catch { /* A suggested plan is optional. */ } } }, 0); return () => window.clearTimeout(timer); }, [origin]);
  const bounds = goalBounds(draft);
  const quantity = goalQuantity(draft);
  const valid = goalScheduleValid(draft) && !!draft.startAt && (draft.recitation || draft.offPlatform);
  const sessions = Math.ceil(quantity / Math.max(1, draft.pages));
  const intervalDays = draft.frequency * (draft.interval === 'week' ? 7 : 1);
  const finishDate = new Date(draft.startAt || new Date()); finishDate.setDate(finishDate.getDate() + (sessions - 1) * intervalDays);
  function patch(patchValue: Partial<GoalDraft>) { setDraft((current) => ({ ...current, ...patchValue })); }
  function chooseRange(range: GoalDraft['range']) { patch({ range, ...(range === 'pages' ? { unit: 'pages' } : {}) }); }
  return <main className="subpage goal-editor-page"><SubpageHeader title="New Goal" onBack={onBack} /><div className="subpage-scroll">
    <h1 className="editor-section-heading">Set Your Intention</h1>
    <section className="intention-builder">
      <label className="intention-line goal-name-line"><span>Goal Name</span><input aria-label="Goal name" value={draft.name} maxLength={80} placeholder="Goal Name" onChange={(event) => patch({ name: event.target.value })} /></label>
      <div className="intention-line"><span>Action <CircleHelp size={16} /></span><p>I intend to <select aria-label="Goal action" value={draft.action} onChange={(event) => patch({ action: event.target.value as GoalDraft['action'] })}><option value="memorize">memorize</option><option value="review">review</option><option value="recite">recite</option></select></p></div>
      <div className="intention-line"><span>Portion <CircleHelp size={16} /></span><p><input aria-label="Portion amount" type="number" min={1} max={quantity} value={draft.pages || ''} onChange={(event) => patch({ pages: Number(event.target.value) })} /><select aria-label="Portion unit" value={draft.unit} onChange={(event) => patch({ unit: event.target.value as GoalDraft['unit'] })}><option value="pages">pages</option>{draft.range !== 'pages' ? <option value="verses">verses</option> : null}</select> from</p></div>
      <div className="intention-line"><span>Range <CircleHelp size={16} /></span><p><select aria-label="Goal range" value={draft.range} onChange={(event) => chooseRange(event.target.value as GoalDraft['range'])}><option value="quran">the Quran</option><option value="baqarah">Al-Baqarah</option><option value="amma">Juz Amma</option><option value="pages">selected pages</option></select></p></div>
      {draft.range === 'pages' ? <div className="page-range-fields"><label>First page<input aria-label="First page" type="number" min={1} max={604} value={draft.firstPage} onChange={(event) => patch({ firstPage: Number(event.target.value) })} /></label><label>Last page<input aria-label="Last page" type="number" min={draft.firstPage} max={604} value={draft.lastPage} onChange={(event) => patch({ lastPage: Number(event.target.value) })} /></label></div> : null}
      <div className="intention-line schedule-line"><span>Schedule <CircleHelp size={16} /></span><p>every <input aria-label="Schedule frequency" type="number" min={1} max={365} value={draft.frequency || ''} onChange={(event) => patch({ frequency: Number(event.target.value) })} /><select aria-label="Schedule interval" value={draft.interval} onChange={(event) => patch({ interval: event.target.value as GoalDraft['interval'] })}><option value="day">day</option><option value="week">week</option></select></p></div>
    </section>
    <div className="goal-editor-options">
    <section className="editor-panel"><button className="editor-accordion" type="button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}><b>Advanced Settings</b><ChevronDown className={advanced ? 'rotated' : ''} size={24} /></button>{advanced ? <div className="advanced-settings"><h3>Starting Time</h3><label className="home-field inline-datetime">Start<input aria-label="Starting time" type="datetime-local" required value={draft.startAt} onChange={(event) => patch({ startAt: event.target.value })} /></label><h3>Progress</h3><ToggleSettingRow title="Strict Order" description="Count words in Quran order, from the start of this range" value={draft.strict} onChange={(value) => patch({ strict: value })} /><h3>Included Sessions</h3><ToggleSettingRow title="Recitation Sessions" value={draft.recitation} onChange={(value) => patch({ recitation: value })} /><ToggleSettingRow title="Off Platform Sessions" value={draft.offPlatform} onChange={(value) => patch({ offPlatform: value })} /><p className="settings-note">Saved recitations and manual records are the supported sources. For memorize and review goals, only memorization-mode sessions count. Sample tests, reading and listening are excluded. Only complete pages or verses count, with no rounding up.</p><p className="settings-note">Your schedule stays anchored to its starting date. Missed periods do not shift the schedule or increase a later target. Archive a finished goal and create another when you want to begin again.</p></div> : null}</section>
    <section className="editor-panel"><button className="editor-accordion" type="button" aria-expanded={suggestionsOpen} onClick={() => setSuggestionsOpen(!suggestionsOpen)}><b>Suggestions</b><ChevronDown className={suggestionsOpen ? 'rotated' : ''} size={24} /></button>{suggestionsOpen ? <Suggestions onSelect={(suggestion) => patch({ range: suggestion.range, name: suggestion.name, pages: 2, unit: 'pages' })} /> : null}</section>
    </div>
    <section className="plan-preview"><h2>Preview Your Plan</h2><div className="plan-summary"><p>{sessions} Sessions</p><p>{draft.pages || '—'} {draft.unit} / {draft.frequency > 1 ? `${draft.frequency} ` : ''}{draft.interval}{draft.frequency > 1 ? 's' : ''}</p><p>{calendarDuration(new Date(draft.startAt || new Date()), finishDate)} ({finishDate.toLocaleDateString('en', { month: 'short', day: 'numeric' })})</p><button type="button" onClick={() => setPlanOpen(true)}>View customized plan</button></div></section>
    <LongPressCommit disabled={!valid} onCommit={() => { if (valid) onCommit({ ...draft, name: draft.name.trim() || `My ${draft.action[0].toUpperCase()}${draft.action.slice(1)} Goal`, id: `goal-${Date.now()}` }); }} />
  </div>{planOpen ? <HomeDialog title="Your Customized Plan" onClose={() => setPlanOpen(false)}><p>{draft.action[0].toUpperCase() + draft.action.slice(1)} {rangeName(draft.range)} in {sessions} sessions.</p><div className="custom-plan-list">{Array.from({ length: Math.min(14, sessions) }, (_, index) => { const date = new Date(draft.startAt || new Date()); date.setDate(date.getDate() + index * intervalDays); const first = draft.unit === 'pages' ? bounds.first + index * draft.pages : 1 + index * draft.pages; const last = Math.min(first + draft.pages - 1, draft.unit === 'pages' ? bounds.last : bounds.verses); return <div key={index}><span><b>Session {index + 1}</b><small>{date.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' })}</small></span><strong>{draft.unit === 'pages' ? 'Pages' : 'Verses'} {first}–{last}</strong></div>; })}</div>{sessions > 14 ? <p className="home-helper">The first 14 of {sessions} sessions are shown. Continue at this pace through {finishDate.toLocaleDateString()}.</p> : null}<p className="home-helper">Your goal and practice are saved on this device. Included sessions update progress automatically; the schedule remains anchored to your starting date.</p></HomeDialog> : null}</main>;
}

function useMemorizationPercentage() {
  const [progress] = useLocalState<Record<string, number>>('hifz-memorization-v1', {});
  const verses = chapters.reduce((sum, chapter) => sum + Math.min(chapter.total_verses, Math.max(0, Number(progress?.[`Chapter (114)-${chapter.id}`]) || 0)), 0);
  return (verses / 6236 * 100).toFixed(1);
}

export function MemorizationDetailPage({ onBack, manualSessions = NO_MANUAL_SESSIONS, onReview }: { onBack: () => void; manualSessions?: ManualSession[]; onReview?: () => void }) {
  const { sessions } = useRecitationSessions();
  const now = useCurrentDate();
  const stats = useMemo(() => getProgressStats(sessions, manualSessions, now), [sessions, manualSessions, now]);
  const [group, setGroup] = useState<'Chapter (114)' | 'Juz (30)' | 'Hizb (60)'>('Chapter (114)');
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<{ id: number; name: string; total: number; key: string } | null>(null);
  const [progress, setProgress] = useLocalState<Record<string, number>>('hifz-memorization-v1', {});
  const [amount, setAmount] = useState(0);
  const rows = group === 'Chapter (114)' ? chapters : Array.from({ length: group === 'Juz (30)' ? 30 : 60 }, (_, index) => ({ id: index + 1, transliteration: `${group.startsWith('Juz') ? 'Juz' : 'Hizb'} ${index + 1}`, translation: 'Mark your progress', total_verses: 0, type: 'meccan' as const, name: `${group.startsWith('Juz') ? 'الجزء' : 'الحزب'} ${(index + 1).toLocaleString('ar')}` }));
  return <main className="subpage memorization-detail"><SubpageHeader title="Memorization" onBack={onBack} right={<button className={`plain-icon ${editing ? 'active' : ''}`} type="button" onClick={() => setEditing(!editing)} aria-label={editing ? 'Finish editing progress' : 'Edit progress'}>{editing ? <Check size={27} /> : <Edit3 size={27} />}</button>} /><div className="subpage-scroll"><section className="memory-coverage-summary"><h2>Recorded practice coverage</h2><div className="memory-coverage-numbers"><span><strong>{stats.completedVerseKeys.length}</strong> complete verses</span><span><strong>{stats.memorizedVerseKeys.length}</strong> in memorization mode</span></div><p className="home-helper">Confirmed recitation and manually added records contribute to coverage. The marks below are your own assessment of memorization and stay separate.</p>{onReview ? <button className="home-secondary" type="button" onClick={onReview}>{stats.reviewQueue.length ? `Review ${stats.reviewQueue.length} words` : 'Open review'}</button> : null}</section><Segmented value={group} options={['Chapter (114)', 'Juz (30)', 'Hizb (60)']} onChange={setGroup} />{editing ? <p className="home-helper">Choose a portion to update your memorized verses. Your marks are saved on this device.</p> : null}<div className="chapter-progress-list">{rows.map((row) => { const key = `${group}-${row.id}`; const total = row.total_verses || 100; const count = Math.min(total, Math.max(0, Number(progress?.[key]) || 0)); const practiced = group === 'Chapter (114)' ? stats.completedVerseKeys.filter((key) => key.startsWith(`${row.id}:`)).length : 0; return <button type="button" key={row.id} onClick={() => { setSelected({ id: row.id, name: row.transliteration, total, key }); setAmount(count); }}><span className="chapter-number">{row.id}</span><span><b>{row.transliteration}</b><small>{row.total_verses ? <>{count} / {row.total_verses} self-marked<br />{practiced} complete verses practiced</> : `${count}% self-marked`}</small></span><strong dir="rtl">{row.name}</strong>{editing ? <span className="edit-circle">{count === total ? <Check size={16} /> : null}</span> : <ChevronDown size={22} />}<i className="chapter-progress-track"><em style={{ width: `${count / total * 100}%` }} /></i></button>; })}</div></div>{selected ? <HomeDialog title={selected.name} onClose={() => setSelected(null)}><form onSubmit={(event) => { event.preventDefault(); setProgress({ ...progress, [selected.key]: amount }); setSelected(null); }}><p>Mark what you have memorized based on your own assessment.</p>{group === 'Chapter (114)' ? <p className="home-helper">Saved practice covers {stats.completedVerseKeys.filter((key) => key.startsWith(`${selected.id}:`)).length} complete verses in this chapter. Recognition coverage does not change your marks.</p> : null}<label className="home-field">{group.startsWith('Chapter') ? `Memorized verses (of ${selected.total})` : 'Memorized percentage'}<input type="number" min={0} max={selected.total} required value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></label><div className="progress-choice-buttons"><button className="home-secondary" type="button" onClick={() => setAmount(0)}>Not memorized</button><button className="home-secondary" type="button" onClick={() => setAmount(selected.total)}>Fully memorized</button></div><button className="home-primary" type="submit">Save progress</button><p className="home-helper">Chapter, Juz and Hizb marks are tracked independently. These are your own marks, not an automatic assessment.</p></form></HomeDialog> : null}</main>;
}
