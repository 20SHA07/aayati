'use client';

import { useEffect, useRef, useState } from 'react';
import { AudioLines, Brain, BookOpenCheck, Headphones, Play, Square } from 'lucide-react';
import { chapters } from './data';
import type { Preferences } from './app-model';
import { Sheet } from './ui';
import { buildListeningQueue, createSpotTestBag, isPracticeSpeed, practiceSpeeds, validPracticeRange, type ListeningStep, type PracticeRange } from './practice-tools';
import { fetchSegmentCatalog, isKnownReciter, reciterNames, resolveAyahAudio, wordPositionAt, type SegmentCatalog } from './use-word-audio';

export function ReaderPracticeSheet({ reference, preferences, updatePreferences, onPractice, onTest, onClose, onListeningWord, onTajweedQuiz, onTajweedDrill }: {
  reference: { chapterId: number; verseId: number };
  preferences: Preferences;
  updatePreferences: (patch: Partial<Preferences>) => void;
  onPractice: (range: PracticeRange, signal?: AbortSignal) => Promise<void>;
  onTest: (range: PracticeRange, signal?: AbortSignal) => Promise<void>;
  onClose: () => void;
  onListeningWord?: (key: string | null) => void;
  onTajweedQuiz?: () => void;
  onTajweedDrill?: () => void;
}) {
  const [range, setRange] = useState<PracticeRange>({ chapterId: reference.chapterId, firstVerse: reference.verseId, lastVerse: reference.verseId });
  const [verseRepeats, setVerseRepeats] = useState(3);
  const [rangeRepeats, setRangeRepeats] = useState(1);
  const [gapSeconds, setGapSeconds] = useState(2);
  const [reciter, setReciter] = useState(preferences.reciter);
  const [speed, setSpeed] = useState(preferences.speed);
  const [listening, setListening] = useState(false);
  const [starting, setStarting] = useState(false);
  const [step, setStep] = useState<ListeningStep | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [segmentCatalog, setSegmentCatalog] = useState<SegmentCatalog | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runRef = useRef(0);
  const mountedRef = useRef(true);
  const practiceRequestRef = useRef<AbortController | null>(null);
  const total = chapters[range.chapterId - 1].total_verses;
  const valid = validPracticeRange(range);
  const voiceAvailable = isKnownReciter(reciter, segmentCatalog);
  const speedAvailable = isPracticeSpeed(speed);

  function clearPlayback() {
    runRef.current++;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (audioRef.current) {
      audioRef.current.onended = null; audioRef.current.onerror = null; audioRef.current.ontimeupdate = null;
      audioRef.current.pause(); audioRef.current.removeAttribute('src'); audioRef.current.load();
    }
    audioRef.current = null;
    onListeningWord?.(null);
  }
  function stop() { clearPlayback(); setListening(false); setMessage('Listening stopped.'); }
  useEffect(() => {
    mountedRef.current = true;
    void fetchSegmentCatalog().then((catalog) => { if (mountedRef.current) setSegmentCatalog(catalog); });
    const hidden = () => { if (document.hidden) { practiceRequestRef.current?.abort(); clearPlayback(); setStarting(false); setListening(false); setMessage('Practice paused while you were away.'); } };
    document.addEventListener('visibilitychange', hidden);
    return () => { mountedRef.current = false; practiceRequestRef.current?.abort(); clearPlayback(); document.removeEventListener('visibilitychange', hidden); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only lifecycle; clearPlayback/onListeningWord are stable for this sheet.
  }, []);

  function listen() {
    clearPlayback(); setError('');
    if (!valid) { setError('Choose a start verse before the end verse.'); return; }
    if (!voiceAvailable || !speedAvailable) { setError('Choose an available voice and reading speed before listening.'); return; }
    const queue = buildListeningQueue({ ...range, verseRepeats, rangeRepeats, gapSeconds });
    const run = runRef.current;
    const audio = new Audio(); audio.preload = 'auto'; audioRef.current = audio;
    setListening(true);
    async function play(index: number) {
      if (run !== runRef.current || !mountedRef.current) return;
      const next = queue[index];
      if (!next) { clearPlayback(); setListening(false); setMessage('Listening complete. Try the verses from memory.'); return; }
      setStep(next); setMessage(`Verse ${next.verseId} · repeat ${next.repeat} of ${verseRepeats} · round ${next.round} of ${rangeRepeats}`);
      const failed = () => {
        if (run !== runRef.current || !mountedRef.current) return;
        clearPlayback(); setListening(false); setError('The recording could not play. Check your connection and tap Listen to retry.');
      };
      // Pack audio (quran.com or QUL) wins so highlight timings match the
      // recording; practice reciters without a pack keep EveryAyah audio.
      const resolved = await resolveAyahAudio(reciter, next.chapterId, next.verseId, segmentCatalog).catch(() => null);
      if (run !== runRef.current || !mountedRef.current) return;
      if (!resolved) { failed(); return; }
      const entry = resolved.ayah;
      audio.src = resolved.url;
      if (resolved.startMs != null) audio.onloadedmetadata = () => { audio.currentTime = resolved.startMs! / 1000; };
      audio.ontimeupdate = () => {
        if (resolved.endMs != null && audio.currentTime >= resolved.endMs / 1000) {
          // Surah pack: the ayah is a slice of a longer file — end it here.
          audio.ontimeupdate = null;
          audio.pause();
          audio.onended?.(new Event('ended'));
          return;
        }
        const position = entry ? wordPositionAt(entry, audio.currentTime * 1000) : null;
        onListeningWord?.(position != null ? `${next.chapterId}:${next.verseId}:${position}` : null);
      };
      if (!entry) onListeningWord?.(null);
      audio.playbackRate = speed;
      audio.onerror = failed;
      audio.onended = () => {
        if (run !== runRef.current) return;
        if (index + 1 >= queue.length) { void play(index + 1); return; }
        if (gapSeconds) setMessage(`Your turn · ${gapSeconds} seconds to repeat`);
        timerRef.current = setTimeout(() => { void play(index + 1); }, gapSeconds * 1000);
      };
      void audio.play().catch(failed);
    }
    void play(0);
  }

  async function practise(test: boolean) {
    if (!valid || starting) return;
    clearPlayback(); setListening(false); setStarting(true); setError('');
    practiceRequestRef.current?.abort();
    const request = new AbortController(); practiceRequestRef.current = request;
    try {
      if (!test) await onPractice(range, request.signal);
      else {
        const storageKey = `hifz-spot-bag-v1:${range.chapterId}:${range.firstVerse}:${range.lastVerse}`;
        let bag: number[] = [];
        try {
          const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || '[]');
          if (Array.isArray(saved) && new Set(saved).size === saved.length && saved.every((verse) => Number.isInteger(verse) && verse >= range.firstVerse && verse <= range.lastVerse)) bag = saved;
        } catch { /* Testing remains available without storage. */ }
        if (!bag.length) bag = createSpotTestBag(range);
        const verse = bag.shift()!;
        await onTest({ chapterId: range.chapterId, firstVerse: verse, lastVerse: verse }, request.signal);
        if (request.signal.aborted || !mountedRef.current) return;
        try { localStorage.setItem(storageKey, JSON.stringify(bag)); } catch { /* The next test may repeat if storage is unavailable. */ }
      }
      if (!request.signal.aborted && mountedRef.current) onClose();
    } catch { if (!request.signal.aborted && mountedRef.current) setError('The practice page could not open. Try again.'); }
    finally { if (mountedRef.current && practiceRequestRef.current === request) setStarting(false); }
  }

  return <Sheet className="reader-practice-sheet" onClose={onClose}>
    <span className="practice-eyebrow">A LITTLE EVERY DAY</span><h1>Listen. Repeat. Remember.</h1>
    <p>Choose a small part of the Quran to practise.</p>
    <fieldset disabled={listening || starting} className="practice-fields"><legend>Your verses</legend>
      <label className="practice-chapter">Chapter<select value={range.chapterId} onChange={(event) => setRange({ chapterId: Number(event.target.value), firstVerse: 1, lastVerse: 1 })}>{chapters.map((chapter) => <option value={chapter.id} key={chapter.id}>{chapter.id}. {chapter.transliteration}</option>)}</select></label>
      <label>From verse<input type="number" min="1" max={total} value={range.firstVerse} onChange={(event) => setRange({ ...range, firstVerse: Number(event.target.value) })} /></label>
      <label>To verse<input type="number" min={range.firstVerse} max={total} value={range.lastVerse} onChange={(event) => setRange({ ...range, lastVerse: Number(event.target.value) })} /></label>
      <label className="practice-chapter">Voice<select value={reciter} onChange={(event) => { setReciter(event.target.value); updatePreferences({ reciter: event.target.value }); }}>{!voiceAvailable ? <option value={reciter} disabled>{reciter || 'Saved voice'} — unavailable</option> : null}{reciterNames(segmentCatalog).map((name) => <option key={name}>{name}</option>)}</select></label>
      <label>Each verse<select value={verseRepeats} onChange={(event) => setVerseRepeats(Number(event.target.value))}>{[1, 2, 3, 5, 10].map((value) => <option value={value} key={value}>{value} {value === 1 ? 'time' : 'times'}</option>)}</select></label>
      <label>Whole range<select value={rangeRepeats} onChange={(event) => setRangeRepeats(Number(event.target.value))}>{[1, 2, 3, 5, 10].map((value) => <option value={value} key={value}>{value} {value === 1 ? 'time' : 'times'}</option>)}</select></label>
      <label>Reading speed<select value={speed} onChange={(event) => { setSpeed(Number(event.target.value)); updatePreferences({ speed: Number(event.target.value) }); }}>{!speedAvailable ? <option value={speed} disabled>{speed}× — unavailable</option> : null}{practiceSpeeds.map((value) => <option value={value} key={value}>{value}×</option>)}</select></label>
      <label>Time to repeat<select value={gapSeconds} onChange={(event) => setGapSeconds(Number(event.target.value))}>{[0, 2, 5, 10].map((value) => <option value={value} key={value}>{value ? `${value} seconds` : 'No pause'}</option>)}</select></label>
    </fieldset>
    {!voiceAvailable ? <p className="practice-error" role="status">Your saved voice, {reciter || 'unnamed'}, is unavailable. Choose an available voice to listen.</p> : null}
    {!speedAvailable ? <p className="practice-error" role="status">Your saved reading speed is unavailable. Choose an available speed to listen.</p> : null}
    {!valid ? <p className="practice-error" role="alert">Choose verses from 1 to {total}, with the start before the end.</p> : null}
    {error ? <p className="practice-error" role="alert">{error}</p> : null}
    {message ? <div className="practice-play-status" role="status"><Headphones size={19} /><span>{message}{listening && step ? <small>{chapters[step.chapterId - 1].transliteration} {step.chapterId}:{step.verseId}</small> : null}</span></div> : null}
    <button type="button" className="primary-action" disabled={!valid || starting || !voiceAvailable || !speedAvailable} onClick={listening ? stop : listen}>{listening ? <Square size={18} /> : <Play size={18} />}{listening ? 'Stop listening' : 'Listen and repeat'}</button>
    <div className="practice-start-actions"><button type="button" className="secondary-action" disabled={!valid || starting} onClick={() => { void practise(false); }}><Brain size={18} />Practise from memory</button><button type="button" className="secondary-action" disabled={!valid || starting} onClick={() => { void practise(true); }}>Test me</button></div>
    {onTajweedQuiz ? <button type="button" className="secondary-action tajweed-quiz-open" onClick={onTajweedQuiz}><BookOpenCheck size={18} />Tajweed quiz</button> : null}
    {onTajweedDrill ? <button type="button" className="secondary-action tajweed-drill-open" onClick={onTajweedDrill}><AudioLines size={18} />Tajweed practice</button> : null}
    <p className="practice-note">“Test me” picks one verse from your range. Questions change until you have tried every verse. Listening needs internet. Tap the microphone when you are ready to recite.</p>
  </Sheet>;
}
