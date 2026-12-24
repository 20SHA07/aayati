'use client';

import { useEffect, useState } from 'react';
import { ChevronRight, Leaf, Mic2, Moon, Play, Plus, RotateCcw, Settings, Sun } from 'lucide-react';
import { chapters, type ArabicChapter } from './data';
import { juzProgress, weekOf } from './home-progress';
import { BrandMark, GoalRing } from './ui';
import { VerseWave } from './verse-wave';
import { wordsOf } from './verse-wave-shape';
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
};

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

/** Where to carry on: the verse itself and one button. The rest of the card opens the page without the microphone. */
function ContinueCard(props: HomePageProps) {
  const recitations = props.sessions.filter((session) => session.kind === 'recitation').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const resumable = recitations.find((session) => session.resumeWordKey && (session.status === 'paused' || session.status === 'interrupted'));
  const latest = recitations[0];
  const lastManual = (props.manualSessions || [])[0];
  const lastKey = resumable?.resumeWordKey || (latest ? latest.confirmedWordKeys.at(-1) || latest.startWordKey : lastManual?.endVerse || '1:1');
  const parsed = parseWordKey(lastKey) || { chapterId: Number(lastKey.split(':')[0]) || 1, verseId: Number(lastKey.split(':')[1]) || 1 };
  const chapter = chapters.find((item) => item.id === parsed.chapterId) || chapters[0];
  const verseId = Math.max(1, parsed.verseId);
  const [verse, setVerse] = useState({ key: '', text: '' });
  const verseKey = `${chapter.id}:${verseId}`;
  useEffect(() => {
    let cancelled = false;
    fetch(`/quran/${chapter.id}.json`).then((response) => response.ok ? response.json() : Promise.reject()).then((data) => {
      const text = (data as ArabicChapter).verses?.find((item) => item.id === verseId)?.text;
      if (!cancelled && text) setVerse({ key: `${chapter.id}:${verseId}`, text });
    }).catch(() => { /* The card still works without the verse. */ });
    return () => { cancelled = true; };
  }, [chapter.id, verseId]);
  // Words before the one to resume at are done; the last word heard is done too.
  const position = parseWordKey(lastKey)?.position ?? 0;
  const said = resumable ? position - 1 : latest ? position : 0;
  const wave = verse.key === verseKey ? wordsOf(verse.text).map((text, index) => ({ text, state: index < said ? 'said' as const : resumable && index === said ? 'now' as const : 'ahead' as const })) : [];
  const openAt = (recite: boolean) => props.onReaderAt ? props.onReaderAt(chapter.id, verseId, recite) : props.onReader();
  return (
    <section className="continue-card" aria-label={resumable ? 'Resume recitation' : 'Continue reading'}>
      <button className="continue-place" type="button" onClick={() => openAt(false)} aria-label={`Read ${chapter.transliteration}, verse ${verseId}`}>
        <span className="continue-ayah" dir="rtl" lang="ar" aria-hidden="true">{verse.key === verseKey ? verse.text : ''}</span>
        <span className="continue-wave"><VerseWave words={wave} /></span>
        <span className="continue-name"><b>{chapter.transliteration}</b><small>Verse {verseId} of {chapter.total_verses}</small></span>
      </button>
      {resumable
        ? <button className="continue-go" type="button" onClick={() => props.onResumeSession(resumable.id)}><Play aria-hidden="true" size={16} fill="currentColor" strokeWidth={0} />Resume</button>
        : <button className="continue-go" type="button" onClick={() => openAt(true)}><Mic2 aria-hidden="true" size={17} />Recite</button>}
    </section>
  );
}

function QuranProgress({ stats, onOpen }: { stats: ProgressStats; onOpen: () => void }) {
  const juz = juzProgress(stats.completedVerseKeys);
  const started = juz.filter((share) => share > 0).length;
  return (
    <button className="quran-progress" type="button" onClick={onOpen} aria-label={`${percentLabel(stats.completionPercent)} of the Quran recited, in ${started} of 30 juz. View activity`}>
      <span className="quran-progress-total"><strong>{percentLabel(stats.completionPercent)}</strong><small>of the Quran recited</small></span>
      <span className="juz-map" aria-hidden="true">{juz.map((share, index) => <i key={index}>{share > 0 ? <u style={{ width: `${share * 100}%` }} /> : null}</i>)}</span>
      <span className="juz-map-ends" aria-hidden="true"><small>Juz 1</small><small>{started} of 30 juz started</small><small>Juz 30</small></span>
    </button>
  );
}

export function HomePage(props: HomePageProps) {
  const { stats, now } = props;
  const manualSessions = props.manualSessions || [];
  const todayGoals = props.goals.filter((goal) => !goal.archived && !getGoalProgress(goal, props.sessions, manualSessions, now).upcoming);
  const week = weekOf(now, stats.activeDays);
  const activeThisWeek = week.filter((day) => day.active).length;
  // Nothing to count yet: show how to start instead of a screen of zeros.
  const fresh = !props.sessions.length && !manualSessions.length && !stats.memorizedVerseKeys.length;
  const recent = [...props.sessions.map((session) => ({ type: 'recitation' as const, session })), ...manualSessions.map((session) => ({ type: 'manual' as const, session }))].sort((a, b) => b.session.startedAt.localeCompare(a.session.startedAt)).slice(0, 3);
  return (
    <main className="home-page">
      <header className="home-top">
        <BrandMark />
        <button className="round-btn" type="button" aria-label={props.darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={props.darkMode ? 'Light mode' : 'Dark mode'} onClick={props.onToggleTheme}>{props.darkMode ? <Sun aria-hidden="true" size={20} /> : <Moon aria-hidden="true" size={20} />}</button>
        <button className="round-btn" type="button" aria-label="Settings" onClick={props.onSettings}><Settings aria-hidden="true" size={20} /></button>
      </header>
      <div className="home-greeting">
        <h1>Salam</h1>
        <p className="home-date">{dateCaption(now)}</p>
      </div>
      {fresh ? <p className="home-welcome">Tap Recite and read aloud. The app follows you word by word.</p> : null}
      <ContinueCard {...props} />
      {fresh ? null : <button className="home-week" type="button" onClick={props.onStreak} aria-label={`Streak, ${stats.currentStreak} days. ${activeThisWeek} of 7 days this week. View streak details`}>
        <span className="home-week-head"><b>{stats.currentStreak ? `${stats.currentStreak} ${stats.currentStreak === 1 ? 'day' : 'days'} in a row` : 'This week'}</b><small>{activeThisWeek} of 7 this week</small></span>
        <span className="home-week-days" aria-hidden="true">{week.map((day) => <span key={day.key} className={`${day.active ? 'active' : ''} ${day.today ? 'today' : ''} ${day.future ? 'future' : ''}`}><i /><small>{day.letter}</small></span>)}</span>
      </button>}
      <section className="home-todo" aria-label="Today">
        {todayGoals.map((goal) => {
          const progress = getGoalProgress(goal, props.sessions, manualSessions, now);
          return <button className="todo-row" type="button" key={goal.id} onClick={() => props.onTabChange('Plan')}><GoalRing percent={progress.percent} /><span>{goal.name}<small>{progress.value} / {progress.target} {progress.unit}</small></span><ChevronRight aria-hidden="true" size={18} /></button>;
        })}
        {todayGoals.length ? null : <button className="todo-row" type="button" onClick={props.onNewGoal}><Plus aria-hidden="true" size={20} /><span>Choose a goal for today</span></button>}
        {stats.reviewQueue.length ? <button className="todo-row" type="button" onClick={props.onReview}><RotateCcw aria-hidden="true" size={19} /><span>{stats.reviewQueue.length} {stats.reviewQueue.length === 1 ? 'word' : 'words'} to revisit</span><ChevronRight aria-hidden="true" size={18} /></button> : null}
      </section>
      {fresh ? null : <><section className="home-section home-progress" aria-labelledby="home-progress-title">
        <div className="section-title-row"><h2 id="home-progress-title">Progress</h2></div>
        <QuranProgress stats={stats} onOpen={() => props.onTabChange('Activity')} />
        <div className="stat-grid">
          <button className="stat-tile" type="button" onClick={() => props.onTabChange('Memorize')}><strong>{stats.memorizedVerseKeys.length}</strong><small>{stats.memorizedVerseKeys.length === 1 ? 'verse' : 'verses'} practised</small></button>
          <button className="stat-tile" type="button" onClick={() => props.onTabChange('Activity')}><strong>{stats.durationSeconds >= 60 ? durationLabel(Math.floor(stats.durationSeconds / 60) * 60) : durationLabel(stats.durationSeconds)}</strong><small>of practice</small></button>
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
      </section></>}
    </main>
  );
}
