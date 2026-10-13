'use client';

// Guided tajweed drill — the teaching counterpart of the knowledge quiz.
// Words are shown WITH their rule colours, the learner listens, optionally
// records themselves for comparison, and self-assesses with Got it / Again.
// The recording stays in memory (Blob + object URL) and is discarded on the
// next word, on close, on unmount and when the tab is hidden — it is never
// persisted, uploaded, or handed to any session/recording store.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, Mic, Play, Square, Volume2 } from 'lucide-react';
import { VERSE_WORD_COUNTS } from '@hifz/recitation-core';
import { Sheet } from './ui';
import { TAJWEED_COLORS, TAJWEED_LEGEND, loadTajweedWords, parseTajweed } from './tajweed';
import {
  TAJWEED_FAMILIES, recordTajweedResult, tajweedAccuracy, tajweedDrillCandidates,
  tajweedRulesIn, type TajweedQuizScope,
} from './tajweed-quiz';
import {
  appendTajweedDrillId, drawTajweedDrillId, loadTajweedQuizState,
  saveTajweedDrillScores, type TajweedQuizState,
} from './tajweed-quiz-store';
import { fetchSegmentCatalog, resolveSegmentReciter, useWordAudio, type SegmentCatalog } from './use-word-audio';
import type { Preferences } from './app-model';

const FALLBACK_RECITER = 'Mishari Al-Afasy';
const RULE_NAMES = new Map(TAJWEED_LEGEND.map((entry) => [entry.rule, entry.name]));
const RULE_NOTES = new Map(TAJWEED_LEGEND.map((entry) => [entry.rule, entry.note]));

type DrillWord = { key: string; chapterId: number; verseId: number; position: number; marked: string };

function wordFromKey(words: Record<string, string>, key: string): DrillWord | null {
  const match = /^(\d+):(\d+):(\d+)$/.exec(key);
  const marked = match ? words[key] : null;
  if (!match || !marked) return null;
  return { key, chapterId: Number(match[1]), verseId: Number(match[2]), position: Number(match[3]), marked };
}

export function TajweedDrillSheet({
  reference,
  preferences,
  seedWordKeys,
  onClose,
}: {
  reference: { chapterId: number };
  preferences: Preferences;
  seedWordKeys?: string[];
  onClose: () => void;
}) {
  const seeded = Array.isArray(seedWordKeys) && seedWordKeys.length > 0;
  const [words, setWords] = useState<Record<string, string> | null>(null);
  const [quiz, setQuiz] = useState<TajweedQuizState>(() => loadTajweedQuizState(localStorage));
  const [scope, setScope] = useState<TajweedQuizScope>({ family: 'all', chapterId: seeded ? null : reference.chapterId });
  const [word, setWord] = useState<DrillWord | null>(null);
  const [started, setStarted] = useState(seeded);
  const [session, setSession] = useState({ shown: 0, good: 0 });
  const [error, setError] = useState('');
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'unavailable' | 'denied'>(
    () => (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia ? 'unavailable' : 'idle'));
  const [mineUrl, setMineUrl] = useState<string | null>(null);
  const seedIndexRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mineAudioRef = useRef<HTMLAudioElement | null>(null);
  const candidatesRef = useRef(new Map<string, string[]>());
  const mountedRef = useRef(true);

  const [segmentCatalog, setSegmentCatalog] = useState<SegmentCatalog | null>(null);
  useEffect(() => {
    let active = true;
    void fetchSegmentCatalog().then((catalog) => { if (active) setSegmentCatalog(catalog); });
    return () => { active = false; };
  }, []);
  const reciter = resolveSegmentReciter(preferences.reciter, segmentCatalog) ? preferences.reciter : FALLBACK_RECITER;
  const audio = useWordAudio(reciter);

  /** Detaches the learner audio element so revoking its blob URL never
   * surfaces as a failed blob fetch in the console. */
  const releaseMineAudio = useCallback(() => {
    const mine = mineAudioRef.current;
    mineAudioRef.current = null;
    if (mine) {
      mine.pause();
      mine.removeAttribute('src');
      try { mine.load(); } catch { /* jsdom stubs may not implement load */ }
    }
  }, []);

  /** Revokes the object URL and releases the microphone. */
  const discardRecording = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* already stopping */ }
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    releaseMineAudio();
    setMineUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setRecordingState((state) => (state === 'recording' ? 'idle' : state));
  }, [releaseMineAudio]);

  const stopAudio = audio.stop;

  useEffect(() => {
    mountedRef.current = true;
    void loadTajweedWords().then((map) => { if (mountedRef.current) setWords(map); });
    const hidden = () => {
      if (document.visibilityState === 'hidden') {
        discardRecording();
        stopAudio();
      }
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', hidden);
      discardRecording();
      stopAudio();
    };
  }, [stopAudio, discardRecording]);

  const accuracy = tajweedAccuracy(quiz.drill.scores, seeded ? 'all' : scope.family);

  const nextWord = useCallback((state: TajweedQuizState, currentScope: TajweedQuizScope) => {
    if (!words) return;
    if (seeded) {
      while (seedIndexRef.current < seedWordKeys!.length) {
        const candidate = wordFromKey(words, seedWordKeys![seedIndexRef.current++]);
        if (candidate) {
          discardRecording();
          setWord(candidate);
          setError('');
          return;
        }
      }
      setWord(null);
      setError('No more practice words here — nice work.');
      return;
    }
    const key = `${currentScope.family}:${currentScope.chapterId ?? 'all'}`;
    let candidates = candidatesRef.current.get(key);
    if (!candidates) {
      candidates = tajweedDrillCandidates(words, currentScope);
      candidatesRef.current.set(key, candidates);
    }
    // A word whose markup is missing is bad data — it stays consumed rather
    // than going back into the bag. Bail out after a few tries rather than
    // spinning on bad data.
    let current = state;
    for (let attempt = 0; attempt < 5; attempt++) {
      const drawn = drawTajweedDrillId(localStorage, current, currentScope, candidates);
      if (!drawn) { setError('No practice words for this scope yet.'); return; }
      current = drawn.state;
      const built = wordFromKey(words, drawn.id);
      if (built) {
        discardRecording();
        setQuiz(current);
        setWord(built);
        setError('');
        return;
      }
    }
    setError('Practice words could not load for this scope.');
  }, [discardRecording, seeded, seedWordKeys, words]);

  // Seeded drills start on the first seed word as soon as markup arrives.
  useEffect(() => {
    if (seeded && words && !word && !error) nextWord(quiz, scope);
  }, [seeded, words, word, error, nextWord, quiz, scope]);

  function assess(good: boolean) {
    if (!word) return;
    const now = new Date().toISOString();
    let scores = quiz.drill.scores;
    for (const rule of tajweedRulesIn(word.marked)) {
      scores = recordTajweedResult(scores, rule, good, now);
    }
    let state = saveTajweedDrillScores(localStorage, quiz, scores);
    if (!good && !seeded) state = appendTajweedDrillId(localStorage, state, scope, word.key);
    setQuiz(state);
    setSession((current) => ({ shown: current.shown + 1, good: current.good + (good ? 1 : 0) }));
    nextWord(state, scope);
  }

  async function toggleRecording() {
    if (recordingState === 'recording') {
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setRecordingState('idle');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (!mountedRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        if (!chunksRef.current.length || !mountedRef.current) return;
        const url = URL.createObjectURL(new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' }));
        chunksRef.current = [];
        setMineUrl((current) => {
          if (current) {
            releaseMineAudio();
            URL.revokeObjectURL(current);
          }
          return url;
        });
      };
      streamRef.current = stream;
      recorderRef.current = recorder;
      recorder.start();
      setRecordingState('recording');
    } catch {
      setRecordingState('denied');
    }
  }

  async function compare() {
    if (!word || !mineUrl) return;
    try { await audio.play({ chapterId: word.chapterId, verseId: word.verseId, position: word.position }); }
    catch { return; }
    playMine();
  }

  function playMine() {
    if (!mineUrl) return;
    releaseMineAudio();
    const mine = new Audio(mineUrl);
    mineAudioRef.current = mine;
    void mine.play().catch(() => {});
  }

  const spans = word ? parseTajweed(word.marked) : [];
  const rules = word ? tajweedRulesIn(word.marked) : [];
  const ayahCount = word ? VERSE_WORD_COUNTS[word.chapterId - 1]?.[word.verseId - 1] ?? 0 : 0;
  const canRecord = recordingState === 'idle' || recordingState === 'recording';

  return <Sheet className="reader-practice-sheet reader-tajweed-sheet reader-tajweed-drill" onClose={() => { discardRecording(); onClose(); }}>
    <span className="practice-eyebrow">TAJWEED PRACTICE</span>
    <h1>Say it with the rules.</h1>
    <p className="tajweed-quiz-score" role="status">
      {session.shown ? `This session: ${session.good}/${session.shown} got it · ` : ''}
      {accuracy.asked ? `Rule accuracy: ${accuracy.correct}/${accuracy.asked}` : 'No practice recorded yet'}
    </p>
    {reciter !== preferences.reciter ? <p className="practice-note" role="status">Word clips use {FALLBACK_RECITER}.</p> : null}
    {error ? <p className="practice-error" role="alert">{error}</p> : null}
    {words === null ? <p role="status">Loading tajweed data…</p> : null}
    {words !== null && !Object.keys(words).length ? <p className="practice-error" role="status">Tajweed markup is unavailable right now, so practice cannot start.</p> : null}
    {words && Object.keys(words).length > 0 && !started ? (
      <>
        <fieldset className="practice-fields"><legend>Your practice</legend>
          <label className="practice-chapter">Rules
            <select value={scope.family} onChange={(event) => setScope({ ...scope, family: event.target.value as TajweedQuizScope['family'] })}>
              <option value="all">All rules</option>
              {TAJWEED_FAMILIES.map((family) => <option value={family.id} key={family.id}>{family.name}</option>)}
            </select>
          </label>
          <label className="practice-chapter">Verses
            <select value={scope.chapterId === null ? 'all' : 'chapter'} onChange={(event) => setScope({ ...scope, chapterId: event.target.value === 'all' ? null : reference.chapterId })}>
              <option value="chapter">This chapter ({reference.chapterId})</option>
              <option value="all">Whole Quran</option>
            </select>
          </label>
        </fieldset>
        <button type="button" className="primary-action" onClick={() => { setStarted(true); nextWord(quiz, scope); }}><AudioLines size={18} />Start</button>
      </>
    ) : null}
    {word ? (
      <div className="tajweed-quiz-card tajweed-drill-card">
        <p className="tajweed-quiz-prompt">Read this word aloud, colouring every marked rule.</p>
        <p className="tajweed-quiz-word tajweed-drill-word" dir="rtl" lang="ar">
          {spans.map((span, index) => (
            <span key={index} style={span.rule ? { color: TAJWEED_COLORS[span.rule] } : undefined}>{span.text}</span>
          ))}
        </p>
        <p className="tajweed-drill-ayah" dir="rtl" lang="ar">
          {Array.from({ length: ayahCount }, (_, index) => {
            const key = `${word.chapterId}:${word.verseId}:${index + 1}`;
            const plain = parseTajweed(words![key] ?? '').map((span) => span.text).join('');
            return <span key={key} className={key === word.key ? 'tajweed-drill-target' : ''}>{plain}{index + 1 < ayahCount ? ' ' : ''}</span>;
          })}
        </p>
        <p className="practice-note">Surah {word.chapterId}, ayah {word.verseId}</p>
        <ul className="tajweed-drill-rules">
          {rules.map((rule) => (
            <li key={rule}><strong style={{ color: TAJWEED_COLORS[rule] }}>{RULE_NAMES.get(rule) ?? rule}</strong> — {RULE_NOTES.get(rule) ?? ''}</li>
          ))}
        </ul>
        <div className="tajweed-drill-controls">
          <button type="button" className="secondary-action" onClick={() => void audio.play({ chapterId: word.chapterId, verseId: word.verseId, position: word.position }).catch(() => {})}><Volume2 size={16} />Play word</button>
          <button type="button" className="secondary-action" onClick={() => void audio.play({ chapterId: word.chapterId, verseId: word.verseId }).catch(() => {})}><Play size={16} />Play ayah</button>
          {canRecord ? (
            <button type="button" className="secondary-action" onClick={() => void toggleRecording()}>
              {recordingState === 'recording' ? <><Square size={16} />Stop</> : <><Mic size={16} />Record my attempt</>}
            </button>
          ) : null}
          {mineUrl ? <button type="button" className="secondary-action" onClick={playMine}><Play size={16} />Play mine</button> : null}
          {mineUrl ? <button type="button" className="secondary-action" onClick={() => void compare()}>Compare</button> : null}
        </div>
        {recordingState === 'unavailable' ? <p className="practice-note" role="status">Recording isn&apos;t available in this browser.</p> : null}
        {recordingState === 'denied' ? <p className="practice-note" role="status">Microphone permission was denied.</p> : null}
        <div className="tajweed-drill-verdict">
          <button type="button" className="primary-action" onClick={() => assess(true)}>Got it</button>
          <button type="button" className="secondary-action" onClick={() => assess(false)}>Again</button>
        </div>
      </div>
    ) : null}
    {started && !word && !error ? <p role="status">Loading practice word…</p> : null}
    {started ? <button type="button" className="secondary-action tajweed-quiz-done" onClick={() => { discardRecording(); onClose(); }}>Done</button> : null}
  </Sheet>;
}
