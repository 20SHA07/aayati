'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  EyeOff,
  GripHorizontal,
  Layers3,
  ListFilter,
  Menu,
  Mic2,
  Search,
  Settings,
  Square,
  X,
} from 'lucide-react';
import type { Preferences } from './app-model';
import { chapters } from './data';
import type { Chapter } from './data';
import { RadioRow, Toast } from './ui';
import {
  findAyahIdBySurah,
  findPage,
  getAyahMeta,
  getJuzMeta,
  getPageMeta,
  getRubAlHizbMeta,
} from 'quran-meta/hafs';
import type { AyahNo, Juz, Page as QuranPage, RubAlHizbId, Surah } from 'quran-meta/hafs';

type ReaderOverlay = null | 'navigation' | 'layout';
type NavTab = 'Chapters' | 'Parts' | 'Bookmarks';
type RecitationStatus = 'idle' | 'connecting' | 'live';
type VerseReference = { chapterId: number; verseId: number };
type SearchResult = Chapter & { targetVerse?: number; targetPage?: number };
type MushafWord = {
  id: number;
  position: number;
  charType: string;
  code: string;
  text: string;
  lineNumber: number;
  chapterId: number;
  verseId: number;
};
type MushafSpecialLine = { lineNumber: number; kind: 'surah-header' | 'basmala'; chapterId: number };
type MushafPageData = {
  pageNumber: number;
  firstVerse: string;
  lastVerse: string;
  words: MushafWord[];
  specialLines: MushafSpecialLine[];
};

const recentReads = [{ chapterId: 1, label: 'Al-Fatihah', detail: '1:1 · Page 1' }, { chapterId: 2, label: 'Al-Baqarah', detail: '2:1 · Page 2' }, { chapterId: 50, label: 'Qaf', detail: '50:1 · Page 518' }, { chapterId: 21, label: 'Al-Anbya', detail: '21:91 · Page 330' }];

function formatTimer(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }
function quranPage(value: number) { return value as QuranPage; }
function surah(value: number) { return value as Surah; }
function ayah(value: number) { return value as AyahNo; }
function juz(value: number) { return value as Juz; }
function rub(value: number) { return value as RubAlHizbId; }
function referenceKey(reference: VerseReference) { return `${reference.chapterId}:${reference.verseId}`; }

const pageDataCache = new Map<number, Promise<MushafPageData>>();
const pageFontCache = new Map<number, Promise<string>>();
const centeredMushafLines: Record<number, number[]> = {
  255: [2], 528: [9], 534: [6], 545: [6], 586: [1], 593: [2], 594: [5],
  600: [10], 602: [5, 15], 603: [10, 15], 604: [4, 9, 14, 15],
};

function fetchMushafPage(pageNumber: number) {
  const cached = pageDataCache.get(pageNumber);
  if (cached) return cached;
  const request = fetch(`/quran-pages-v1/${pageNumber}.json`).then(async (response) => {
    if (!response.ok) throw new Error('Quran page unavailable');
    const data = await response.json() as MushafPageData;
    if (data.pageNumber !== pageNumber || data.words.some((word) => word.lineNumber < 1 || word.lineNumber > 15)) throw new Error('Unexpected Quran page data');
    return data;
  });
  pageDataCache.set(pageNumber, request);
  return request;
}

function loadMushafFont(pageNumber: number) {
  const cached = pageFontCache.get(pageNumber);
  if (cached) return cached;
  const family = `qcf-v1-page-${pageNumber}`;
  const request = (async () => {
    const face = new FontFace(family, `url("/quran-fonts/v1/p${pageNumber}.woff2") format("woff2")`);
    face.display = 'block';
    document.fonts.add(face);
    await face.load();
    return family;
  })();
  pageFontCache.set(pageNumber, request);
  return request;
}

function shouldCenterMushafLine(pageNumber: number, lineNumber: number) {
  return pageNumber <= 2 || centeredMushafLines[pageNumber]?.includes(lineNumber) === true;
}

export function ReaderPage({ preferences, updatePreferences, onBack, onSettings }: { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void; onBack: () => void; onSettings: () => void }) {
  const [chapterId, setChapterId] = useState(1);
  const [pageNumber, setPageNumber] = useState(1);
  const [mushafPage, setMushafPage] = useState<MushafPageData | null>(null);
  const [mushafFont, setMushafFont] = useState<{ pageNumber: number; family: string } | null>(null);
  const [view, setView] = useState<'reader' | 'search'>('reader');
  const [overlay, setOverlay] = useState<ReaderOverlay>(null);
  const [navTab, setNavTab] = useState<NavTab>('Chapters');
  const [sortOrder, setSortOrder] = useState<'Ascending' | 'Descending'>('Ascending');
  const [sortOpen, setSortOpen] = useState(false);
  const [expandedJuz, setExpandedJuz] = useState<number | null>(1);
  const [hiddenLive, setHiddenLive] = useState(false);
  const [revealCount, setRevealCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [bookmarks, setBookmarks] = useState<Array<{ chapterId: number; verseId: number }>>([]);
  const [bookmarksReady, setBookmarksReady] = useState(false);
  const [contextVerse, setContextVerse] = useState<VerseReference | null>(null);
  const [recitation, setRecitation] = useState<RecitationStatus>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [micLevel, setMicLevel] = useState(0.08);
  const [demoMic, setDemoMic] = useState(false);
  const [drawerOffset, setDrawerOffset] = useState(0);
  const touchStartX = useRef<number | null>(null);
  const drawerStartY = useRef<number | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationRef = useRef<number | null>(null);
  const recitationGenerationRef = useRef(0);
  const recitationStartTimerRef = useRef<number | null>(null);
  const chapterRequestRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const pageMeta = useMemo(() => getPageMeta(quranPage(pageNumber)), [pageNumber]);
  const mushafFontFamily = mushafFont?.pageNumber === pageNumber ? mushafFont.family : null;
  const allWords = useMemo(() => (mushafPage?.words ?? []).filter((word) => word.charType === 'word').map((word, wordIndex) => ({ ...word, word: word.text, wordIndex })), [mushafPage]);
  const globalWordIndexes = useMemo(() => new Map(allWords.map((word, index) => [word.id, index])), [allWords]);
  const wordsByLine = useMemo(() => {
    const lines = new Map<number, MushafWord[]>();
    for (const word of mushafPage?.words ?? []) {
      const line = lines.get(word.lineNumber) ?? [];
      line.push(word);
      lines.set(word.lineNumber, line);
    }
    return lines;
  }, [mushafPage]);
  const specialLines = useMemo(() => new Map((mushafPage?.specialLines ?? []).map((line) => [line.lineNumber, line])), [mushafPage]);
  const activeGlobalWord = recitation === 'live' && allWords.length > 0 ? Math.min(allWords.length - 1, Math.floor(elapsed / 1.15)) : -1;
  const activeReference = activeGlobalWord >= 0 ? allWords[activeGlobalWord] ?? null : null;
  const displayReference = activeReference ?? { chapterId: pageMeta.first[0], verseId: pageMeta.first[1] };
  const chapterMeta = chapters[displayReference.chapterId - 1] ?? chapters[0];
  const ayahMeta = getAyahMeta(findAyahIdBySurah(surah(displayReference.chapterId), ayah(displayReference.verseId)));

  function flash(message: string) { if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current); setToast(message); toastTimerRef.current = window.setTimeout(() => setToast(null), 1700); }
  async function loadPage(next: number) {
    const requestedPage = Math.min(604, Math.max(1, next));
    if (requestedPage === pageNumber && mushafPage?.pageNumber === requestedPage) return;
    const requestedMeta = getPageMeta(quranPage(requestedPage));
    const requestId = ++chapterRequestRef.current;
    try {
      void loadMushafFont(requestedPage);
      const loadedPage = await fetchMushafPage(requestedPage);
      if (requestId !== chapterRequestRef.current) return;
      if (recitation !== 'idle') stopRecitation();
      setMushafPage(loadedPage);
      setChapterId(requestedMeta.first[0]);
      setPageNumber(requestedPage);
      setRevealCount(0);
      setContextVerse(null);
    } catch { if (requestId === chapterRequestRef.current) flash('This Quran page could not be loaded'); }
  }
  function changeReference(nextChapter: number, nextVerse = 1) { setDrawerOffset(0); setSortOpen(false); setOverlay(null); setView('reader'); void loadPage(findPage(surah(nextChapter), ayah(nextVerse))); }
  function changePage(next: number) { void loadPage(next); }

  function cleanupMicrophone() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
  }

  async function startRecitation() {
    const generation = ++recitationGenerationRef.current;
    setRecitation('connecting'); setElapsed(0); setDemoMic(false);
    flash('Demo word tracking · not correctness assessment');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation !== recitationGenerationRef.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      streamRef.current = stream;
      const context = new AudioContext();
      audioContextRef.current = context;
      const analyser = context.createAnalyser(); analyser.fftSize = 128;
      context.createMediaStreamSource(stream).connect(analyser);
      const values = new Uint8Array(analyser.frequencyBinCount);
      const sample = () => { if (generation !== recitationGenerationRef.current) return; analyser.getByteFrequencyData(values); const average = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length); setMicLevel(Math.min(1, Math.max(.06, average / 105))); animationRef.current = requestAnimationFrame(sample); };
      sample();
    } catch {
      if (generation !== recitationGenerationRef.current) return;
      setDemoMic(true); flash('Microphone unavailable · demo tracking active');
    }
    if (generation !== recitationGenerationRef.current) return;
    recitationStartTimerRef.current = window.setTimeout(() => { if (generation === recitationGenerationRef.current) setRecitation('live'); }, 700);
  }

  function stopRecitation() { recitationGenerationRef.current += 1; if (recitationStartTimerRef.current) window.clearTimeout(recitationStartTimerRef.current); recitationStartTimerRef.current = null; cleanupMicrophone(); setRecitation('idle'); setElapsed(0); setMicLevel(.08); setDemoMic(false); }

  useEffect(() => {
    let active = true;
    const requestId = ++chapterRequestRef.current;
    void fetchMushafPage(1).then((loadedPage) => {
      if (active && requestId === chapterRequestRef.current) setMushafPage(loadedPage);
    }).catch(() => { if (active) setToast('This Quran page could not be loaded'); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void loadMushafFont(pageNumber).then((family) => { if (active) setMushafFont({ pageNumber, family }); }).catch(() => { if (active) setMushafFont(null); });
    for (const neighbor of [pageNumber - 1, pageNumber + 1]) {
      if (neighbor >= 1 && neighbor <= 604) {
        void fetchMushafPage(neighbor).catch(() => undefined);
        void loadMushafFont(neighbor).catch(() => undefined);
      }
    }
    return () => { active = false; };
  }, [pageNumber]);
  useEffect(() => { if (recitation !== 'live') return; const timer = window.setInterval(() => setElapsed((value) => value + .25), 250); return () => window.clearInterval(timer); }, [recitation]);
  useEffect(() => () => { recitationGenerationRef.current += 1; if (recitationStartTimerRef.current) window.clearTimeout(recitationStartTimerRef.current); if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current); cleanupMicrophone(); }, []);
  useEffect(() => { if (!demoMic || recitation !== 'live') return; const timer = window.setInterval(() => setMicLevel(.15 + Math.random() * .62), 170); return () => window.clearInterval(timer); }, [demoMic, recitation]);
  useEffect(() => { const timer = window.setTimeout(() => { try { const saved = window.localStorage.getItem('hifz-bookmarks-v1'); if (saved) setBookmarks(JSON.parse(saved) as Array<{ chapterId: number; verseId: number }>); } catch { /* bookmark persistence is optional */ } setBookmarksReady(true); }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (!bookmarksReady) return; try { window.localStorage.setItem('hifz-bookmarks-v1', JSON.stringify(bookmarks)); } catch { /* bookmark persistence is optional */ } }, [bookmarks, bookmarksReady]);

  const searchResults = useMemo<SearchResult[]>(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];
    const reference = normalized.match(/^(\d{1,3}):(\d{1,3})$/);
    if (reference) { const id = Number(reference[1]); const verse = Number(reference[2]); return chapters.filter((item) => item.id === id && verse >= 1 && verse <= item.total_verses).map((item) => ({ ...item, targetVerse: verse })); }
    const pageMatch = normalized.match(/(?:pg|page)\s*(\d+)/);
    if (pageMatch) { const targetPage = Math.min(604, Math.max(1, Number(pageMatch[1]))); const id = getPageMeta(quranPage(targetPage)).first[0]; return chapters.filter((item) => item.id === id).map((item) => ({ ...item, targetPage })); }
    return chapters.filter((item) => `${item.transliteration} ${item.name} ${item.translation}`.toLowerCase().includes(normalized)).slice(0, 14);
  }, [query]);

  function beginLongPress(reference: VerseReference) { longPressTimer.current = window.setTimeout(() => setContextVerse(reference), 520); }
  function cancelLongPress() { if (longPressTimer.current) window.clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  function toggleBookmark(reference: VerseReference) { const exists = bookmarks.some((item) => item.chapterId === reference.chapterId && item.verseId === reference.verseId); setBookmarks((current) => exists ? current.filter((item) => !(item.chapterId === reference.chapterId && item.verseId === reference.verseId)) : [...current, reference]); setContextVerse(null); flash(exists ? 'Bookmark removed' : 'Verse bookmarked'); }
  function openSearchResult(result: SearchResult) { setView('reader'); if (result.targetPage) void loadPage(result.targetPage); else changeReference(result.id, result.targetVerse ?? 1); }

  if (view === 'search') return (
    <main className="reader-page search-page">
      <header><button type="button" onClick={() => setView('reader')} aria-label="Back to Quran"><ChevronLeft size={20} /></button><h1>Search</h1></header>
      <section className="search-results" aria-label="Quran search results">{query && searchResults.length === 0 ? <div className="search-empty"><Search size={28} /><h2>No results</h2><p>Try a chapter name, verse reference, or page number.</p></div> : searchResults.map((result) => <button type="button" key={`${result.id}-${'targetVerse' in result ? result.targetVerse ?? '' : ''}-${'targetPage' in result ? result.targetPage ?? '' : ''}`} onClick={() => openSearchResult(result)}><span>{result.id}</span><span><b>{result.transliteration}</b><small>{'targetPage' in result && result.targetPage ? `Page ${result.targetPage}` : 'targetVerse' in result && result.targetVerse ? `${result.id}:${result.targetVerse}` : `${result.translation} · ${result.total_verses} verses`}</small></span><strong dir="rtl">{result.name}</strong><ChevronRight size={16} /></button>)}</section>
      <div className="search-dock"><label><Search size={18} /><input aria-label="Search by chapter, verse reference, or page" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="eg. Al-Fatihah, 1:4, pg 62, ..." /></label><button type="button" aria-label="Voice search demo" onClick={() => flash('Voice search needs the Quran speech service') }><Mic2 size={21} /></button></div>
      {toast ? <Toast>{toast}</Toast> : null}
    </main>
  );

  return (
    <main className="reader-page">
      <header className="reader-header">
        <button type="button" onClick={() => setOverlay('navigation')} aria-label="Open Quran navigation"><Menu size={21} /></button>
        <button className="reader-location" type="button" onClick={() => setOverlay('navigation')}>
          <span><b>{chapterMeta.transliteration}</b><small>Page {pageNumber} · Juz {ayahMeta.juz} · Hizb {ayahMeta.hizbId}{activeReference ? ` · ${activeReference.chapterId}:${activeReference.verseId}` : ''}</small></span><Bookmark size={16} />
        </button>
        <button type="button" onClick={() => { if (recitation !== 'idle') stopRecitation(); setView('search'); }} aria-label="Search Quran"><Search size={20} /></button>
        <span className="reader-trial" aria-label="Seven trial days remaining">7</span>
        <button type="button" onClick={onSettings} aria-label="Reader settings"><Settings size={20} /></button>
      </header>
      {recitation !== 'idle' ? <div className="live-strip" aria-live="polite"><span><i />{recitation === 'connecting' ? 'Connecting…' : formatTimer(Math.floor(elapsed))}<small>DEMO TRACKING</small></span><b dir="rtl">{recitation === 'live' && elapsed > 2 ? allWords.slice(0, Math.min(4, activeGlobalWord + 1)).map((item) => item.word).join(' ') : ''}</b></div> : null}
      <section className={`mushaf-viewport layout-${preferences.readingLayout.toLowerCase().replaceAll(' ', '-').replace('/', '')}`} onTouchStart={(event) => { touchStartX.current = event.touches[0].clientX; }} onTouchEnd={(event) => { if (touchStartX.current == null) return; const delta = event.changedTouches[0].clientX - touchStartX.current; if (delta > 55) changePage(pageNumber - 1); if (delta < -55) changePage(pageNumber + 1); touchStartX.current = null; }}>
        <div className="mushaf-frame">
          <div
            className={`quran-lines ${hiddenLive ? 'verses-hidden' : ''} ${mushafFontFamily ? 'qcf-ready' : 'qcf-pending'}`}
            dir="rtl"
            key={pageNumber}
            data-page={pageNumber}
            style={{ '--qcf-page-font': mushafFontFamily ? `"${mushafFontFamily}"` : '"Noto Naskh Arabic"' } as React.CSSProperties}
          >
            {Array.from({ length: 15 }, (_, index) => index + 1).map((lineNumber) => {
              const specialLine = specialLines.get(lineNumber);
              if (specialLine?.kind === 'surah-header') {
                return <div className="mushaf-line mushaf-surah-header" data-line={lineNumber} key={`special-${lineNumber}`}><div className="surah-cartouche"><span className="surah-ornament" aria-hidden="true"><i /><i /><i /></span><b>سُورَةُ {chapters[specialLine.chapterId - 1]?.name}</b><span className="surah-ornament" aria-hidden="true"><i /><i /><i /></span></div></div>;
              }
              if (specialLine?.kind === 'basmala') {
                return <div className="mushaf-line mushaf-basmala" data-line={lineNumber} key={`special-${lineNumber}`}><span className="basmala-calligraphy" role="img" aria-label="بسم الله الرحمن الرحيم" /></div>;
              }
              const lineWords = wordsByLine.get(lineNumber) ?? [];
              const centeredLine = shouldCenterMushafLine(pageNumber, lineNumber);
              return <div className={`mushaf-line mushaf-text-line ${centeredLine ? 'centered-line' : ''} ${lineWords.length === 0 ? 'empty-line' : ''}`} id={`Page${pageNumber}-Line${lineNumber}`} data-line={lineNumber} key={lineNumber} aria-label={lineWords.length > 0 ? `Quran page ${pageNumber}, line ${lineNumber}` : undefined} aria-hidden={lineWords.length === 0 ? true : undefined}>
                {lineWords.map((word) => {
                  const reference = { chapterId: word.chapterId, verseId: word.verseId };
                  const globalIndex = globalWordIndexes.get(word.id);
                  const isEndMarker = word.charType === 'end';
                  const active = globalIndex === activeGlobalWord;
                  const currentAyah = activeReference?.chapterId === word.chapterId && activeReference.verseId === word.verseId;
                  const revealed = isEndMarker || !hiddenLive || (globalIndex !== undefined && (globalIndex < revealCount || active));
                  const similar = preferences.similarPhrases && /ٱلرَّحۡمَٰن|ٱلرَّحِيم|ٱلصِّرَٰط/.test(word.text);
                  const historicMistake = preferences.mistakeHistory && word.chapterId === 1 && word.verseId === 2 && word.position === 2;
                  const renderedText = mushafFontFamily ? word.code : isEndMarker ? `۝${word.text}` : word.text;
                  return <span
                    className={`mushaf-token ${word.charType === 'word' ? 'quran-word' : 'mushaf-sign'} ${isEndMarker ? 'ayah-marker' : ''} ${active ? 'active-word' : ''} ${currentAyah ? 'current-ayah' : ''} ${similar ? 'similar-word' : ''} ${historicMistake ? 'mistake-word' : ''} ${revealed ? '' : 'hidden-word'} ${isEndMarker && hiddenLive && preferences.hideMarkers ? 'hidden-marker' : ''}`}
                    data-word-id={word.id}
                    data-verse={referenceKey(reference)}
                    data-char-type={word.charType}
                    key={word.id}
                    role={isEndMarker ? 'button' : undefined}
                    tabIndex={isEndMarker ? 0 : undefined}
                    aria-label={isEndMarker ? `${chapters[word.chapterId - 1]?.transliteration} verse ${word.verseId}. Open verse actions` : undefined}
                    onClick={isEndMarker ? () => setContextVerse(reference) : undefined}
                    onPointerDown={() => beginLongPress(reference)}
                    onPointerUp={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onContextMenu={(event) => event.preventDefault()}
                    onKeyDown={isEndMarker ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setContextVerse(reference); } } : undefined}
                    dangerouslySetInnerHTML={{ __html: renderedText }}
                  />;
                })}
              </div>;
            })}
          </div>
        </div>
        <button className="page-edge previous" type="button" onClick={() => changePage(pageNumber - 1)} aria-label="Previous Quran page"><ChevronLeft size={18} /></button><button className="page-edge next" type="button" onClick={() => changePage(pageNumber + 1)} aria-label="Next Quran page"><ChevronRight size={18} /></button>
      </section>
      <section className="reader-deck"><div className="reader-metrics"><span><b>0</b><small>Mistakes</small></span><span><b>0 /pg</b><small>Average</small></span><span><b>—</b><small>Demo accuracy</small></span></div><div className="reader-actions"><button type="button" onClick={() => setOverlay('layout')} aria-label="Mushaf layout"><BookOpen size={21} /></button><button className={hiddenLive ? 'active' : ''} type="button" aria-pressed={hiddenLive} onClick={() => { const next = !hiddenLive; setHiddenLive(next); setRevealCount(0); flash(`Hidden Verses: ${next ? 'Enabled' : 'Disabled'}`); }} aria-label="Toggle hidden verses"><EyeOff size={21} /></button>{hiddenLive ? <><button type="button" onClick={() => setRevealCount((value) => Math.min(allWords.length, value + 1))} aria-label="Reveal next word"><ChevronLeft size={21} /></button><button type="button" onClick={() => setRevealCount((value) => Math.min(allWords.length, value + 7))} aria-label="Reveal next phrase"><ChevronsLeft size={21} /></button></> : null}<button className={preferences.mistakeHistory ? 'active' : ''} type="button" aria-pressed={preferences.mistakeHistory} onClick={() => { const next = !preferences.mistakeHistory; updatePreferences({ mistakeHistory: next }); flash(`Mistake History: ${next ? 'Enabled' : 'Disabled'}`); }} aria-label="Mistake history"><ListFilter size={21} /></button><button className={preferences.similarPhrases ? 'active' : ''} type="button" aria-pressed={preferences.similarPhrases} onClick={() => { const next = !preferences.similarPhrases; updatePreferences({ similarPhrases: next }); flash(`Similar Phrases: ${next ? 'Enabled' : 'Disabled'}`); }} aria-label="Similar phrases"><Layers3 size={21} /></button><button className={`mic-control ${recitation !== 'idle' ? 'recording' : ''}`} style={{ '--mic-level': micLevel } as React.CSSProperties} type="button" onClick={recitation === 'idle' ? startRecitation : stopRecitation} aria-label={recitation === 'idle' ? 'Start demo recitation tracking' : 'Stop demo recitation tracking'}>{recitation === 'connecting' ? <span className="mic-spinner" /> : recitation === 'live' ? <Square size={18} fill="currentColor" /> : <Mic2 size={24} />}</button></div><button className="reader-back" type="button" onClick={onBack}>Back to dashboard</button></section>
      {toast ? <Toast>{toast}</Toast> : null}
      {contextVerse ? <div className="verse-context" role="dialog" aria-label={`Verse ${contextVerse.chapterId}:${contextVerse.verseId} actions`}><span>{contextVerse.chapterId}:{contextVerse.verseId}</span><button type="button" onClick={() => toggleBookmark(contextVerse)}><Bookmark size={17} />{bookmarks.some((item) => item.chapterId === contextVerse.chapterId && item.verseId === contextVerse.verseId) ? 'Remove bookmark' : 'Bookmark verse'}</button><button type="button" onClick={() => setContextVerse(null)} aria-label="Close verse actions"><X size={17} /></button></div> : null}
      {overlay === 'navigation' ? <NavigationDrawer chapterId={chapterId} navTab={navTab} setNavTab={setNavTab} sortOrder={sortOrder} setSortOrder={setSortOrder} sortOpen={sortOpen} setSortOpen={setSortOpen} expandedJuz={expandedJuz} setExpandedJuz={setExpandedJuz} bookmarks={bookmarks} onSelect={changeReference} onClose={() => { setDrawerOffset(0); setSortOpen(false); setOverlay(null); }} offset={drawerOffset} setOffset={setDrawerOffset} startYRef={drawerStartY} /> : null}
      {overlay === 'layout' ? <LayoutSheet preferences={preferences} updatePreferences={updatePreferences} onClose={() => setOverlay(null)} /> : null}
    </main>
  );
}

function NavigationDrawer({ chapterId, navTab, setNavTab, sortOrder, setSortOrder, sortOpen, setSortOpen, expandedJuz, setExpandedJuz, bookmarks, onSelect, onClose, offset, setOffset, startYRef }: { chapterId: number; navTab: NavTab; setNavTab: (tab: NavTab) => void; sortOrder: 'Ascending' | 'Descending'; setSortOrder: (value: 'Ascending' | 'Descending') => void; sortOpen: boolean; setSortOpen: (value: boolean) => void; expandedJuz: number | null; setExpandedJuz: (value: number | null) => void; bookmarks: VerseReference[]; onSelect: (id: number, verse?: number) => void; onClose: () => void; offset: number; setOffset: (value: number) => void; startYRef: React.MutableRefObject<number | null> }) {
  const orderedJuz = Array.from({ length: 30 }, (_, index) => index + 1);
  if (sortOrder === 'Descending') orderedJuz.reverse();

  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [onClose]);

  function drawerMove(event: React.PointerEvent) { if (startYRef.current == null) return; setOffset(Math.max(0, event.clientY - startYRef.current)); }
  function drawerEnd(event: React.PointerEvent) { const finalOffset = startYRef.current == null ? offset : Math.max(0, event.clientY - startYRef.current); startYRef.current = null; if (finalOffset > 170) { setOffset(0); onClose(); } else setOffset(0); }

  return <div className="drawer-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <section className="quran-drawer" role="dialog" aria-modal="true" aria-label="Quran navigation" style={{ transform: `translateY(${offset}px)` }} onPointerMove={drawerMove} onPointerUp={drawerEnd} onPointerCancel={drawerEnd}>
      <button className="drawer-grabber" type="button" onPointerDown={(event) => { startYRef.current = event.clientY - offset; (event.currentTarget.parentElement as HTMLElement)?.setPointerCapture(event.pointerId); }} aria-label="Drag navigation drawer"><GripHorizontal size={26} /></button>
      <div className="drawer-scroll">
        <SectionLabel title="Recently Read" />
        <div className="recent-reads">{recentReads.map((item) => <button className={chapterId === item.chapterId ? 'active' : ''} type="button" key={item.chapterId} onClick={() => onSelect(item.chapterId)}><span>{item.chapterId}</span><b>{item.label}</b><small>{item.detail}</small></button>)}</div>
        <h2>Chapter and Juz Lists</h2>
        <div className="drawer-tabs" role="tablist" aria-label="Quran navigation sections">{(['Chapters', 'Parts', 'Bookmarks'] as NavTab[]).map((tab) => <button className={navTab === tab ? 'active' : ''} type="button" role="tab" aria-selected={navTab === tab} key={tab} onClick={() => { setNavTab(tab); setSortOpen(false); }}>{tab}</button>)}</div>
        <div className="drawer-filters"><div><small>SORT BY</small><button type="button" aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => setSortOpen(!sortOpen)}>{sortOrder.toUpperCase()}<ChevronDown size={13} /></button>{sortOpen ? <div className="sort-menu" role="menu">{(['Ascending', 'Descending'] as const).map((value) => <button type="button" role="menuitemradio" aria-checked={sortOrder === value} key={value} onClick={() => { setSortOrder(value); setSortOpen(false); }}>{sortOrder === value ? <Check size={13} /> : <span />}{value}</button>)}</div> : null}</div><div><small>SHOWN PROGRESS</small><button type="button" disabled aria-label="Shown progress: Memorization">MEMORIZATION<ChevronDown size={13} /></button></div></div>

        {navTab === 'Chapters' ? <div className="drawer-chapters" role="tabpanel">{orderedJuz.map((juzNumber) => { const meta = getJuzMeta(juz(juzNumber)); const chapterIds = Array.from({ length: meta.last[0] - meta.first[0] + 1 }, (_, index) => meta.first[0] + index); if (sortOrder === 'Descending') chapterIds.reverse(); return <section key={juzNumber} id={`juz-${juzNumber}`}><h3>JUZ {juzNumber}</h3>{chapterIds.map((chapterNumber) => { const item = chapters[chapterNumber - 1]; const startsAt = chapterNumber === meta.first[0] ? meta.first[1] : 1; return <button className={item.id === chapterId ? 'current' : ''} type="button" key={`${juzNumber}-${item.id}`} onClick={() => onSelect(item.id, startsAt)}><span>{item.id}</span><span><b>{item.transliteration}</b><small>{item.total_verses} verses · starts {item.id}:{startsAt}</small>{item.id === 2 ? <i><em /></i> : null}</span><strong dir="rtl">{item.name}</strong><ChevronRight size={15} /></button>; })}</section>; })}</div> : null}

        {navTab === 'Parts' ? <div className="parts-list" role="tabpanel">{orderedJuz.map((juzNumber) => { const meta = getJuzMeta(juz(juzNumber)); return <section key={juzNumber} id={`part-${juzNumber}`}><button type="button" aria-expanded={expandedJuz === juzNumber} onClick={() => setExpandedJuz(expandedJuz === juzNumber ? null : juzNumber)}><span>{juzNumber}</span><span><b>Juz {juzNumber}</b><small>{chapters[meta.first[0] - 1]?.transliteration} {meta.first[0]}:{meta.first[1]}</small></span><strong dir="rtl">الجزء {juzNumber}</strong><ChevronDown className={expandedJuz === juzNumber ? 'rotated' : ''} size={16} /></button>{expandedJuz === juzNumber ? <div className="part-subdivisions">{Array.from({ length: 8 }, (_, quarter) => { const quarterMeta = getRubAlHizbMeta(rub((juzNumber - 1) * 8 + quarter + 1)); return <button type="button" key={quarter} onClick={() => onSelect(quarterMeta.first[0], quarterMeta.first[1])}><i /> <span>{quarter === 0 ? 'Start' : `Quarter ${quarter + 1}`} · {chapters[quarterMeta.first[0] - 1]?.transliteration} {quarterMeta.first[0]}:{quarterMeta.first[1]}</span><ChevronRight size={14} /></button>; })}</div> : null}</section>; })}</div> : null}

        {navTab === 'Bookmarks' ? bookmarks.length ? <div className="bookmark-list" role="tabpanel">{bookmarks.map((item) => <button type="button" key={`${item.chapterId}-${item.verseId}`} onClick={() => onSelect(item.chapterId, item.verseId)}><Bookmark size={17} /><span><b>{chapters[item.chapterId - 1]?.transliteration}</b><small>{item.chapterId}:{item.verseId} · Page {findPage(surah(item.chapterId), ayah(item.verseId))}</small></span><ChevronRight size={16} /></button>)}</div> : <div className="bookmarks-empty" role="tabpanel"><Bookmark size={28} /><h3>You have no bookmarks</h3><p>To create one, long press on an ayah and then tap the bookmark button.</p></div> : null}
      </div>
      {navTab !== 'Bookmarks' ? <aside className="juz-rail" aria-label="Jump to Juz">{Array.from({ length: 30 }, (_, index) => index + 1).map((juzNumber) => <button type="button" key={juzNumber} onClick={() => document.getElementById(navTab === 'Parts' ? `part-${juzNumber}` : `juz-${juzNumber}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{juzNumber}</button>)}</aside> : null}
    </section>
  </div>;
}

function SectionLabel({ title }: { title: string }) { return <div className="drawer-section-label"><h2>{title}</h2></div>; }

function LayoutSheet({ preferences, updatePreferences, onClose }: { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void; onClose: () => void }) {
  useEffect(() => { const dismiss = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', dismiss); return () => window.removeEventListener('keydown', dismiss); }, [onClose]);
  return <div className="drawer-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}><section className="layout-sheet" role="dialog" aria-modal="true" aria-labelledby="layout-sheet-title"><span className="sheet-grabber" /><button className="sheet-close" type="button" onClick={onClose} aria-label="Close Mushaf layout"><X size={18} /></button><h1 id="layout-sheet-title">Mushaf Layout</h1><small>READING LAYOUT</small><p>Select how you wish to read the Quran.</p><div className="layout-options" role="radiogroup" aria-label="Reading layout">{(['Book', 'Quran Text', 'Translation / Transliteration'] as const).map((item) => <RadioRow key={item} title={item} subtitle={item === 'Book' ? 'Madani Mushaf (1405)' : item === 'Quran Text' ? 'Resizable Quran Text' : 'Dr. Mustafa Khattab, The Clear Quran'} selected={preferences.readingLayout === item} onClick={() => updatePreferences({ readingLayout: item })} />)}</div><button className="layout-font-row" type="button" onClick={() => updatePreferences({ readingLayout: 'Book' })}><span><small>MUSHAF LAYOUT AND FONT</small><b>Madani Mushaf (1405)</b></span><ChevronRight size={17} /></button></section></div>;
}
