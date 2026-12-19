'use client';

import { useEffect, useState } from 'react';
import { ChevronRight, Leaf, Mic2, Moon, Play, Settings, Sun, UserCircle2 } from 'lucide-react';
import { findAyahIdBySurah, findPage, getAyahMeta } from 'quran-meta/hafs';
import type { AyahNo, Surah } from 'quran-meta/hafs';
import { chapters, type ArabicChapter } from './data';
import { GoalRing } from './ui';
import type { HomeTab, ManualSession } from './app-model';
import { getGoalProgress, getProgressStats, parseWordKey, type RecitationSession } from './recitation-sessions';
import type { SavedGoal } from './home-pages';

type ProgressStats = ReturnType<typeof getProgressStats>;

export type HomePageProps = {
  goals: SavedGoal[];
  manualSessions?: ManualSession[];
  sessions: RecitationSession[];
  stats: ProgressStats;
  now: Date;
  onTabChange: (tab: HomeTab) => void;
  onNewGoal: () => void;
  onReview: () => void;
  onStreak: () => void;
  onAddSession: () => void;
  onReader: () => void;
  onReaderAt?: (chapter: number, verse: number, recitePrompt?: boolean) => void;
  onResumeSession: (id: string) => void;
  onSessionOpen: (id: string) => void;
  onSettings: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAccount: () => void;
};

function dateKey(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function durationLabel(seconds: number) { const total = Math.max(0, Math.floor(seconds)); return total >= 3600 ? `${Math.floor(total / 3600)}h ${Math.floor(total % 3600 / 60)}m` : total >= 60 ? `${Math.floor(total / 60)}m${total % 60 ? ` ${total % 60}s` : ''}` : `${total}s`; }
function percentLabel(value: number) { return `${Number(value.toFixed(1))}%`; }
function verseLabel(key: string) { const [chapter, verse] = key.split(':').map(Number); return `${chapters.find((item) => item.id === chapter)?.transliteration || 'Quran'} ${verse || 1}`; }
function passageLabel(first: string, last?: string | null) { const start = first.split(':').slice(0, 2).join(':'); const end = last?.split(':').slice(0, 2).join(':'); if (!end || start === end) return verseLabel(start); return start.split(':')[0] === end.split(':')[0] ? `${verseLabel(start)}–${end.split(':')[1]}` : `${verseLabel(start)} – ${verseLabel(end)}`; }
function sessionLabel(session: RecitationSession) { return passageLabel(session.startWordKey, session.confirmedWordKeys.at(-1) || session.startWordKey); }
function sessionMode(session: RecitationSession) { return session.kind === 'sample' ? 'Sample test' : session.memorization ? 'Memorization practice' : 'Recitation'; }

// Month names are spelled here because the server and each browser abbreviate
// them differently ("Raj." / "Rajb."), which breaks hydration.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HIJRI_MONTHS = ['Muh.', 'Saf.', 'Rab. I', 'Rab. II', 'Jum. I', 'Jum. II', 'Raj.', 'Sha.', 'Ram.', 'Shaw.', 'Dhuʻl-Q.', 'Dhuʻl-H.'];

function dateCaption(now: Date) {
  const gregorian = `${WEEKDAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(now);
    const part = (type: string) => parts.find((item) => item.type === type)?.value || '';
    const month = HIJRI_MONTHS[Number(part('month')) - 1];
    return month ? `${gregorian} · ${part('day')} ${month} ${part('year')}` : gregorian;
  } catch { return gregorian; }
}

function ContinueHero(props: HomePageProps) {
  const resumable = props.sessions.filter((session) => session.kind === 'recitation' && session.resumeWordKey && (session.status === 'paused' || session.status === 'interrupted')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const latest = props.sessions.filter((session) => session.kind === 'recitation').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const lastManual = (props.manualSessions || [])[0];
  const lastKey = latest ? (latest.confirmedWordKeys.at(-1) || latest.startWordKey) : lastManual?.endVerse || '1:1';
  const parsed = parseWordKey(lastKey) || { chapterId: Number(lastKey.split(':')[0]) || 1, verseId: Number(lastKey.split(':')[1]) || 1 };
  const chapterId = Math.min(114, Math.max(1, parsed.chapterId));
  const verseId = Math.max(1, parsed.verseId);
  const chapter = chapters.find((item) => item.id === chapterId) || chapters[0];
  let location = '';
  try {
    const page = findPage(chapterId as Surah, verseId as AyahNo);
    const juz = getAyahMeta(findAyahIdBySurah(chapterId as Surah, verseId as AyahNo)).juz;
    location = `Page ${page} · Juz ${juz}`;
  } catch { location = `${chapterId}:${verseId}`; }
  const [preview, setPreview] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetch(`/quran/${chapterId}.json`).then((response) => response.ok ? response.json() : Promise.reject()).then((data) => {
      if (cancelled) return;
      const verse = (data as ArabicChapter).verses?.find((item) => item.id === verseId);
      if (verse) setPreview(verse.text.split(' ').slice(0, 12).join(' '));
    }).catch(() => { /* The preview is decorative; the card still works without it. */ });
    return () => { cancelled = true; };
  }, [chapterId, verseId]);
  if (resumable) {
    return (
      <section className="framed-card girih-wash continue-hero" aria-label="Resume recitation">
        <span className="overline">Resume recitation</span>
        <div className="continue-hero-body">
          <strong className="surah-glyph" role="img" aria-label={chapter.name}>{`surah${String(chapterId).padStart(3, '0')}`}</strong>
          <span className="continue-hero-copy"><b>{verseLabel(resumable.resumeWordKey!)}</b><small>{durationLabel(resumable.durationSeconds)} saved · {resumable.confirmedWordKeys.length} confirmed words</small></span>
        </div>
        <div className="continue-actions">
          <button className="primary-action" type="button" onClick={() => props.onResumeSession(resumable.id)}><Play aria-hidden="true" size={17} /> Resume recitation</button>
          <button className="secondary-action" type="button" onClick={props.onReader}>Open reader</button>
        </div>
      </section>
    );
  }
  const openAt = (recitePrompt = false) => props.onReaderAt ? props.onReaderAt(chapterId, verseId, recitePrompt) : props.onReader();
  return (
    <section className="framed-card girih-wash continue-hero" aria-label="Continue reading">
      <span className="overline">{latest || lastManual ? 'Continue' : 'Begin reading'}</span>
      <div className="continue-hero-body">
        <strong className="surah-glyph" role="img" aria-label={chapter.name}>{`surah${String(chapterId).padStart(3, '0')}`}</strong>
        <span className="continue-hero-copy"><b>{chapter.transliteration}</b><small>{chapter.translation}</small><small>{location} · {chapterId}:{verseId}</small></span>
      </div>
      <p className={`continue-verse ${preview ? 'loaded' : ''}`} dir="rtl" lang="ar" aria-hidden={preview ? undefined : true}>{preview}</p>
      <div className="continue-actions">
        <button className="primary-action" type="button" onClick={() => openAt(true)}><Mic2 aria-hidden="true" size={17} /> Recite</button>
        <button className="secondary-action" type="button" onClick={() => openAt()}>Continue reading</button>
      </div>
    </section>
  );
}

export function HomePage(props: HomePageProps) {
  const { stats, now } = props;
  const manualSessions = props.manualSessions || [];
  const todayGoals = props.goals.filter((goal) => !goal.archived && !getGoalProgress(goal, props.sessions, manualSessions, now).upcoming);
  const days = Array.from({ length: 7 }, (_, index) => { const day = new Date(now); day.setDate(day.getDate() - 6 + index); const key = dateKey(day); return { key, label: day.toLocaleDateString('en-US', { weekday: 'short' }), active: stats.days.some((item) => item.date === key && item.sessions > 0), today: index === 6 }; });
  const recent = [...props.sessions.map((session) => ({ type: 'recitation' as const, session })), ...manualSessions.map((session) => ({ type: 'manual' as const, session }))].sort((a, b) => b.session.startedAt.localeCompare(a.session.startedAt)).slice(0, 3);
  return (
    <main className="home-page">
      <header className="home-greeting">
        <div>
          <h1>Salam, Musa</h1>
          <p className="home-date">{dateCaption(now)}</p>
        </div>
        <div className="home-greeting-actions">
          <button className="icon-btn" type="button" aria-label={props.darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={props.darkMode ? 'Light mode' : 'Dark mode'} onClick={props.onToggleTheme}>{props.darkMode ? <Sun aria-hidden="true" size={20} /> : <Moon aria-hidden="true" size={20} />}</button>
          <button className="icon-btn" type="button" aria-label="Account" onClick={props.onAccount}><UserCircle2 aria-hidden="true" size={21} /></button>
          <button className="icon-btn" type="button" aria-label="Settings" onClick={props.onSettings}><Settings aria-hidden="true" size={20} /></button>
        </div>
      </header>
      <button className="home-week" type="button" onClick={props.onStreak} aria-label={`Streak, ${stats.currentStreak} days. Longest ${stats.longestStreak} days. View streak details`}>
        <span className="home-week-head"><strong>{stats.currentStreak} {stats.currentStreak === 1 ? 'day' : 'days'}</strong><small>Longest streak {stats.longestStreak} {stats.longestStreak === 1 ? 'day' : 'days'}</small></span>
        <span className="home-week-days" aria-hidden="true">{days.map((day) => <span key={day.key} className={`${day.active ? 'active' : ''} ${day.today ? 'today' : ''}`}><small>{day.label}</small><i /></span>)}</span>
      </button>
      <ContinueHero {...props} />
      <hr className="rule" />
      <section className="home-section home-today" aria-labelledby="home-today-title">
        <div className="section-title-row"><h2 id="home-today-title">Today</h2><button type="button" onClick={() => props.onTabChange('Plan')}>Plan</button></div>
        {todayGoals.length ? todayGoals.map((goal) => {
          const progress = getGoalProgress(goal, props.sessions, manualSessions, now);
          return <button className="list-row" type="button" key={goal.id} onClick={() => props.onTabChange('Plan')}><GoalRing percent={progress.percent} /><span className="list-row-copy"><b>{goal.name}</b><small>{progress.value} / {progress.target} {progress.unit}</small></span><ChevronRight aria-hidden="true" size={18} /></button>;
        }) : <button className="list-row home-quiet-row" type="button" onClick={props.onNewGoal}><span className="list-row-copy"><b>Set a daily plan</b></span><ChevronRight aria-hidden="true" size={18} /></button>}
      </section>
      {stats.reviewQueue.length ? <button className="list-row home-review-row" type="button" onClick={props.onReview}><span className="list-row-copy"><b>{stats.reviewQueue.length} {stats.reviewQueue.length === 1 ? 'word' : 'words'} to revisit</b></span><ChevronRight aria-hidden="true" size={18} /></button> : null}
      <section className="home-section home-progress" aria-labelledby="home-progress-title">
        <div className="section-title-row"><h2 id="home-progress-title">Progress</h2></div>
        <div className="stat-grid">
          <button className="stat-tile" type="button" onClick={() => props.onTabChange('Activity')}><small>Quran covered</small><strong>{percentLabel(stats.completionPercent)}</strong></button>
          <button className="stat-tile" type="button" onClick={() => props.onTabChange('Memorize')}><small>Memorized verses</small><strong>{stats.memorizedVerseKeys.length}</strong></button>
          <button className="stat-tile" type="button" onClick={() => props.onTabChange('Activity')}><small>Practice time</small><strong>{durationLabel(stats.durationSeconds)}</strong></button>
          <button className="stat-tile" type="button" onClick={props.onStreak} aria-label={`Streak, ${stats.currentStreak} days. View streak details`}><small>Streak days</small><strong>{stats.currentStreak}</strong><span className="streak-dots" aria-hidden="true">{days.map((day) => <i key={day.key} className={`${day.active ? 'filled' : ''} ${day.today ? 'today' : ''}`} />)}</span></button>
        </div>
      </section>
      <section className="home-section home-recent" aria-labelledby="home-recent-title">
        <div className="section-title-row"><h2 id="home-recent-title">Recent</h2></div>
        {recent.map((record) => record.type === 'recitation'
          ? <button className="list-row" type="button" key={record.session.id} onClick={() => props.onSessionOpen(record.session.id)}><span className="list-row-icon"><Mic2 aria-hidden="true" size={18} /></span><span className="list-row-copy"><b>{sessionLabel(record.session)}</b><small>{sessionMode(record.session)} · {durationLabel(record.session.durationSeconds)}</small></span><ChevronRight aria-hidden="true" size={18} /></button>
          : <button className="list-row" type="button" key={record.session.id} onClick={() => props.onTabChange('Activity')}><span className="list-row-icon"><Leaf aria-hidden="true" size={18} /></span><span className="list-row-copy"><b>{passageLabel(record.session.startVerse, record.session.endVerse)}</b><small>Manually added · {record.session.memory ? 'Memorization' : 'Recitation'} · {durationLabel(record.session.duration * 60)}</small></span><ChevronRight aria-hidden="true" size={18} /></button>)}
        {!recent.length ? <p className="home-quiet-row">Your practice will appear here</p> : null}
        <div className="home-recent-actions">
          <button className="ghost-action" type="button" onClick={props.onAddSession}>Add session</button>
          <button className="ghost-action" type="button" onClick={() => props.onTabChange('Activity')}>All activity</button>
        </div>
      </section>
    </main>
  );
}
