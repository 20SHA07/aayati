'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Edit3,
  Target,
  Flame,
  Fingerprint,
  Leaf,
  Mic2,
  Plus,
  Settings,
  Sparkles,
  UserCircle2,
  X,
  Moon,
  Sun,
} from 'lucide-react';
import { chapters } from './data';
import type { HomeTab, ManualSession } from './app-model';
import { Segmented, SubpageHeader, ToggleSettingRow } from './ui';
import { HomePage } from './home';
import { getGoalProgress, getProgressStats, getProgressStatsForPeriod, type RecitationSession } from './recitation-sessions';
import { goalBounds, goalQuantity, goalScheduleValid, rangeName } from './practice-tools';
import { useRecitationSessions } from './use-recitation-sessions';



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
  onReaderAt?: (chapter: number, verse: number, recitePrompt?: boolean) => void;
  onSessionOpen: (id: string) => void;
  onResumeSession: (id: string) => void;
  onReview: () => void;
  onTabChange: (tab: HomeTab) => void;
  onAccount: () => void;
  onSettings: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  onReader: () => void;
  onPractice?: () => void;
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
  return <span className="session-goal-progress"><span>{progress.upcoming ? `Starts ${new Date(goal.startAt || now).toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : `${progress.value} / ${progress.target} ${progress.unit} this period`}{progress.complete && !progress.upcoming ? <Check aria-hidden="true" size={16} aria-label="Period target reached" /> : null}</span><progress max={100} value={progress.percent} aria-label={`${goal.name}: ${percentLabel(progress.percent)} of current target`} /></span>;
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
  const closeRef = useRef(onClose);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => { element?.close(); if (closeTimer.current) clearTimeout(closeTimer.current); }; }, []);
  const requestClose = () => { if (closeTimer.current) return; setClosing(true); closeTimer.current = setTimeout(() => closeRef.current(), 240); };
  return <dialog ref={dialog} className={`home-dialog ${closing ? 'closing' : ''}`} aria-label={title} onCancel={(event) => { event.preventDefault(); requestClose(); }} onClick={(event) => { if (event.target === event.currentTarget) requestClose(); }} onAnimationEnd={(event) => { if (closing && event.target === dialog.current) { if (closeTimer.current) clearTimeout(closeTimer.current); closeRef.current(); } }}><div className="home-dialog-content"><header><h2>{title}</h2><button type="button" aria-label="Close" onClick={requestClose}><X aria-hidden="true" size={22} /></button></header>{children}</div></dialog>;
}

function HomeHeader({ onAccount, onSettings, darkMode, onToggleTheme }: Pick<HomePagesProps, 'onAccount' | 'onSettings' | 'darkMode' | 'onToggleTheme'>) {
  return (
    <header className="home-header">
      <div className="header-controls">
        <span className="header-spacer" />
        <button className="icon-btn" type="button" aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={darkMode ? 'Light mode' : 'Dark mode'} onClick={onToggleTheme}>{darkMode ? <Sun aria-hidden="true" size={20} /> : <Moon aria-hidden="true" size={20} />}</button>
          <button className="icon-btn" type="button" aria-label="Account" onClick={onAccount}><UserCircle2 aria-hidden="true" size={21} /></button>
        <button className="icon-btn" type="button" aria-label="Settings" onClick={onSettings}><Settings aria-hidden="true" size={20} /></button>
      </div>
    </header>
  );
}

function GoalBucket({ label, goals = [], onOpen, sessions, manualSessions, now }: { label: string; goals?: SavedGoal[]; onOpen: (goal: SavedGoal) => void; sessions: RecitationSession[]; manualSessions: ManualSession[]; now: Date }) {
  return <section className="goal-bucket">{goals.length ? goals.map((goal) => {
    const progress = getGoalProgress(goal, sessions, manualSessions, now);
    return <button className="framed-card goal-card" type="button" key={goal.id} onClick={() => onOpen(goal)}><span className="overline">{label}</span><span className="goal-card-name">{goal.name}</span><progress className="progress-bar" max={100} value={progress.percent} aria-label={`${goal.name}: ${percentLabel(progress.percent)} of current target`} /><small>{progress.upcoming ? `Starts ${new Date(goal.startAt || now).toLocaleString('en', { month: 'short', day: 'numeric' })}` : `${progress.value} / ${progress.target} ${progress.unit} · this ${goal.interval || 'day'}`}</small><ChevronRight aria-hidden="true" size={18} /></button>;
  }) : <p className="empty-card">No {label.toLowerCase()} goals</p>}</section>;
}

function GoalsPage({ onNewGoal, goals, onGoalsChange, onReader, sessions, manualSessions = NO_MANUAL_SESSIONS, now }: Pick<HomePagesProps, 'onNewGoal' | 'goals' | 'onGoalsChange' | 'onReader' | 'manualSessions'> & SessionData) {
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
      <header className="page-head"><div><h1>Plan</h1><p>Progress updates from the sessions included in each goal. Tap a goal for details.</p></div><button className="new-goal-cta" type="button" onClick={onNewGoal}><Plus aria-hidden="true" size={17} /> New goal</button></header><hr className="rule" />
      {active.length ? <section className="goals-section goal-buckets"><GoalBucket label="Current" goals={today} {...bucketProps} /><GoalBucket label="Upcoming" goals={upcoming} {...bucketProps} /></section> : <section className="goals-section plan-empty"><span className="plan-empty-icon" aria-hidden="true"><Target size={26} /></span><h2>No goals yet</h2><p>Set how much to memorize, review or recite each day or week. Your sessions fill the goal in automatically.</p><button className="primary-action" type="button" onClick={onNewGoal}><Plus aria-hidden="true" size={17} /> Create your first goal</button></section>}
      <details className="goal-archive"><summary><span><b>Archived</b><small>Goals you completed or are no longer working towards.</small></span><ChevronDown aria-hidden="true" size={20} /></summary><GoalBucket label="Archived" goals={goals.filter((goal) => goal.archived)} {...bucketProps} /></details>
      {selected ? <HomeDialog title="Your Goal" onClose={() => setSelected(null)}><div className="goal-progress-summary"><GoalProgress goal={selected} sessions={sessions} manualSessions={manualSessions} now={now} /><p>{selectedProgress?.totalValue} {selectedProgress?.unit} covered since this goal began.</p><small>{rangeName(selected.range || 'quran')} · {selectedProgress ? goalPeriodLabel(selectedProgress.periodStart, selectedProgress.periodEnd) : ''}</small></div><form onSubmit={save}><label className="home-field">Goal name<input required maxLength={80} value={selected.name} onChange={(event) => setSelected({ ...selected, name: event.target.value })} /></label><div className="home-field-pair"><label className="home-field">{selected.unit || 'Pages'} per period<input type="number" min={1} max={selectedQuantity} required value={selected.pages} onChange={(event) => setSelected({ ...selected, pages: Number(event.target.value) })} /></label><label className="home-field">Every {selected.interval || 'day'}(s)<input type="number" min={1} max={365} required value={selected.frequency} onChange={(event) => setSelected({ ...selected, frequency: Number(event.target.value) })} /></label></div><ToggleSettingRow title="Strict Quran order" description="Count words from the start of this range in order" value={!!selected.strict} onChange={(strict) => setSelected({ ...selected, strict })} /><ToggleSettingRow title="Recitation sessions" value={selected.recitation !== false} onChange={(recitation) => setSelected({ ...selected, recitation })} /><ToggleSettingRow title="Manually added sessions" value={selected.offPlatform !== false} onChange={(offPlatform) => setSelected({ ...selected, offPlatform })} /><p className="home-helper">Only complete {selected.unit || 'pages'} count. {selected.action === 'recite' ? 'Saved recitations and included manual records count.' : 'Only memorization-mode recitations and manual records marked as memorization count.'} Sample tests, reading and listening do not count. Your period stays anchored to the starting date.</p><button className="home-primary" type="submit" disabled={!selectedValid || (selected.recitation === false && selected.offPlatform === false)}>Save changes</button><button className="home-secondary" type="button" onClick={() => { setSelected(null); onReader(); }}>Open Quran reader</button><button className="home-secondary" type="button" onClick={() => { onGoalsChange?.(goals.map((goal) => goal.id === selected.id ? { ...goal, archived: !goal.archived } : goal)); setSelected(null); }}>{selected.archived ? 'Restore goal' : 'Archive goal'}</button></form></HomeDialog> : null}
    </main>
  );
}

function MemorizationPage({ onDetail, onGoalEditor, onManageGoals, onReview, goals, stats }: { onDetail: () => void; onGoalEditor: HomePagesProps['onGoalEditor']; onManageGoals: () => void; onReview: () => void; goals: SavedGoal[]; stats: ProgressStats }) {
  const percentage = useMemorizationPercentage();
  const memorizeGoal = goals.find((goal) => goal.action === 'memorize' && !goal.archived);
  const reviewGoal = goals.find((goal) => goal.action === 'review' && !goal.archived);
  return (
    <main className="tab-page memorization-page">
      <header className="page-head"><div><h1>Memorize</h1><p>Your own marks and recorded practice, saved on this device.</p></div></header><hr className="rule" />
      <div className="memo-layout">
      <button className="framed-card memo-marks-card" type="button" onClick={onDetail}><span className="overline">Memorization marks</span><strong>{percentage}%</strong><progress className="progress-bar" max={100} value={Math.min(100, Number(percentage) || 0)} aria-label={`${percentage}% of the Quran marked as memorized`} /><hr className="rule" /><small>Mark verses as memorized by chapter, juz, or hizb.</small><ChevronRight aria-hidden="true" size={18} /></button>
      <div className="memo-side">
      <div className="stat-grid memo-stat-grid">
        <button className="stat-tile" type="button" onClick={onDetail}><small>Practised verses</small><strong>{stats.memorizedVerseKeys.length}</strong></button>
        <button className="stat-tile" type="button" onClick={onReview}><small>Words to review</small><strong>{stats.reviewQueue.length}</strong></button>
      </div>
      <p className="home-helper">Practice coverage is tracked separately from your own memory marks. It is not an assessment of mastery.</p>
      <div className="section-title-row"><h2>Goals</h2></div>
      <button className="list-row" type="button" onClick={() => memorizeGoal ? onManageGoals() : onGoalEditor('memorize', 'memorization')}><span className="list-row-icon"><Sparkles aria-hidden="true" size={18} /></span><span className="list-row-copy"><b>Memorization goal</b><small>{memorizeGoal?.name || 'Not set'}</small></span><ChevronRight aria-hidden="true" size={18} /></button>
      <button className="list-row" type="button" onClick={() => reviewGoal ? onManageGoals() : onGoalEditor('review', 'review')}><span className="list-row-icon"><BookOpen aria-hidden="true" size={18} /></span><span className="list-row-copy"><b>Review goal</b><small>{reviewGoal?.name || 'Not set'}</small></span><ChevronRight aria-hidden="true" size={18} /></button>
      </div>
      </div>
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
  return <section className="card refined-chart session-chart"><div className="analytics-heading"><h2>{title === 'Verses' ? 'Verses Practiced' : title}</h2><label className="chart-range-control"><span className="sr-only">{title} date range</span><select value={range} onChange={(event) => setRange(event.target.value)}>{ranges.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={18} aria-hidden="true" /></label></div><div className="chart-canvas"><div className="chart-axis-labels" aria-hidden="true">{ticks.map((tick, index) => <span key={index}>{title === 'Engagement' ? durationLabel(tick) : tick}</span>)}</div><div className="chart-plot"><div className="chart-grid-lines" aria-hidden="true"><i /><i /><i /><i /><i /></div><div className="mini-bars">{bins.map((bin) => <div key={bin.key} title={`${bin.label}: ${title === 'Engagement' ? durationLabel(bin.value) : `${bin.value} complete verses`}`}><i aria-hidden="true" style={{ height: bin.value ? `${Math.max(1, bin.value / maximum * 100)}%` : 0 }} /><small aria-hidden="true">{bin.label}</small><span className="sr-only">{bin.label}: {title === 'Engagement' ? durationLabel(bin.value) : `${bin.value} complete verses`}</span></div>)}</div></div></div><p className="home-helper">{title === 'Verses' ? 'Complete verses per day, including manual records. Revisiting a verse on another day counts as practice again.' : 'Active practice time from saved recitations and manual records, grouped by the date each recording segment starts.'}</p></section>;
}

function ActivityPage(props: Pick<HomePagesProps, 'onStreak' | 'onAddSession' | 'onReminders' | 'onSettings' | 'manualSessions' | 'onSessionsChange' | 'onReader' | 'onReaderAt' | 'onSessionOpen' | 'onResumeSession' | 'onReview'> & SessionData) {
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
  const streakDays = Array.from({ length: 7 }, (_, index) => { const day = new Date(props.now); day.setDate(day.getDate() - 6 + index); const key = dateKey(day); return { key, active: props.stats.days.some((item) => item.date === key && item.sessions > 0), today: index === 6 }; });
  return (
    <main className="tab-page activity-page real-activity-page">
      <header className="page-head"><div><h1>Activity</h1><p>Your saved practice, sessions, and streaks.</p></div></header><hr className="rule" />
      <div className="stat-grid activity-top-stats">
        <button className="stat-tile" type="button" onClick={props.onStreak} aria-label={`Streak, ${props.stats.currentStreak} days. Longest ${props.stats.longestStreak} days. View streak details`}><small>Streak</small><strong>{props.stats.currentStreak} {props.stats.currentStreak === 1 ? 'day' : 'days'}</strong><small>Longest {props.stats.longestStreak} {props.stats.longestStreak === 1 ? 'day' : 'days'}</small><span className="streak-dots" aria-hidden="true">{streakDays.map((day) => <i key={day.key} className={`${day.active ? 'filled' : ''} ${day.today ? 'today' : ''}`} />)}</span></button>
        <button className="stat-tile" type="button" onClick={() => setHistoryOpen(true)}><small>{props.sessions.filter((session) => session.kind === 'sample').length ? 'Sessions saved · includes labelled sample tests' : 'Sessions saved'}</small><strong>{records.length}</strong></button>
        <button className="stat-tile activity-extra-tile" type="button" onClick={() => setHistoryOpen(true)}><small>Practice time</small><strong>{durationLabel(props.stats.durationSeconds)}</strong></button>
        <button className="stat-tile activity-extra-tile" type="button" onClick={() => setHistoryOpen(true)}><small>Quran covered</small><strong>{percentLabel(props.stats.completionPercent)}</strong></button>
      </div>
      <div className="activity-layout">
      <section className="card activity-tracker"><h2>Activity Tracker</h2><div className="tracker-calendar real-calendar"><header><button type="button" aria-label="Previous month" onClick={() => changeMonth(-1)}><ChevronLeft aria-hidden="true" size={23} /></button><b>{monthName}</b><button type="button" aria-label="Next month" disabled={month.getFullYear() === props.now.getFullYear() && month.getMonth() === props.now.getMonth()} onClick={() => changeMonth(1)}><ChevronRight aria-hidden="true" size={23} /></button></header><div className="calendar-weekdays" aria-hidden="true">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <span key={day}>{day}</span>)}</div><div className="calendar-days">{Array.from({ length: month.getDay() }, (_, index) => <span key={`blank-${index}`} />)}{Array.from({ length: dayCount }, (_, index) => { const date = new Date(month.getFullYear(), month.getMonth(), index + 1); const key = dateKey(date); const activity = props.stats.days.find((day) => day.date === key); const active = !!activity?.sessions; return <button type="button" key={key} aria-pressed={heatDay === key} className={`${active ? 'has-activity' : ''} ${key === todayKey ? 'is-today' : ''}`} disabled={key > todayKey} aria-label={`${date.toLocaleDateString('en', { month: 'long', day: 'numeric' })}: ${active ? `${activity.sessions} sessions, ${durationLabel(activity.durationSeconds)}` : 'no recorded practice'}`} onClick={() => setHeatDay(key)}>{index + 1}{active ? <i aria-hidden="true" /> : null}</button>; })}</div><p className="tracker-selection" role="status">{heatDay ? `${dateFromKey(heatDay).toLocaleDateString('en', { month: 'short', day: 'numeric' })}: ${selectedDay ? `${selectedDay.sessions} ${selectedDay.sessions === 1 ? 'session' : 'sessions'} · ${durationLabel(selectedDay.durationSeconds)} · ${selectedDay.completedVerses} complete verses` : 'No recorded practice'}` : 'Select a day to view your practice.'}</p></div></section>
      <div className="activity-charts">
      <ActivityChart title="Verses" stats={props.stats} now={props.now} />
      <ActivityChart title="Engagement" stats={props.stats} now={props.now} />
      </div>
      <section className="card statistics-card activity-stats"><h2>Statistics</h2><div className="statistics-content"><div className="period-tabs" role="group" aria-label="Statistics period">{periods.map((item) => <button aria-pressed={period === item} className={period === item ? 'active' : ''} type="button" key={item} onClick={() => setPeriod(item)}>{item}</button>)}</div><div className="stats-list">{statistics.map(([label, value], index) => <div key={label}><b>{value}</b><span aria-hidden="true">{index === 0 ? <Clock3 /> : index === 1 || index === 4 ? <BookOpen /> : index === 6 ? <Flame /> : <Mic2 />}</span><small>{label}</small></div>)}</div></div><p className="home-helper">Unique coverage within the selected period. Recording segments count on their starting date. Manual records count as reported; sample tests are excluded. Memory practice tracks recitation in memorization mode, not mastery.</p></section>
      </div>
      {historyOpen ? <HomeDialog title="Session History" onClose={() => setHistoryOpen(false)}><div className="session-history-filters" role="group" aria-label="Session type">{['All', 'Recitations', 'Manual', 'Samples'].map((kind) => <button type="button" key={kind} aria-pressed={historyKind === kind} onClick={() => setHistoryKind(kind)}>{kind}</button>)}</div><p className="home-helper">Sample tests are kept separate from real progress and goals.</p><div className="session-history-list">{shownRecords.map((record) => record.type === 'recitation' ? <button type="button" key={record.session.id} onClick={() => { setHistoryOpen(false); props.onSessionOpen(record.session.id); }}><Mic2 aria-hidden="true" size={23} /><span><b>{sessionLabel(record.session)}</b><small>{sessionMode(record.session)} · {sessionState(record.session)}</small><small>{durationLabel(record.session.durationSeconds)} · {new Date(record.session.startedAt).toLocaleDateString()}</small></span><ChevronRight aria-hidden="true" size={21} /></button> : <button type="button" key={record.session.id} onClick={() => { setHistoryOpen(false); setSelectedSession(record.session); }}><Leaf aria-hidden="true" size={23} /><span><b>{passageLabel(record.session.startVerse, record.session.endVerse)}</b><small>Manually added · {record.session.memory ? 'Memorization' : 'Recitation'}</small><small>{durationLabel(record.session.duration * 60)} · {new Date(record.session.startedAt).toLocaleDateString()}</small></span><ChevronRight aria-hidden="true" size={21} /></button>)}</div>{!shownRecords.length ? <div className="session-empty"><BookOpen aria-hidden="true" size={30} /><p>{records.length ? 'No sessions match this filter.' : 'Your saved practice will appear here.'}</p></div> : null}</HomeDialog> : null}
      {removedSession ? <div className="home-undo" role="status">Session removed.<button type="button" onClick={() => { props.onSessionsChange?.([removedSession, ...manualSessions.filter((item) => item.id !== removedSession.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt))); setRemovedSession(null); }}>Undo</button></div> : null}
      {selectedSession ? <HomeDialog title="Manual Session" onClose={() => setSelectedSession(null)}><div className="home-info-card"><strong>{durationLabel(selectedSession.duration * 60)}</strong><span>{passageLabel(selectedSession.startVerse, selectedSession.endVerse)}</span><span>{new Date(selectedSession.startedAt).toLocaleString()}</span><span>{selectedSession.memory ? 'Memorization practice' : 'Off-platform recitation'}</span></div><p className="home-helper">You added this session manually. Its verse range and time contribute to progress as reported.</p><button className="home-secondary" type="button" onClick={() => { const [chapter, verse] = selectedSession.startVerse.split(':').map(Number); setSelectedSession(null); if (props.onReaderAt) props.onReaderAt(chapter, verse); else props.onReader(); }}>Open this passage</button>{props.onSessionsChange ? <button className="home-secondary" type="button" onClick={() => { props.onSessionsChange?.(manualSessions.filter((session) => session.id !== selectedSession.id)); setRemovedSession(selectedSession); setSelectedSession(null); }}>Remove session</button> : null}</HomeDialog> : null}
    </main>
  );
}

export function HomePages(props: HomePagesProps) {
  const { sessions, ready, storageError } = useRecitationSessions();
  const now = useCurrentDate();
  const manualSessions = props.manualSessions || NO_MANUAL_SESSIONS;
  const stats = useMemo(() => getProgressStats(sessions, manualSessions, now), [sessions, manualSessions, now]);
  const sessionData = { sessions, stats, now };
  return (
    <>
      {props.activeTab !== 'Home' ? <HomeHeader onAccount={props.onAccount} onSettings={props.onSettings} darkMode={props.darkMode} onToggleTheme={props.onToggleTheme} /> : null}
      <div id="home-tab-panel" role="tabpanel" aria-label={props.activeTab} key={props.activeTab}>
      {storageError ? <p className="home-storage-warning" role="alert">{storageError}</p> : null}
      {!ready ? <p className="home-storage-loading" role="status">Loading your saved practice…</p> : null}
      {props.activeTab === 'Home' ? <HomePage {...props} {...sessionData} /> : null}
      {props.activeTab === 'Plan' ? <GoalsPage {...props} {...sessionData} /> : null}
      {props.activeTab === 'Memorize' ? <MemorizationPage goals={props.goals} stats={stats} onReview={props.onReview} onDetail={props.onMemorizationDetail} onGoalEditor={props.onGoalEditor} onManageGoals={() => props.onTabChange('Plan')} /> : null}
      {props.activeTab === 'Activity' ? <ActivityPage {...props} {...sessionData} /> : null}
      </div>
    </>
  );
}

type Suggestion = { name: string; range: 'baqarah' | 'amma' };
const suggestedGoals: Suggestion[] = [{ name: 'Surah Baqarah Challenge', range: 'baqarah' }, { name: 'Juz Amma Challenge', range: 'amma' }];
function Suggestions({ onSelect }: { onSelect: (suggestion: Suggestion) => void }) {
  return <div className="suggestion-list">{suggestedGoals.map((suggestion, index) => <button className="list-row" type="button" key={suggestion.name} onClick={() => onSelect(suggestion)}><span className="list-row-icon">{index ? <BookOpen aria-hidden="true" size={18} /> : <Sparkles aria-hidden="true" size={18} />}</span><span className="list-row-copy"><b>{suggestion.name}</b><small>A little each day, a lasting routine.</small></span><ChevronRight aria-hidden="true" size={18} /></button>)}</div>;
}

export function NewGoalPage({ onBack, onCustom }: { onBack: () => void; onCustom: () => void }) {
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  function customize() { if (suggestion) { try { window.sessionStorage.setItem('hifz-goal-suggestion', JSON.stringify(suggestion)); } catch { /* Suggestions are optional. */ } setSuggestion(null); onCustom(); } }
  return <main className="subpage goal-intro-page"><SubpageHeader title="New goal" onBack={onBack} /><div className="subpage-scroll"><section className="framed-card girih-wash goal-hero"><span className="overline">Intention</span><h2>Bismillah</h2><p>Musa, let&apos;s set your intention for a new goal.</p><p className="goal-hero-arabic" dir="rtl" lang="ar">أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ أَدْوَمُهَا وَإِنْ قَلَّ</p><blockquote>&ldquo;The most beloved deeds to Allah are those that are consistent, even if they are small.&rdquo;</blockquote><small className="overline">Sahih al-Bukhari 6464</small></section><button className="primary-action" type="button" onClick={onCustom}>Create a custom plan</button><section className="suggestions-block"><h2>Suggestions</h2><p>Suggested goals to get started quickly.</p><Suggestions onSelect={setSuggestion} /></section></div>{suggestion ? <HomeDialog title={suggestion.name} onClose={() => setSuggestion(null)}><p>Review two pages each day. Adjust the pace and schedule before committing.</p><button className="home-primary" type="button" onClick={customize}>Customize this goal</button></HomeDialog> : null}</main>;
}

type GoalDraft = Required<Omit<SavedGoal, 'id' | 'archived'>>;
function localDateTime() { const date = new Date(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); }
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
  return <div className="commit-section"><h2>Confirm</h2><button className={`fingerprint-commit ${holding ? 'holding' : ''}`} type="button" disabled={disabled} aria-label="Hold for one second to create this goal" onPointerDown={(event) => { if (!event.isPrimary || event.button !== 0 || disabled) return; event.currentTarget.setPointerCapture(event.pointerId); start(); }} onPointerUp={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={(event) => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); start(); } }} onKeyUp={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); cancel(); } }} onBlur={cancel} onClick={() => { if (!fired.current) setHint('Keep holding for one second to create your goal.'); }}><Fingerprint aria-hidden="true" size={70} strokeWidth={1.6} /></button><b>Press and hold</b><small>one second to commit</small><p role="status">{hint || (disabled ? 'Choose a valid portion and at least one included session type.' : 'You can also hold Enter or Space.')}</p></div>;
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
    <section className="card intention-builder">
      <label className="intention-line goal-name-line"><span>Goal Name</span><input aria-label="Goal name" value={draft.name} maxLength={80} placeholder="Goal Name" onChange={(event) => patch({ name: event.target.value })} /></label>
      <div className="intention-line"><span>Action <CircleHelp aria-hidden="true" size={16} /></span><p>I intend to <select aria-label="Goal action" value={draft.action} onChange={(event) => patch({ action: event.target.value as GoalDraft['action'] })}><option value="memorize">memorize</option><option value="review">review</option><option value="recite">recite</option></select></p></div>
      <div className="intention-line"><span>Portion <CircleHelp aria-hidden="true" size={16} /></span><p><input aria-label="Portion amount" type="number" min={1} max={quantity} value={draft.pages || ''} onChange={(event) => patch({ pages: Number(event.target.value) })} /><select aria-label="Portion unit" value={draft.unit} onChange={(event) => patch({ unit: event.target.value as GoalDraft['unit'] })}><option value="pages">pages</option>{draft.range !== 'pages' ? <option value="verses">verses</option> : null}</select> from</p></div>
      <div className="intention-line"><span>Range <CircleHelp aria-hidden="true" size={16} /></span><p><select aria-label="Goal range" value={draft.range} onChange={(event) => chooseRange(event.target.value as GoalDraft['range'])}><option value="quran">the Quran</option><option value="baqarah">Al-Baqarah</option><option value="amma">Juz Amma</option><option value="pages">selected pages</option></select></p></div>
      {draft.range === 'pages' ? <div className="page-range-fields"><label>First page<input aria-label="First page" type="number" min={1} max={604} value={draft.firstPage} onChange={(event) => patch({ firstPage: Number(event.target.value) })} /></label><label>Last page<input aria-label="Last page" type="number" min={draft.firstPage} max={604} value={draft.lastPage} onChange={(event) => patch({ lastPage: Number(event.target.value) })} /></label></div> : null}
      <div className="intention-line schedule-line"><span>Schedule <CircleHelp aria-hidden="true" size={16} /></span><p>every <input aria-label="Schedule frequency" type="number" min={1} max={365} value={draft.frequency || ''} onChange={(event) => patch({ frequency: Number(event.target.value) })} /><select aria-label="Schedule interval" value={draft.interval} onChange={(event) => patch({ interval: event.target.value as GoalDraft['interval'] })}><option value="day">day</option><option value="week">week</option></select></p></div>
    </section>
    <div className="goal-editor-options">
    <section className="card editor-panel"><button className="editor-accordion" type="button" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}><b>Advanced settings</b><ChevronDown aria-hidden="true" className={advanced ? 'rotated' : ''} size={24} /></button>{advanced ? <div className="advanced-settings"><h3>Starting time</h3><label className="home-field inline-datetime">Start<input aria-label="Starting time" type="datetime-local" required value={draft.startAt} onChange={(event) => patch({ startAt: event.target.value })} /></label><h3>Progress</h3><ToggleSettingRow title="Strict order" description="Count words in Quran order, from the start of this range" value={draft.strict} onChange={(value) => patch({ strict: value })} /><h3>Included sessions</h3><ToggleSettingRow title="Recitation sessions" value={draft.recitation} onChange={(value) => patch({ recitation: value })} /><ToggleSettingRow title="Off platform sessions" value={draft.offPlatform} onChange={(value) => patch({ offPlatform: value })} /><p className="settings-note">Saved recitations and manual records are the supported sources. For memorize and review goals, only memorization-mode sessions count. Sample tests, reading and listening are excluded. Only complete pages or verses count, with no rounding up.</p><p className="settings-note">Your schedule stays anchored to its starting date. Missed periods do not shift the schedule or increase a later target. Archive a finished goal and create another when you want to begin again.</p></div> : null}</section>
    <section className="card editor-panel"><button className="editor-accordion" type="button" aria-expanded={suggestionsOpen} onClick={() => setSuggestionsOpen(!suggestionsOpen)}><b>Suggestions</b><ChevronDown aria-hidden="true" className={suggestionsOpen ? 'rotated' : ''} size={24} /></button>{suggestionsOpen ? <Suggestions onSelect={(suggestion) => patch({ range: suggestion.range, name: suggestion.name, pages: 2, unit: 'pages' })} /> : null}</section>
    </div>
    <section className="card plan-preview"><h2>Preview your plan</h2><div className="plan-summary"><p>{sessions} Sessions</p><p>{draft.pages || '—'} {draft.unit} / {draft.frequency > 1 ? `${draft.frequency} ` : ''}{draft.interval}{draft.frequency > 1 ? 's' : ''}</p><p>{calendarDuration(new Date(draft.startAt || new Date()), finishDate)} ({finishDate.toLocaleDateString('en', { month: 'short', day: 'numeric' })})</p><button type="button" onClick={() => setPlanOpen(true)}>View customized plan</button></div></section>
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
  return <main className="subpage memorization-detail"><SubpageHeader title="Memorization" onBack={onBack} right={<button className={`plain-icon ${editing ? 'active' : ''}`} type="button" onClick={() => setEditing(!editing)} aria-label={editing ? 'Finish editing progress' : 'Edit progress'}>{editing ? <Check aria-hidden="true" size={27} /> : <Edit3 aria-hidden="true" size={27} />}</button>} /><div className="subpage-scroll"><section className="memory-coverage-summary"><h2>Recorded practice coverage</h2><div className="memory-coverage-numbers"><span><strong>{stats.completedVerseKeys.length}</strong> complete verses</span><span><strong>{stats.memorizedVerseKeys.length}</strong> in memorization mode</span></div><p className="home-helper">Confirmed recitation and manually added records contribute to coverage. The marks below are your own assessment of memorization and stay separate.</p>{onReview ? <button className="home-secondary" type="button" onClick={onReview}>{stats.reviewQueue.length ? `Review ${stats.reviewQueue.length} words` : 'Open review'}</button> : null}</section><Segmented value={group} options={['Chapter (114)', 'Juz (30)', 'Hizb (60)']} onChange={setGroup} />{editing ? <p className="home-helper">Choose a portion to update your memorized verses. Your marks are saved on this device.</p> : null}<div className="chapter-progress-list">{rows.map((row) => { const key = `${group}-${row.id}`; const total = row.total_verses || 100; const count = Math.min(total, Math.max(0, Number(progress?.[key]) || 0)); const practiced = group === 'Chapter (114)' ? stats.completedVerseKeys.filter((key) => key.startsWith(`${row.id}:`)).length : 0; return <button type="button" key={row.id} onClick={() => { setSelected({ id: row.id, name: row.transliteration, total, key }); setAmount(count); }}><span className="chapter-number">{row.id}</span><span><b>{row.transliteration}</b><small>{row.total_verses ? <>{count} / {row.total_verses} self-marked<br />{practiced} complete verses practiced</> : `${count}% self-marked`}</small></span>{group === 'Chapter (114)' ? <strong className="surah-glyph" role="img" aria-label={row.name}>{`surah${String(row.id).padStart(3, '0')}`}</strong> : <strong dir="rtl">{row.name}</strong>}{editing ? <span className="edit-circle">{count === total ? <Check aria-hidden="true" size={16} /> : null}</span> : <ChevronDown aria-hidden="true" size={22} />}<i className="chapter-progress-track"><em style={{ width: `${count / total * 100}%` }} /></i></button>; })}</div></div>{selected ? <HomeDialog title={selected.name} onClose={() => setSelected(null)}><form onSubmit={(event) => { event.preventDefault(); setProgress({ ...progress, [selected.key]: amount }); setSelected(null); }}><p>Mark what you have memorized based on your own assessment.</p>{group === 'Chapter (114)' ? <p className="home-helper">Saved practice covers {stats.completedVerseKeys.filter((key) => key.startsWith(`${selected.id}:`)).length} complete verses in this chapter. Recognition coverage does not change your marks.</p> : null}<label className="home-field">{group.startsWith('Chapter') ? `Memorized verses (of ${selected.total})` : 'Memorized percentage'}<input type="number" min={0} max={selected.total} required value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></label><div className="progress-choice-buttons"><button className="home-secondary" type="button" onClick={() => setAmount(0)}>Not memorized</button><button className="home-secondary" type="button" onClick={() => setAmount(selected.total)}>Fully memorized</button></div><button className="home-primary" type="submit">Save progress</button><p className="home-helper">Chapter, Juz and Hizb marks are tracked independently. These are your own marks, not an automatic assessment.</p></form></HomeDialog> : null}</main>;
}
