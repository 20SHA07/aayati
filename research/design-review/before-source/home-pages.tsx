'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Edit3,
  ExternalLink,
  Flame,
  Headphones,
  Leaf,
  Mic2,
  Network,
  Plus,
  Settings,
  Sparkles,
  Target,
  Trophy,
  UserCircle2,
} from 'lucide-react';
import { chapters, heatLevels, weeklyBars } from './data';
import type { HomeTab } from './app-model';
import { BrandMark, SectionTitle, Segmented, SubpageHeader, ToggleSettingRow } from './ui';

const homeTabs: HomeTab[] = ['Dashboard', 'Goals', 'Memorization', 'Activity', 'Community'];

export type SavedGoal = {
  id: string;
  name: string;
  action: 'memorize' | 'review';
  pages: number;
  frequency: number;
};

type HomePagesProps = {
  activeTab: HomeTab;
  goals: SavedGoal[];
  onTabChange: (tab: HomeTab) => void;
  onAccount: () => void;
  onSettings: () => void;
  onReader: () => void;
  onPremium: () => void;
  onStreak: () => void;
  onAddSession: () => void;
  onNewGoal: () => void;
  onMemorizationDetail: () => void;
  onGoalEditor: (intent: 'memorize' | 'review', origin: 'memorization' | 'review') => void;
};

function HomeHeader({ activeTab, onTabChange, onAccount, onSettings, onReader }: Pick<HomePagesProps, 'activeTab' | 'onTabChange' | 'onAccount' | 'onSettings' | 'onReader'>) {
  return (
    <header className="home-header">
      <div className="header-controls">
        <button type="button" aria-label="Open Quran reader" onClick={onReader}><ArrowLeft size={19} /></button>
        <BrandMark />
        <span className="header-spacer" />
        <button type="button" aria-label="Account" onClick={onAccount}><UserCircle2 size={21} /></button>
        <button type="button" aria-label="Settings" onClick={onSettings}><Settings size={20} /></button>
      </div>
      <nav className="home-tabs" aria-label="Main sections">
        {homeTabs.map((tab) => <button className={activeTab === tab ? 'active' : ''} key={tab} onClick={() => onTabChange(tab)} type="button">{tab}</button>)}
      </nav>
    </header>
  );
}

function StreakCard({ onOpen, onAdd }: { onOpen: () => void; onAdd: () => void }) {
  const days = ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu'];
  return (
    <div className="streak-card" role="button" tabIndex={0} onClick={onOpen} onKeyDown={(event) => { if (event.key === 'Enter') onOpen(); }}>
      <span className="streak-flame"><Flame size={22} fill="currentColor" /></span>
      <span className="streak-center">
        <span className="week-days">{days.map((day, index) => <small key={day} className={index === 3 ? 'current-day' : ''}>{day}</small>)}</span>
        <span className="week-diamonds">{days.map((day, index) => <i key={day} className={index === 3 ? 'filled' : index === 4 ? 'today' : ''} />)}</span>
        <span className="streak-meta"><b>1 Day</b><small>Longest Streak <strong>1 Day</strong></small></span>
      </span>
      <span className="streak-actions">
        <button type="button" aria-label="Streak reminders" onClick={(event) => event.stopPropagation()}><Bell size={17} /></button>
        <button type="button" aria-label="Add session" onClick={(event) => { event.stopPropagation(); onAdd(); }}><Plus size={14} /></button>
      </span>
    </div>
  );
}

function Highlights() {
  return (
    <div className="horizontal-cards" aria-label="Highlights">
      <button className="highlight-card testing" type="button">
        <span className="highlight-kicker"><b>Product</b><small>• Testing Mode</small></span>
        <span className="bubble-art" aria-hidden="true"><i /><i /><i /></span>
        <strong>New Feature</strong><p>Test your memorization randomly from anywhere in the Quran.</p>
        <span className="highlight-link">TEST YOURSELF NOW! <ExternalLink size={12} /></span>
      </button>
      <button className="highlight-card video" type="button">
        <span className="highlight-kicker"><b>YouTube</b><small>• Study</small></span><span className="video-art"><Headphones size={42} /></span>
        <strong>Build a Quran habit that lasts</strong><p>A guided look at building a lasting Quran routine.</p>
        <span className="highlight-link">WATCH VIDEO <ExternalLink size={12} /></span>
      </button>
      <button className="highlight-card badge" type="button">
        <span className="highlight-kicker"><b>Achievement</b><small>• Earned</small></span><span className="badge-art"><Trophy size={45} /></span>
        <strong>Committed</strong><p>You completed your first daily recitation goal.</p>
        <span className="highlight-link">VIEW BADGE <ChevronRight size={12} /></span>
      </button>
    </div>
  );
}

export function GroupCard() {
  return (
    <div className="group-card">
      <Network size={31} />
      <p className="arabic-quote" dir="rtl">وَفِي ذَٰلِكَ فَلْيَتَنَافَسِ الْمُتَنَافِسُونَ</p>
      <blockquote>&ldquo;And in that let the competitors compete.&rdquo; <span>(Quran 83:26)</span></blockquote>
      <p>Join or start a group and compete with family and friends to see who reads the most on the leaderboard.</p>
      <button type="button">JOIN A GROUP</button><button type="button">CREATE A GROUP</button>
    </div>
  );
}

function ProgressGrid({ onMemorization }: { onMemorization: () => void }) {
  return (
    <div className="progress-grid">
      <button type="button"><span><Leaf size={18} /></span><small>Completion</small><strong>0%</strong></button>
      <button type="button" onClick={onMemorization}><span><Target size={18} /></span><small>Memorization</small><strong>0.2%</strong></button>
      <button type="button"><span><Clock3 size={18} /></span><small>Engagement</small><strong>06:27</strong></button>
      <button type="button"><span><Mic2 size={18} /></span><small>Verses Recited</small><strong>60</strong></button>
    </div>
  );
}

function AchievementRow() {
  return (
    <div className="achievement-row">
      <button type="button"><span className="medal one">1</span><small>Committed 1</small></button>
      <button type="button"><span className="medal rocket">↟</span><small>Start Memorizing</small></button>
    </div>
  );
}

function DashboardPage({ onPremium, onStreak, onAddSession, onNewGoal, onMemorizationDetail }: Pick<HomePagesProps, 'onPremium' | 'onStreak' | 'onAddSession' | 'onNewGoal' | 'onMemorizationDetail'>) {
  return (
    <main className="dashboard-page">
      <section className="welcome-block">
        <div className="greeting-row"><h1>Salam, Musa!</h1><button className="trial-badges" type="button" aria-label="View Premium" onClick={onPremium}><span>🎁</span><span className="trial-days">7</span><b>PREMIUM</b><i>✓</i></button></div>
        <p>You are currently in a free trial of Hifz Premium with 7 days remaining.</p>
      </section>
      <StreakCard onOpen={onStreak} onAdd={onAddSession} />
      <section className="dashboard-section"><SectionTitle title="Highlights" /><Highlights /></section>
      <section className="dashboard-section">
        <SectionTitle title="Today’s Goals" action="See All" />
        <button className="start-goal" type="button" onClick={onNewGoal}>START A NEW GOAL <Plus size={16} /></button>
        <button className="goal-row" type="button"><span className="goal-sun">☀</span><span><b>Ayah a Day.</b><small>Al-Fath 15</small></span><ChevronRight size={18} /></button>
      </section>
      <section className="dashboard-section"><SectionTitle title="My Groups" action="See All" /><GroupCard /></section>
      <section className="dashboard-section"><SectionTitle title="Progress" /><ProgressGrid onMemorization={onMemorizationDetail} /></section>
      <section className="dashboard-section">
        <SectionTitle title="Activity" action="See All" />
        <button className="activity-row" type="button"><span className="activity-icon"><Leaf size={19} /></span><span><small>Memorization</small><b>Al-Baqarah 30</b><em><Clock3 size={11} /> 0 min · 1 verse</em></span><ChevronRight size={18} /><footer><small>AUGUST 23, 2026 10:00PM – 10:00PM</small><b>Load Session</b></footer></button>
      </section>
      <section className="dashboard-section"><SectionTitle title="Achievements" action="See All" /><AchievementRow /></section>
      <button className="help-link" type="button"><CircleHelp size={17} /> Help Center</button>
    </main>
  );
}

function GoalBucket({ label, goals = [] }: { label: string; goals?: SavedGoal[] }) {
  return <section className="goal-bucket"><small>{label}</small>{goals.length ? goals.map((goal) => <button className="memo-goal-card" type="button" key={goal.id}><span className="goal-type-icon">{goal.action === 'memorize' ? <Target size={19} /> : <BookOpen size={19} />}</span><span><b>{goal.name}</b><small>{goal.action === 'memorize' ? 'Memorize' : 'Review'} · {goal.pages} {goal.pages === 1 ? 'page' : 'pages'} every {goal.frequency === 1 ? 'day' : `${goal.frequency} days`}</small></span><ChevronRight size={17} /></button>) : <div>None</div>}</section>;
}

function GoalsPage({ onNewGoal, goals }: { onNewGoal: () => void; goals: SavedGoal[] }) {
  const [archivedOpen, setArchivedOpen] = useState(false);
  return (
    <main className="tab-page goals-page">
      <button className="start-goal" type="button" onClick={onNewGoal}>START A NEW GOAL <Plus size={16} /></button>
      <section className="goals-section"><h1>Active</h1><p>Goals you are trying to complete. Swipe right on a goal to modify.</p><GoalBucket label="TODAY’S GOALS" goals={goals} /><GoalBucket label="UPCOMING GOALS" /></section>
      <button className="accordion-title" type="button" onClick={() => setArchivedOpen((value) => !value)}><span><b>Archived</b><small>Goals you completed or are no longer working towards.</small></span><ChevronDown className={archivedOpen ? 'rotated' : ''} size={18} /></button>
      {archivedOpen ? <div className="empty-wide">None</div> : null}
    </main>
  );
}

function MemorizationPage({ onDetail, onGoalEditor }: { onDetail: () => void; onGoalEditor: HomePagesProps['onGoalEditor'] }) {
  const [memoOpen, setMemoOpen] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(true);
  return (
    <main className="tab-page memorization-page">
      <button className="completion-card" type="button" onClick={onDetail}><span><small>Memorization Completion</small><strong>0.2%</strong></span><ChevronRight size={19} /><i><em /></i></button>
      <h1 className="page-section-title">Goals</h1>
      <section className="memo-goal-block">
        <button className="accordion-title" type="button" onClick={() => setMemoOpen(!memoOpen)}><span><b>Memorization</b><small>Build your new memorization routine.</small></span><ChevronDown className={memoOpen ? 'rotated' : ''} size={18} /></button>
        {memoOpen ? <button className="memo-goal-card" type="button" onClick={() => onGoalEditor('memorize', 'memorization')}><span className="goal-type-icon"><Target size={19} /></span><span><b>Memorization Goal</b><small>Not Set</small></span><Plus size={17} /></button> : null}
      </section>
      <section className="memo-goal-block">
        <button className="accordion-title" type="button" onClick={() => setReviewOpen(!reviewOpen)}><span><b>Review</b><small>Keep memorized portions strong.</small></span><ChevronDown className={reviewOpen ? 'rotated' : ''} size={18} /></button>
        {reviewOpen ? <button className="memo-goal-card" type="button" onClick={() => onGoalEditor('review', 'review')}><span className="goal-type-icon"><BookOpen size={19} /></span><span><b>Review Goal</b><small>Not Set</small></span><Plus size={17} /></button> : null}
      </section>
    </main>
  );
}

function MiniBars({ values }: { values: number[] }) {
  return <div className="mini-bars">{values.map((value, index) => <i key={`${value}-${index}`} style={{ height: `${Math.max(8, value)}%` }} className={index === values.length - 2 ? 'hot' : ''} />)}</div>;
}

function ActivityPage({ onStreak }: { onStreak: () => void }) {
  const ranges = ['Last 7 Days', 'Last 90 Days', 'Weekly', 'Monthly'];
  const charts = ['Pages', 'Engagement'] as const;
  const periods = ['DAY', 'WEEK', 'MONTH', 'YEAR', 'LIFETIME'];
  const [chartRanges, setChartRanges] = useState<Record<(typeof charts)[number], string>>({ Pages: ranges[0], Engagement: ranges[0] });
  const [openRangeChart, setOpenRangeChart] = useState<(typeof charts)[number] | null>(null);
  const [period, setPeriod] = useState('LIFETIME');
  const statistics = [['Engagement', '06:27'], ['Completion', '0%'], ['Verses Recited', '60'], ['Recitation Time', '05:57'], ['Earned Badges', '2'], ['Deeds Estimated', '16.03K'], ['Search Queries', '0'], ['Verses Shared', '0']];
  return (
    <main className="tab-page activity-page">
      <button className="activity-streak" type="button" onClick={onStreak}><span><Flame size={22} fill="currentColor" /></span><span><small>Current Streak</small><b>1 Day</b></span><span><small>Longest Streak</small><b>1 Day</b></span><ChevronRight size={18} /></button>
      <button className="metric-link" type="button"><span><Clock3 size={18} /> Session History</span><b>7 <ChevronRight size={16} /></b></button>
      <SectionTitle title="Achievements" action="See All" /><AchievementRow />
      <section className="analytics-card"><div className="analytics-heading"><span><b>Activity</b><small>August 2026</small></span><CalendarDays size={18} /></div><div className="activity-heatmap">{heatLevels.slice(0, 56).map((level, index) => <i key={index} className={`level-${level}`} />)}</div></section>
      {charts.map((title, chartIndex) => (
        <section className="analytics-card chart-card" key={title}>
          <div className="analytics-heading"><span><b>{title}</b><small>{chartIndex ? 'Minutes spent with the Quran' : 'Pages completed'}</small></span><button type="button" onClick={() => setOpenRangeChart((current) => current === title ? null : title)}>{chartRanges[title]}<ChevronDown size={14} /></button></div>
          {openRangeChart === title ? <div className="range-popover">{ranges.map((item) => <button type="button" key={item} onClick={() => { setChartRanges((current) => ({ ...current, [title]: item })); setOpenRangeChart(null); }}>{item === chartRanges[title] ? <Check size={13} /> : <span />}{item}</button>)}</div> : null}
          <MiniBars values={weeklyBars.map((bar) => chartIndex ? Math.max(12, bar - 18) : bar)} />
          <div className="chart-days"><small>M</small><small>T</small><small>W</small><small>T</small><small>F</small><small>S</small><small>S</small></div>
        </section>
      ))}
      <section className="statistics-card"><h2>Statistics</h2><div className="period-tabs">{periods.map((item) => <button className={period === item ? 'active' : ''} type="button" key={item} onClick={() => setPeriod(item)}>{item}</button>)}</div><div className="stats-list">{statistics.map(([label, value]) => <div key={label}><small>{label}</small><b>{value}</b></div>)}</div></section>
    </main>
  );
}

function CommunityPage() {
  const [metric, setMetric] = useState<'Engagement' | 'Completions'>('Engagement');
  const [loading, setLoading] = useState(true);
  const rows = [['1', 'Quran Companions', '61h 18m'], ['2', 'People of Fajr', '49h 03m'], ['3', 'Ahl Al-Quran', '42h 47m'], ['4', 'Daily Ayah Circle', '35h 12m'], ['5', 'The Steadfast', '31h 55m'], ['6', 'Light Upon Light', '28h 40m']];
  useEffect(() => { const timer = window.setTimeout(() => setLoading(false), 650); return () => window.clearTimeout(timer); }, [metric]);
  function changeMetric(next: 'Engagement' | 'Completions') { setMetric(next); setLoading(true); }
  return (
    <main className="tab-page community-page">
      <SectionTitle title="My Groups" /><GroupCard />
      <section className="leaderboard-section"><h1>Global Group Leaderboard</h1><div className="hijri-month"><button type="button"><ChevronLeft size={17} /></button><span><b>Rabi’ al-Awwal</b><small>1448</small></span><button type="button"><ChevronRight size={17} /></button></div><p>Last updated Monday, August 24, 3:56 AM</p>
        <Segmented value={metric} options={['Engagement', 'Completions']} onChange={changeMetric} />
        <div className="leaderboard"><header><small>POS.</small><small>NAME</small><small>ACTIVITY</small></header>{loading ? Array.from({ length: 7 }, (_, index) => <div className="leader-skeleton" key={index}><i /><i /><i /></div>) : rows.map(([rank, name, value]) => <div className="leader-row" key={rank}><span className={`rank rank-${rank}`}>{rank}</span><b>{name}</b><span>{metric === 'Engagement' ? value : `${Math.max(1, 9 - Number(rank))} completions`}</span></div>)}</div>
      </section>
    </main>
  );
}

export function HomePages(props: HomePagesProps) {
  return (
    <>
      <HomeHeader {...props} />
      {props.activeTab === 'Dashboard' ? <DashboardPage {...props} /> : null}
      {props.activeTab === 'Goals' ? <GoalsPage onNewGoal={props.onNewGoal} goals={props.goals} /> : null}
      {props.activeTab === 'Memorization' ? <MemorizationPage onDetail={props.onMemorizationDetail} onGoalEditor={props.onGoalEditor} /> : null}
      {props.activeTab === 'Activity' ? <ActivityPage onStreak={props.onStreak} /> : null}
      {props.activeTab === 'Community' ? <CommunityPage /> : null}
      <button className="reader-launch" type="button" onClick={props.onReader} aria-label="Open Quran reader"><BookOpen size={24} /></button>
    </>
  );
}

export function NewGoalPage({ onBack, onCustom }: { onBack: () => void; onCustom: () => void }) {
  return (
    <main className="subpage goal-intro-page"><SubpageHeader title="New Goal" onBack={onBack} /><div className="subpage-scroll">
      <section className="goal-hero"><div className="goal-hero-glow" /><h1>Bismillah,</h1><p>Musa, let&apos;s get you started with setting your intention for your new goal.</p><blockquote>&ldquo;The most beloved deeds to Allah are those that are consistent, even if they are small.&rdquo;</blockquote><small>Sahih Bukhari, Book 81, Hadith 53</small></section>
      <button className="primary-action" type="button" onClick={onCustom}>Start custom goal</button>
      <section className="suggestions-block"><h2>Suggestions</h2><p>Try the following suggested goals to get started quickly.</p><div className="suggestion-carousel"><button type="button"><span className="suggestion-orb"><Sparkles size={28} /></span><small>Sh. Ahmed Hamadi</small><b>Surah Baqarah Challenge</b></button><button type="button"><span className="suggestion-orb second"><BookOpen size={28} /></span><small>Sh. Mansour Al Salimi</small><b>Juz Amma Challenge</b></button></div><small>Swipe cards to view more →</small></section>
    </div></main>
  );
}

type GoalDraft = { name: string; action: 'memorize' | 'review'; pages: number; frequency: number; strict: boolean; recitation: boolean; offPlatform: boolean; reading: boolean; listening: boolean };

function LongPressCommit({ onCommit }: { onCommit: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  function start() { setHolding(true); timer.current = window.setTimeout(() => { setHolding(false); onCommit(); }, 950); }
  function cancel() { setHolding(false); if (timer.current) window.clearTimeout(timer.current); timer.current = null; }
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  return <button className={`fingerprint-commit ${holding ? 'holding' : ''}`} type="button" onPointerDown={start} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}><span>◎</span><b>PRESS AND HOLD</b><small>your thumb to commit</small></button>;
}

export function GoalEditorPage({ intent, origin, onBack, onCommit }: { intent: 'memorize' | 'review'; origin: 'custom' | 'memorization' | 'review'; onBack: () => void; onCommit: (goal: SavedGoal) => void }) {
  const [draft, setDraft] = useState<GoalDraft>({ name: intent === 'memorize' ? 'My Memorization Goal' : 'My Review Goal', action: intent, pages: 2, frequency: 1, strict: false, recitation: true, offPlatform: true, reading: false, listening: false });
  const [advanced, setAdvanced] = useState(origin !== 'custom');
  const [suggestions, setSuggestions] = useState(false);
  const setBoolean = (key: keyof GoalDraft, value: boolean) => setDraft((current) => ({ ...current, [key]: value }));
  return (
    <main className="subpage goal-editor-page"><SubpageHeader title="Set Your Intention" onBack={onBack} /><div className="subpage-scroll">
      <label className="field-label">GOAL NAME<input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
      <section className="intention-builder"><p>I intend to <button type="button" onClick={() => setDraft({ ...draft, action: draft.action === 'review' ? 'memorize' : 'review' })}>{draft.action}<ChevronDown size={13} /></button></p><p><button type="button" onClick={() => setDraft({ ...draft, pages: draft.pages === 2 ? 1 : 2 })}>{draft.pages}</button> <button type="button">pages<ChevronDown size={13} /></button> from</p><p><button type="button">the Quran<ChevronDown size={13} /></button></p><p>every <button type="button" onClick={() => setDraft({ ...draft, frequency: draft.frequency === 1 ? 2 : 1 })}>{draft.frequency}</button> <button type="button">day<ChevronDown size={13} /></button>.</p></section>
      <button className="editor-accordion" type="button" onClick={() => setAdvanced(!advanced)}><span><b>Advanced Settings</b><small>Fine tune how this goal behaves.</small></span><ChevronDown className={advanced ? 'rotated' : ''} size={18} /></button>
      {advanced ? <section className="advanced-settings"><button className="inline-choice" type="button"><span><b>Starting Time</b><small>When should the plan begin?</small></span><strong>Today, 3:57 AM</strong></button><ToggleSettingRow title="Strict Order" description="Complete sessions in the planned order." value={draft.strict} onChange={(v) => setBoolean('strict', v)} /><h3>INCLUDED SESSIONS</h3><ToggleSettingRow title="Recitation Sessions" value={draft.recitation} onChange={(v) => setBoolean('recitation', v)} /><ToggleSettingRow title="Off Platform Sessions" value={draft.offPlatform} onChange={(v) => setBoolean('offPlatform', v)} /><ToggleSettingRow title="Reading Sessions" value={draft.reading} onChange={(v) => setBoolean('reading', v)} /><ToggleSettingRow title="Listening Sessions" value={draft.listening} onChange={(v) => setBoolean('listening', v)} /><p className="settings-note">Included sessions can contribute toward this goal&apos;s completion.</p><button className="inline-choice" type="button"><span><b>Start a new completion</b><small>After the Quran is completed</small></span><strong>Manually</strong></button><button className="inline-choice" type="button"><span><b>Falling Behind Behavior</b><small>How to adapt your plan</small></span><strong>Do not readjust</strong></button><button className="inline-choice" type="button"><span><b>Session End / Rounding</b><small>Where sessions should finish</small></span><strong>Down</strong></button></section> : null}
      <button className="editor-accordion" type="button" onClick={() => setSuggestions(!suggestions)}><span><b>Suggestions</b><small>Recommended adjustments for consistency.</small></span><ChevronDown className={suggestions ? 'rotated' : ''} size={18} /></button>
      {suggestions ? <div className="suggestion-tip"><Sparkles size={18} /><p>Two pages daily keeps this plan small, measurable, and consistent.</p></div> : null}
      <section className="plan-preview"><h2>Preview Your Plan</h2><div><span><small>SESSIONS</small><b>302</b></span><span><small>PACE</small><b>{draft.pages} pages / day</b></span><span><small>DURATION</small><b>9 months 29 days</b><em>Ends Jun 21</em></span></div><button type="button">View customized plan <ChevronRight size={16} /></button></section>
      <LongPressCommit onCommit={() => onCommit({ id: `goal-${Date.now()}`, name: draft.name.trim() || (draft.action === 'memorize' ? 'My Memorization Goal' : 'My Review Goal'), action: draft.action, pages: draft.pages, frequency: draft.frequency })} />
    </div></main>
  );
}

export function MemorizationDetailPage({ onBack }: { onBack: () => void }) {
  const [group, setGroup] = useState<'Chapter (114)' | 'Juz (30)' | 'Hizb (60)'>('Chapter (114)');
  const [editing, setEditing] = useState(false);
  const rows = group === 'Chapter (114)' ? chapters : Array.from({ length: group === 'Juz (30)' ? 30 : 60 }, (_, index) => ({ id: index + 1, transliteration: `${group.startsWith('Juz') ? 'Juz' : 'Hizb'} ${index + 1}`, translation: 'Quran portion', total_verses: 0, type: 'meccan' as const, name: `${index + 1}` }));
  return (
    <main className="subpage memorization-detail"><SubpageHeader title="Memorization" onBack={onBack} right={<button className={`plain-icon ${editing ? 'active' : ''}`} type="button" onClick={() => setEditing(!editing)} aria-label="Edit progress"><Edit3 size={18} /></button>} /><div className="subpage-scroll"><Segmented value={group} options={['Chapter (114)', 'Juz (30)', 'Hizb (60)']} onChange={setGroup} /><div className="chapter-progress-list">{rows.map((row, index) => <button type="button" key={row.id}><span className="chapter-number">{row.id}</span><span><b>{row.transliteration}</b><small>{row.total_verses ? `${row.total_verses} verses · ${row.type === 'meccan' ? 'Meccan' : 'Medinan'}` : row.translation}</small>{index === 1 && group === 'Chapter (114)' ? <i><em /></i> : null}</span><strong dir="rtl">{row.name}</strong>{editing ? <span className="edit-circle">{index === 1 ? <Check size={12} /> : null}</span> : <ChevronRight size={16} />}</button>)}</div></div></main>
  );
}
