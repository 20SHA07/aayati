'use client';

import { useCallback, Fragment, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  Download,
  EyeOff,
  GripHorizontal,
  Highlighter,
  Home,
  Languages,
  Layers3,
  Brain,
  ArrowDownUp,
  Menu,
  MoreHorizontal,
  Mic,
  Search,
  Settings,
  SkipForward,
  Square,
  Text,
  X,
  ChevronUp,
} from 'lucide-react';
import type { Preferences } from './app-model';
import { QuranRecitationLocator } from '@hifz/recitation-core';
import { chapters } from './data';
import type { Chapter } from './data';
import { Sheet, Toast } from './ui';
import { GlassBubble } from './glass-bubble';
import { VerseWave } from './verse-wave';
import type { WaveWord } from './verse-wave-shape';
import { QuranSearchPanel, SimilarPhrasesPanel } from './quran-search-panel';
import { parseGotoQuery, type GotoResult } from './goto-query';
import { ReaderPracticeSheet } from './reader-practice';
import { TajweedQuizSheet } from './reader-tajweed';
import { TajweedDrillSheet } from './reader-tajweed-drill';
import { RecitationModeSheet } from './recitation-mode-sheet';
import { nextHintWordKeys, practiceEndWordKey, validPracticeRange, wordInPracticeRange, type PracticeRange } from './practice-tools';
import { useReaderPageSwipe } from './reader-page-swipe';
import { useMushafLineFit } from './use-mushaf-fit';
import { useOfflineRecitation, type VoiceResult } from './use-offline-recitation';
import { useRecitationWarning } from './use-recitation-warning';
import { VoicePackSheet } from './voice-pack-sheet';
import { followForms } from './follow-forms';
import { movesByItself } from './jump-rule';
import { useVowelCheck, wordRuns, type VowelReport } from './use-vowel-check';
import { LetterReveal, WordGlide, letterEdge, type LetterMessage } from './letter-reveal';
import { wordKeyAt } from './verse-keys';
import { SurahInfoSheet, TopicsSheet } from './quran-knowledge-sheets';
import { VerseQuickCard, VerseSheet, type VerseTab } from './verse-sheet';
import { loadRecitationReference, RecitationReferenceWindow, referenceOrdinal } from '@hifz/recitation-core';
import { QuranTranscriptAligner, gradeTashkeel, orthographicForms, referenceWordKey, type AlignmentSnapshot } from '@hifz/recitation-core';
import { getRecitationResumeWordKey, ReaderSessionJournal } from './reader-session';
import { getProgressStats, getVerseWordKeys, getWordPage, parseWordKey, type RecitationSession } from './recitation-sessions';
import { mistakeHeat } from './mistake-heat';
import { deleteSessionRecordings, saveRecording } from './session-recordings';
import { useRecitationSessions } from './use-recitation-sessions';
import { changeReview } from './review-management';
import {
  findAyahIdBySurah,
  findPage,
  getAyahMeta,
  getJuzMeta,
  getPageMeta,
  getRubAlHizbMeta,
} from 'quran-meta/hafs';
import type { AyahNo, Juz, Page as QuranPage, RubAlHizbId, Surah } from 'quran-meta/hafs';
import { TAJWEED_FONT_SCRIPT, colorFontPaletteRules, fallbackMushafManifest, fetchMushafManifest, mushafFontFamily, mushafFontStack, mushafFontUrl, mushafPageUrl, resolveMushafScript, type MushafManifest, type MushafScript } from './mushaf-scripts';
import { fetchTafsirCatalog, fetchTafsirChapter, fetchTranslation, fetchTranslationCatalog, fetchWordTranslationCatalog, fetchWordTranslationChapter, translationLabel, wordGloss, type TafsirCatalog, type TranslationCatalog, type WordTranslationChapter, type WordTranslationCatalog } from './quran-resources';
import { TAJWEED_COLORS, TAJWEED_LEGEND, loadTajweedWords, parseTajweed } from './tajweed';

import { useWordAudio } from './use-word-audio';

type ReaderOverlay = null | 'navigation' | 'layout';
type NavTab = 'Chapters' | 'Parts' | 'Bookmarks';
type VerseReference = { chapterId: number; verseId: number };
type SearchResult = Chapter & { targetVerse?: number; targetPage?: number };
type MushafWord = {
  id: number;
  position: number;
  charType: string;
  code?: string;
  text: string;
  lineNumber: number;
  chapterId: number;
  verseId: number;
  /** Set when the glyph lives in another page's font (tajweed font script). */
  fontPage?: number;
};
type MushafSpecialLine = { lineNumber: number; kind: 'surah-header' | 'basmala'; chapterId: number };
type MushafPageData = {
  pageNumber: number;
  firstVerse: string;
  lastVerse: string;
  words: MushafWord[];
  specialLines: MushafSpecialLine[];
  centeredLines?: number[];
  fontPages?: number[];
};

const initialRecentReads: VerseReference[] = [{ chapterId: 1, verseId: 1 }, { chapterId: 2, verseId: 1 }, { chapterId: 50, verseId: 1 }, { chapterId: 21, verseId: 91 }];

/** Tajweed-marked word text as coloured spans; plain text when the markup is
 * absent or the rule has no dedicated colour. */
function tajweedNode(words: Record<string, string> | null, key: string, plain: string) {
  const marked = key ? words?.[key] : undefined;
  if (!marked) return plain;
  return parseTajweed(marked).map((span, index) => (span.rule && TAJWEED_COLORS[span.rule]
    ? <span key={index} className="tj" style={{ '--tj': TAJWEED_COLORS[span.rule] } as React.CSSProperties}>{span.text}</span>
    : <Fragment key={index}>{span.text}</Fragment>));
}
type ReadingVerse = { id: number; text: string; transliteration?: string; translation?: string };
type ReadingChapter = { id: number; verses: ReadingVerse[] };
type PreparedReaderPage = { page: MushafPageData; fontFamily: string | null; verses: Array<ReadingVerse & VerseReference>; layout: string; translationId: string };
const chapterDataCache = new Map<string, Promise<ReadingChapter>>();
function fetchReadingChapter(chapterId: number, translated = false) {
  const path = `/${translated ? 'quran-en' : 'quran'}/${chapterId}.json`;
  const cached = chapterDataCache.get(path);
  if (cached) return cached;
  const request = fetch(path).then(async (response) => {
    if (!response.ok) throw new Error('Quran text unavailable');
    return await response.json() as ReadingChapter;
  }).catch((error) => { chapterDataCache.delete(path); throw error; });
  chapterDataCache.set(path, request);
  return request;
}
function validReference(value: unknown): value is VerseReference {
  if (!value || typeof value !== 'object') return false;
  const { chapterId, verseId } = value as VerseReference;
  return Number.isInteger(chapterId) && chapterId >= 1 && chapterId <= 114 && Number.isInteger(verseId) && verseId >= 1 && verseId <= chapters[chapterId - 1].total_verses;
}
function normalizeSearch(value: string) { return value.toLowerCase().normalize('NFKD').replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/[’'\-]/g, '').replace(/\s+/g, ' ').trim(); }

function formatTimer(seconds: number) { return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }
function quranPage(value: number) { return value as QuranPage; }
function surah(value: number) { return value as Surah; }
function ayah(value: number) { return value as AyahNo; }
function juz(value: number) { return value as Juz; }
function rub(value: number) { return value as RubAlHizbId; }
function sessionClock() { return { iso: new Date().toISOString(), monotonicMs: performance.now() }; }
let knownWordsCache: ReadonlySet<string> | null = null;
function knownQuranWords(referenceText: readonly string[]) {
  if (!knownWordsCache) {
    const words = new Set<string>();
    // Most of the 77,000 words repeat: going through each different one once keeps
    // the first tap on the microphone from freezing the page.
    for (const word of new Set(referenceText)) for (const form of orthographicForms(word)) words.add(form);
    knownWordsCache = words;
  }
  return knownWordsCache;
}
function referenceKey(reference: VerseReference) { return `${reference.chapterId}:${reference.verseId}`; }

const pageDataCache = new Map<string, Promise<MushafPageData>>();
const pageFontCache = new Map<string, Promise<string>>();
// Centring for the bundled qpc-v1 print; other scripts carry centeredLines on
// their page JSON (written by the QUL importer from the layout's is_centered).
const centeredMushafLines: Record<number, number[]> = {
  255: [2], 528: [9], 534: [6], 545: [6], 586: [1], 593: [2], 594: [5],
  600: [10], 602: [5, 15], 603: [10, 15], 604: [4, 9, 14, 15],
};

function fetchMushafPage(script: MushafScript, pageNumber: number) {
  const cacheKey = `${script.id}:${pageNumber}`;
  const cached = pageDataCache.get(cacheKey);
  if (cached) return cached;
  const request = fetch(mushafPageUrl(script, pageNumber)).then(async (response) => {
    if (!response.ok) throw new Error('Quran page unavailable');
    const data = await response.json() as MushafPageData;
    await Promise.all((data.fontPages ?? []).map((other) => loadMushafFont(script, other)));
    if (data.pageNumber !== pageNumber || data.words.some((word) => word.lineNumber < 1 || word.lineNumber > script.linesPerPage)) throw new Error('Unexpected Quran page data');
    return data;
  }).catch((error) => { pageDataCache.delete(cacheKey); throw error; });
  pageDataCache.set(cacheKey, request);
  return request;
}

function loadMushafFont(script: MushafScript, pageNumber: number) {
  const cacheKey = script.kind === 'text' ? script.id : `${script.id}:${pageNumber}`;
  const cached = pageFontCache.get(cacheKey);
  if (cached) return cached;
  const family = mushafFontFamily(script, pageNumber);
  const request = (async () => {
    const url = mushafFontUrl(script, pageNumber);
    if (!url) return family;
    const format = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }[url.split('.').pop() ?? ''] ?? 'woff2';
    const face = new FontFace(family, `url("${url}") format("${format}")`);
    face.display = 'block';
    document.fonts.add(face);
    await face.load();
    if (script.id === TAJWEED_FONT_SCRIPT) {
      const style = document.head.appendChild(document.createElement('style'));
      style.textContent = colorFontPaletteRules(family).join('\n');
    }
    return family;
  })().catch((error) => { pageFontCache.delete(cacheKey); throw error; });
  pageFontCache.set(cacheKey, request);
  return request;
}

/** Overlay a catalog translation onto the bundled quran-en verses (which also
 * carry the transliteration). `quran-en` needs no extra fetch. */
async function applyTranslation(verses: Array<ReadingVerse & VerseReference>, translationId: string) {
  if (translationId === 'quran-en') return verses;
  const data = await fetchTranslation(translationId);
  if (!data) return verses;
  return verses.map((verse) => ({ ...verse, translation: data.chapters[verse.chapterId - 1]?.[verse.verseId - 1] ?? verse.translation }));
}

async function prepareReaderPage(script: MushafScript, pageNumber: number, layout: string, translationId = 'quran-en'): Promise<PreparedReaderPage> {
  const [page, fontFamily] = await Promise.all([fetchMushafPage(script, pageNumber), loadMushafFont(script, pageNumber).catch(() => null)]);
  let verses: Array<ReadingVerse & VerseReference> = [];
  if (layout !== 'Book') {
    const chapterIds = [...new Set(page.words.map((word) => word.chapterId))];
    const references = new Set(page.words.map((word) => `${word.chapterId}:${word.verseId}`));
    const loaded = await Promise.all(chapterIds.map((id) => fetchReadingChapter(id, true)));
    verses = loaded.flatMap((chapter) => chapter.verses.filter((verse) => references.has(`${chapter.id}:${verse.id}`)).map((verse) => ({ ...verse, chapterId: chapter.id, verseId: verse.id })));
    verses = await applyTranslation(verses, translationId);
  }
  return { page, fontFamily, verses, layout, translationId };
}

function shouldCenterMushafLine(script: MushafScript, page: MushafPageData | null | undefined, pageNumber: number, lineNumber: number) {
  if (page?.centeredLines) return page.centeredLines.includes(lineNumber);
  // The tajweed font script keeps the V1 layout, so it centres the same lines.
  if (script.id !== 'qpc-v1' && script.id !== TAJWEED_FONT_SCRIPT) return false;
  return pageNumber <= 2 || centeredMushafLines[pageNumber]?.includes(lineNumber) === true;
}

function groupMushafLines(page: MushafPageData | null) {
  const lines = new Map<number, MushafWord[]>();
  for (const word of page?.words ?? []) {
    const line = lines.get(word.lineNumber) ?? [];
    line.push(word);
    lines.set(word.lineNumber, line);
  }
  return lines;
}

function useReaderDialogFocus(dialogRef: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled),input,[tabindex="0"]')).filter((element) => element.getClientRects().length > 0);
    dialog.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      if (event.key !== 'Tab') return;
      const elements = focusable();
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    dialog.addEventListener('keydown', handleKey);
    return () => { dialog.removeEventListener('keydown', handleKey); if (previous?.isConnected) previous.focus(); };
  }, [dialogRef]);
}

export function ReaderPage({ preferences, updatePreferences, onBack, onSettings, initialChapterId, initialVerseId, resumeSessionId, reviewWordKey, onSessionSaved, onReview, initialPracticeOpen = false, recitePrompt = false, isActive = true }: { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void; onBack: () => void; onSettings: () => void; initialChapterId?: number; initialVerseId?: number; resumeSessionId?: string; reviewWordKey?: string; onSessionSaved?: (id: string) => void; onReview?: () => void; isActive?: boolean; initialPracticeOpen?: boolean; recitePrompt?: boolean }) {
  const [chapterId, setChapterId] = useState(1);
  const [pageNumber, setPageNumber] = useState(1);
  const [mushafManifest, setMushafManifest] = useState<MushafManifest>(fallbackMushafManifest);
  const [mushafScript, setMushafScript] = useState<MushafScript>(() => resolveMushafScript(fallbackMushafManifest, preferences.mushafScript));
  const [mushafPage, setMushafPage] = useState<MushafPageData | null>(null);
  const [mushafFont, setMushafFont] = useState<{ pageNumber: number; family: string } | null>(null);
  const [adjacentPages, setAdjacentPages] = useState<Record<number, PreparedReaderPage>>({});
  const [view, setView] = useState<'reader' | 'search'>('reader');
  const [overlay, setOverlay] = useState<ReaderOverlay>(null);
  const [navTab, setNavTab] = useState<NavTab>('Chapters');
  const [sortOrder, setSortOrder] = useState<'Ascending' | 'Descending'>('Ascending');
  const [sortOpen, setSortOpen] = useState(false);
  const [expandedJuz, setExpandedJuz] = useState<number | null>(1);
  const hiddenLive = preferences.hiddenVerses;
  const [hintedWordKeys, setHintedWordKeys] = useState<string[]>([]);
  const [practiceOpen, setPracticeOpen] = useState(initialPracticeOpen);
  const [tajweedQuizOpen, setTajweedQuizOpen] = useState(false);
  const [tajweedDrillSeeds, setTajweedDrillSeeds] = useState<string[] | null>(null);
  const [modeChooserOpen, setModeChooserOpen] = useState(false);
  const [practiceRange, setPracticeRange] = useState<PracticeRange | null>(null);
  const [practiceComplete, setPracticeComplete] = useState(false);
  const [testMode, setTestMode] = useState(false);
  const [correctedKeys, setCorrectedKeys] = useState<string[]>([]);
  const [pausedForWord, setPausedForWord] = useState<string | null>(null);
  const referenceWindowRef = useRef<RecitationReferenceWindow | null>(null);
  const referenceTextRef = useRef<readonly string[] | null>(null);
  const startLocatorRef = useRef<{ locator: QuranRecitationLocator; text: readonly string[]; intent: number } | null>(null);
  const locatedFinalIdsRef = useRef(new Set<string>());
  const locationJumpRef = useRef<AbortController | null>(null);
  const locationPageRetryRef = useRef<{ wordKey: string; sessionId: string } | null>(null);
  const [findingStart, setFindingStart] = useState<'listening' | 'ambiguous' | 'not-found' | null>(null);
  const preserveWarningRef = useRef(false);
  const practiceRangeRef = useRef<PracticeRange | null>(null);
  const correctedTimerRef = useRef<number | null>(null);
  const carriedKeysRef = useRef<string[] | null>(null);
  const lastSnapshotRef = useRef<AlignmentSnapshot | null>(null);
  const biasOrdinalRef = useRef(-1);
  const lastIssueRef = useRef<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tafsirVerse, setTafsirVerse] = useState<VerseReference | null>(null);
  const [surahInfoChapter, setSurahInfoChapter] = useState<number | null>(null);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [translationCatalog, setTranslationCatalog] = useState<TranslationCatalog | null>(null);
  useEffect(() => {
    let active = true;
    void fetchTranslationCatalog().then((catalog) => { if (active) setTranslationCatalog(catalog); });
    return () => { active = false; };
  }, []);
  const activeTranslationName = translationLabel(translationCatalog, preferences.translationId);
  const [query, setQuery] = useState('');
  const [bookmarks, setBookmarks] = useState<Array<{ chapterId: number; verseId: number }>>([]);
  const [bookmarksReady, setBookmarksReady] = useState(false);
  const [contextVerse, setContextVerse] = useState<(VerseReference & { position?: number }) | null>(null);
  // A tapped verse shows a small card first; its full sheet opens on this tab.
  const [verseTab, setVerseTab] = useState<VerseTab | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const closeVerse = useCallback(() => { setVerseTab(null); setContextVerse(null); }, []);
  const [wordGlossPage, setWordGlossPage] = useState<{ id: string; chapters: Record<number, WordTranslationChapter | null> } | null>(null);
  const [tajweedWords, setTajweedWords] = useState<Record<string, string> | null>(null);
  const [listeningVerseStartKey, setListeningVerseStartKey] = useState<string | null>(null);
  const [listeningWordKey, setListeningWordKey] = useState<string | null>(null);
  const [listeningRevealedKeys, setListeningRevealedKeys] = useState<Set<string>>(() => new Set());
  const wordPlaybackRef = useRef(0);
  const audioResumeForRef = useRef<{ request: number; intent: number } | null>(null);
  const wordAudio = useWordAudio(preferences.reciter);
  // Word-by-word translations: one fetch per chapter on the current page
  // (Translation / Transliteration view).
  const wordGlossChapterIds = useMemo(() => {
    if (!preferences.wordTranslationId || preferences.readingLayout !== 'Translation / Transliteration' || !mushafPage) return [] as number[];
    return [...new Set(mushafPage.words.map((word) => word.chapterId))];
  }, [preferences.wordTranslationId, preferences.readingLayout, mushafPage]);
  useEffect(() => {
    const id = preferences.wordTranslationId;
    if (!id || !wordGlossChapterIds.length) return;
    let active = true;
    void Promise.all(wordGlossChapterIds.map((chapter) => fetchWordTranslationChapter(`${id}::${chapter}`).then((data) => [chapter, data] as const)))
      .then((entries) => { if (active) setWordGlossPage({ id, chapters: Object.fromEntries(entries) }); })
      .catch(() => {});
    return () => { active = false; };
  }, [preferences.wordTranslationId, wordGlossChapterIds]);
  const [audioResumeAt, setAudioResumeAt] = useState(0);
  const [voicePackOpen, setVoicePackOpen] = useState(false);
  const [alignment, setAlignment] = useState<AlignmentSnapshot | null>(null);
  const [cursorOrdinal, setCursorOrdinal] = useState<number | null>(null);
  const [carried, setCarried] = useState<{ tentative: string[]; active: string | null } | null>(null);
  // Display history only: revising a transcript must not hide words the reader
  // has already seen. These keys never enter the journal's confirmed progress.
  const [recitationPreviewKeys, setRecitationPreviewKeys] = useState<Set<string>>(() => new Set());
  const [confirmedReviewKeys, setConfirmedReviewKeys] = useState<string[]>([]);
  const [confirmedPage, setConfirmedPage] = useState<number | null>(null);
  const [recentReads, setRecentReads] = useState<VerseReference[]>(initialRecentReads);
  const [selectedReference, setSelectedReference] = useState<VerseReference | null>(null);
  const [selectedWordKey, setSelectedWordKey] = useState<string | null>(null);
  const [currentSession, setCurrentSession] = useState<RecitationSession | null>(null);
  const [sessionSaved, setSessionSaved] = useState(true);
  const [sessionActionsOpen, setSessionActionsOpen] = useState(false);
  const { sessions, ready: sessionsReady, storageError, saveSession, removeSession, getSession } = useRecitationSessions();
  const [readingVerses, setReadingVerses] = useState<Array<ReadingVerse & VerseReference>>([]);
  const [textSize, setTextSize] = useState(30);
  const [pageLoading, setPageLoading] = useState(false);
  const [referenceLoading, setReferenceLoading] = useState(false);
  const [pageError, setPageError] = useState<number | null>(null);
  const [voiceSearch, setVoiceSearch] = useState(false);
  const voiceSearchRef = useRef(false);
  const voiceSearchAcceptResultsRef = useRef(false);
  const voiceSearchGenerationRef = useRef(0);
  const readerRef = useRef<HTMLElement | null>(null);
  // The control deck floats over the page; keep the last line scrollable above it at any deck height.
  // A prompt card or the practice strip above the deck needs clearance too. The browser reports each
  // size when it changes: asking after every render made it lay the page out again on every word.
  const clearanceRef = useRef<{ observer: ResizeObserver; watched: Set<Element> } | null>(null);
  useEffect(() => {
    const root = readerRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const find = (selector: string) => root.querySelector<HTMLElement>(selector);
    clearanceRef.current ??= { watched: new Set(), observer: new ResizeObserver(() => {
      const deck = find('.reader-deck')?.offsetHeight ?? 0;
      const card = find('.reader-word-hold, .reader-hold-bar')?.offsetHeight ?? 0;
      const strip = find('.reader-practice-strip')?.offsetHeight ?? 0;
      const set = (name: string, value: number) => { const next = `${Math.ceil(value)}px`; if (root.style.getPropertyValue(name) !== next) root.style.setProperty(name, next); };
      if (deck) { set('--reader-deck-clearance', deck + 32); set('--reader-page-clearance', deck + 32 + (card ? card + 16 : 0)); }
      set('--reader-strip-clearance', strip ? strip + 16 : 0);
    }) };
    const { observer, watched } = clearanceRef.current;
    const present = new Set<Element>(root.querySelectorAll('.reader-deck, .reader-word-hold, .reader-hold-bar, .reader-practice-strip'));
    for (const element of watched) if (!present.has(element)) { observer.unobserve(element); watched.delete(element); for (const other of present) { observer.unobserve(other); observer.observe(other); } }
    for (const element of present) if (!watched.has(element)) { observer.observe(element); watched.add(element); }
  });
  useEffect(() => () => { clearanceRef.current?.observer.disconnect(); clearanceRef.current = null; }, []);
  const [drawerOffset, setDrawerOffset] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const drawerStartY = useRef<number | null>(null);
  const longPressTimer = useRef<number | null>(null);
  const alignerRef = useRef<QuranTranscriptAligner | null>(null);
  const trackingGenerationRef = useRef(0);
  const wordPagesRef = useRef(new Map<string, number>());
  const wordTextRef = useRef(new Map<string, string>());
  const autoTurnRef = useRef<number | null>(null);
  const manualNavigationRef = useRef<number | null>(null);
  const journalRef = useRef(new ReaderSessionJournal());
  const sessionAttachedRef = useRef(false);
  const explicitResumeRef = useRef(false);
  const recordingIntentRef = useRef(0);
  const startAttemptRef = useRef<object | null>(null);
  const pendingDraftRef = useRef<{ id: string; previous: RecitationSession | null } | null>(null);
  const readerMountedRef = useRef(true);
  const vowelAudioRef = useRef<((samples: Float32Array, sessionId: string) => void) | null>(null);
  const voice = useOfflineRecitation(receiveTranscript, isActive, { onAudio: (samples, sessionId) => vowelAudioRef.current?.(samples, sessionId), diagnostics: preferences.voiceDiagnostics, rawMicrophone: preferences.rawMicrophone, saveAudio: preferences.saveAudio, followEngine: preferences.followEngine, developerMode: preferences.developerMode, onLetters: receiveLetters, onCursor: receiveCursor, onJump: receiveJump });
  // Loaded after the voice engine, not beside it: phones have little memory to spare.
  const vowels = useVowelCheck(preferences.detectTashkeel && preferences.vowelCheck && isActive && ['ready', 'starting', 'listening', 'stopping'].includes(voice.status), receiveVowelReports,
    () => flash('Closer vowel check is ready.'), () => flash('The closer vowel check could not start. The standard check is used instead.'));
  useEffect(() => { vowelAudioRef.current = vowels.accept; }, [vowels.accept]);
  // Prepare the voice engine as soon as the reader opens, once per visit: a saved pack loads from this
  // device and a missing one downloads. A data-saver or cellular connection keeps the explicit prompt.
  const voiceAutoLoadRef = useRef(false);
  const { status: voiceStatus, error: voiceError, savedPack: voiceSavedPack, load: loadVoice, desktopMode: voiceDesktopMode } = voice;
  useEffect(() => {
    if (voiceAutoLoadRef.current || !isActive || voiceDesktopMode || voiceStatus !== 'unloaded' || voiceError) return;
    const connection = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
    if (!voiceSavedPack && (connection?.saveData || connection?.type === 'cellular')) return;
    voiceAutoLoadRef.current = true;
    loadVoice();
  }, [isActive, voiceDesktopMode, voiceStatus, voiceError, voiceSavedPack, loadVoice]);
  const warning = useRecitationWarning(preferences.detectMistakes && preferences.mistakeSound, isActive);
  const { elapsed, micButtonRef } = voice;
  const recitation = voice.status === 'listening' ? 'live' : voice.status === 'starting' || voice.status === 'stopping' || referenceLoading ? 'connecting' : 'idle';
  // eslint-disable-next-line -- clearCarriedAlignment is a hoisted function declared below
  useEffect(() => { if (recitation === 'idle') clearCarriedAlignment(false); }, [recitation]);
  const chapterRequestRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  useEffect(() => {
    let active = true;
    void fetchMushafManifest().then((manifest) => { if (active) { setMushafManifest(manifest); setMushafScript((current) => current.id === resolveMushafScript(manifest, preferences.mushafScript).id ? current : resolveMushafScript(manifest, preferences.mushafScript)); } });
    return () => { active = false; };
  }, [preferences.mushafScript]);
  const previousScriptRef = useRef(mushafScript.id);
  const loadedScriptRef = useRef<string | null>(null);
  const { viewportRef: mushafViewportRef, surfaceRef: pageSurfaceRef, previousRef: previousPageRef, nextRef: nextPageRef, turnPage, cancel: cancelPageSwipe, handlers: pageSwipeHandlers } = useReaderPageSwipe({
    pageNumber,
    ready: !!mushafPage && !pageLoading,
    disabled: view !== 'reader' || !!overlay || !!contextVerse || voicePackOpen || practiceOpen,
    layout: preferences.readingLayout,
    onGestureMove: cancelLongPress,
    onPageChange: (next, beforeDisplay) => loadPage(next, undefined, beforeDisplay, autoTurnRef.current === next),
  });


  const pageMeta = useMemo(() => getPageMeta(quranPage(pageNumber)), [pageNumber]);
  const mushafFontFamily = mushafFont?.pageNumber === pageNumber ? mushafFont.family : null;
  useMushafLineFit(pageSurfaceRef, [pageNumber, mushafFontFamily, hiddenLive, preferences.readingLayout]);
  useMushafLineFit(previousPageRef, [pageNumber - 1, adjacentPages[pageNumber - 1]?.fontFamily, hiddenLive, preferences.readingLayout]);
  useMushafLineFit(nextPageRef, [pageNumber + 1, adjacentPages[pageNumber + 1]?.fontFamily, hiddenLive, preferences.readingLayout]);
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
  // Reciting somewhere new is only noticed a few words in. Those words were
  // said, so they stay revealed in the session that starts after them.
  const [heardAtMove, setHeardAtMove] = useState<{ sessionId: string; keys: string[] } | null>(null);
  // Words that stayed matched through several partials count as followed at once. Saved credit still waits for the final transcript.
  const followedKeys = useMemo(() => new Set([...(currentSession?.confirmedWordKeys ?? []), ...(alignment?.confirmedWordKeys ?? []), ...(alignment?.stableWordKeys ?? []), ...(heardAtMove && heardAtMove.sessionId === currentSession?.id ? heardAtMove.keys : [])]), [alignment, currentSession, heardAtMove]);
  // Live hypotheses may reveal words immediately, but never enter the saved
  // count. Replace the entire tentative set on each ASR revision or stop.
  const tentativeKeys = useMemo(() => new Set(recitation === 'idle' ? [] : [...(alignment?.tentativeWordKeys ?? []), ...(carried?.tentative ?? [])].filter((key) => !followedKeys.has(key))), [alignment, carried, followedKeys, recitation]);
  const reviewKeys = useMemo(() => new Set([...(currentSession?.reviewWords.filter((word) => !word.resolvedAt && !word.dismissedAt).map((word) => word.key) ?? []), ...confirmedReviewKeys]), [confirmedReviewKeys, currentSession]);
  const tashkeelKeys = useMemo(() => new Set(preferences.detectTashkeel ? (currentSession?.reviewWords.filter((word) => word.reason === 'tashkeel' && !word.resolvedAt && !word.dismissedAt).map((word) => word.key) ?? []) : []), [currentSession, preferences.detectTashkeel]);
  // Past sessions' mistakes are a reading aid. While reciting, only this
  // session's mistakes are marked, so an old flag never looks like a new one.
  const historyHeat = useMemo(() => (preferences.mistakeHistory && recitation === 'idle' ? mistakeHeat(sessions) : new Map<string, 1 | 2 | 3>()), [preferences.mistakeHistory, recitation, sessions]);
  const hintedKeys = useMemo(() => new Set(hintedWordKeys), [hintedWordKeys]);
  const blockedWordKey = alignment?.blockedWordKey ?? null;
  // In continue mode an issue is review evidence, not a hold: only a real
  // blocked position or a prompt pause shows the waiting banner.
  const waitingWordKey = (recitation !== 'idle' ? (alignment?.continuesPastIssues ? undefined : alignment?.issue?.wordKey) ?? blockedWordKey : pausedForWord);
  useEffect(() => {
    if (!preferences.tajweedColors && !waitingWordKey) return;
    let active = true;
    void loadTajweedWords().then((words) => { if (active) setTajweedWords(words); });
    return () => { active = false; };
  }, [preferences.tajweedColors, waitingWordKey]);
  function showListeningWord(key: string | null) {
    if (!readerMountedRef.current) return;
    setListeningWordKey(key); setListeningVerseStartKey(null);
    if (key) setListeningRevealedKeys(current => current.has(key) ? current : new Set([...current, key]));
  }
  function showListeningVerse(key: string) {
    if (!readerMountedRef.current) return;
    const keys = getVerseWordKeys(key);
    setListeningVerseStartKey(keys[0] ?? null);
    setListeningRevealedKeys(current => new Set([...current, ...keys]));
  }
  function cancelWordPlayback() {
    wordPlaybackRef.current++; audioResumeForRef.current = null; wordAudio.stop();
  }
  function playWordAudio(key: string, fromWord = false) {
    const [chapterId, verseId, position] = key.split(':').map(Number);
    if (!chapterId || !verseId) return;
    const wasLive = recitation === 'live';
    const resumeAfter = wasLive || audioResumeForRef.current?.request === wordPlaybackRef.current;
    const stopped = wasLive ? stopRecitation() : Promise.resolve();
    const request = ++wordPlaybackRef.current;
    const intent = recordingIntentRef.current;
    audioResumeForRef.current = resumeAfter ? { request, intent } : null;
    const current = () => request === wordPlaybackRef.current && intent === recordingIntentRef.current && readerMountedRef.current && isActive && !document.hidden;
    void stopped.then(async () => {
      if (!current()) return false;
      return wordAudio.play({ chapterId, verseId, ...(position ? { position, from: fromWord } : {}) });
    }).then(completed => {
      if (completed && resumeAfter && current()) { audioResumeForRef.current = { request, intent }; setAudioResumeAt(count => count + 1); }
    }).catch(() => { if (current()) flash('The recording could not play. Please try again.'); });
  }
  const liveActiveWordKey = alignment?.tentativeWordKeys.length || alignment?.issue || alignment?.blockedWordKey
    ? alignment?.activeWordKey : carried?.active ?? alignment?.activeWordKey;
  const activeWordKey = listeningWordKey ?? listeningVerseStartKey ?? liveActiveWordKey ?? selectedWordKey;
  const activeGlobalWord = activeWordKey ? allWords.findIndex((word) => referenceWordKey(word) === activeWordKey) : -1;
  // The highlight alone follows the live cursor, and only while it stays within
  // two words of the confirmed place and nothing is being held for a mistake.
  let highlightWordKey = activeWordKey;
  if (cursorOrdinal !== null && voice.status === 'listening' && !listeningWordKey && !alignment?.issue && !alignment?.blockedWordKey && alignment?.activeWordKey) {
    const ahead = cursorOrdinal - referenceOrdinal(alignment.activeWordKey);
    const word = ahead > 0 && ahead <= 6 ? mushafPage?.words.find((item) => item.charType === 'word' && referenceOrdinal(referenceWordKey(item)) === cursorOrdinal) : undefined;
    if (word) highlightWordKey = referenceWordKey(word);
  }
  const highlightGlobalWord = highlightWordKey === activeWordKey ? activeGlobalWord : allWords.findIndex((word) => referenceWordKey(word) === highlightWordKey);
  const activeReference = activeGlobalWord >= 0 ? allWords[activeGlobalWord] ?? null : null;
  const displayReference = activeReference ?? selectedReference ?? { chapterId: pageMeta.first[0], verseId: pageMeta.first[1] };
  // A page that scrolls (landscape, or the text layouts): keep the active word in view.
  // When the frame fits (portrait fit-to-height) nothing scrolls, so this is
  // a no-op and never produces jank.
  useEffect(() => {
    if (!activeWordKey) return;
    const frame = pageSurfaceRef.current;
    if (!frame || frame.scrollHeight <= frame.clientHeight + 1) return;
    const token = frame.querySelector<HTMLElement>(`[data-word-key="${activeWordKey}"]`);
    token?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [activeWordKey, preferences.readingLayout, pageSurfaceRef]);
  // The verse in hand as a wave in the mic bar. It says nothing about the words
  // themselves, so it stays up while the page is hidden.
  const verseWaveWords: WaveWord[] = recitation === 'idle' ? [] : allWords
    .filter((word) => word.chapterId === displayReference.chapterId && word.verseId === displayReference.verseId)
    .map((word) => { const key = referenceWordKey(word); return { text: word.text, state: reviewKeys.has(key) ? 'review' : followedKeys.has(key) ? 'said' : key === activeWordKey ? 'now' : 'ahead' }; });
  const chapterMeta = chapters[displayReference.chapterId - 1] ?? chapters[0];
  const ayahMeta = getAyahMeta(findAyahIdBySurah(surah(displayReference.chapterId), ayah(displayReference.verseId)));
  const hintStartKey = selectedWordKey ?? (selectedReference ? `${selectedReference.chapterId}:${selectedReference.verseId}:1` : null);
  const availableHintKeys = allWords.filter((word) => !practiceRange || wordInPracticeRange(word, practiceRange)).map(referenceWordKey);
  const visibleHintKeys = new Set([...followedKeys, ...tentativeKeys, ...recitationPreviewKeys, ...hintedKeys, ...(waitingWordKey ? [waitingWordKey] : [])]);
  const nextHint = nextHintWordKeys(availableHintKeys, visibleHintKeys, hintStartKey, false);

  function flash(message: string) { if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current); setToast(message); toastTimerRef.current = window.setTimeout(() => setToast(null), 1700); }
  function rememberReference(reference: VerseReference) {
    setRecentReads((current) => [reference, ...current.filter((item) => item.chapterId !== reference.chapterId)].slice(0, 8));
    try { window.localStorage.setItem('hifz-reader-location-v1', JSON.stringify(reference)); } catch { /* Reading remains available without storage. */ }
  }
  function persistSession(session: RecitationSession | null) {
    if (!session) return false;
    const saved = saveSession(session);
    if (!saved && journalRef.current.isListening) {
      // Keep the unsaved evidence in memory, but stop capture immediately if
      // another tab claimed the session or durable storage became unavailable.
      session = journalRef.current.checkpoint('interrupted', sessionClock()) ?? session;
      recordingIntentRef.current++; startAttemptRef.current = null;
      warning.stop();
      void voice.stop(true);
    }
    if (readerMountedRef.current) { setCurrentSession(session); setSessionSaved(saved); }
    return saved;
  }
  function checkpointSession(status: RecitationSession['status']) {
    const next = journalRef.current.checkpoint(status, sessionClock());
    if (next) persistSession(next);
    return next;
  }
  function retrySessionSave() {
    const saved = persistSession(journalRef.current.getSnapshot());
    if (saved) {
      const accepted = currentSession ? getSession(currentSession.id) : null;
      if (accepted) {
        journalRef.current.restore(accepted); setCurrentSession(accepted);
        setHintedWordKeys((current) => [...new Set([...current, ...accepted.segments.flatMap((segment) => segment.hintedWordKeys ?? [])])]);
      }
      setSessionActionsOpen(false);
    }
    flash(saved ? 'Session saved on this device.' : 'The session still could not be saved. Your progress remains here.');
  }
  function refreshAttachedSession() {
    if (!sessionAttachedRef.current || !sessionSaved || journalRef.current.isListening || startAttemptRef.current) return;
    const current = journalRef.current.getSnapshot();
    const latest = current ? sessions.find((session) => session.id === current.id) : null;
    if (!current || !latest || Date.parse(latest.updatedAt) < Date.parse(current.updatedAt)) return;
    if (latest.updatedAt === current.updatedAt && latest.status === current.status) return;
    journalRef.current.restore(latest);
    setCurrentSession(journalRef.current.getSnapshot()); setSessionSaved(true);
    setHintedWordKeys((current) => [...new Set([...current, ...latest.segments.flatMap((segment) => segment.hintedWordKeys ?? [])])]);
    // An older reader can sit behind the session detail while a second reader
    // continues it. Reuse its latest checkpoint when returning to that reader.
    const resumeKey = getRecitationResumeWordKey(latest);
    if (resumeKey) {
      setSelectedWordKey(resumeKey);
      const reference = parseWordKey(resumeKey);
      if (reference && getWordPage(resumeKey) === pageNumber) setSelectedReference(reference);
    }
    alignerRef.current = null; trackingGenerationRef.current++;
    lastSnapshotRef.current = null; clearCarriedAlignment();
    setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null);
  }
  function discardPendingDraft() {
    const pending = pendingDraftRef.current;
    if (!pending) return;
    pendingDraftRef.current = null;
    removeSession(pending.id);
    void deleteSessionRecordings(pending.id);
    if (journalRef.current.getSnapshot()?.id === pending.id) {
      journalRef.current.restore(pending.previous);
      if (readerMountedRef.current) setCurrentSession(pending.previous);
      sessionAttachedRef.current = false;
    }
  }
  async function loadPage(next: number, reference?: VerseReference, beforeDisplay?: () => Promise<boolean>, preserveRecitation = false, signal?: AbortSignal) {
    if (signal?.aborted || !readerMountedRef.current) return false;
    const requestId = ++chapterRequestRef.current;
    if (!beforeDisplay) cancelPageSwipe();
    if (!preserveRecitation) {
      setListeningRevealedKeys(new Set()); setListeningWordKey(null); setListeningVerseStartKey(null);
      locationPageRetryRef.current = null;
      manualNavigationRef.current = requestId;
      try {
        await stopRecitation();
        if (requestId !== chapterRequestRef.current || signal?.aborted) return false;
        alignerRef.current = null; trackingGenerationRef.current++;
        lastSnapshotRef.current = null; clearCarriedAlignment();
        practiceRangeRef.current = null; setPracticeRange(null); setPracticeComplete(false); setTestMode(false); setPausedForWord(null);
        sessionAttachedRef.current = false; explicitResumeRef.current = false;
        setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null);
        setSelectedWordKey(null);
      } finally {
        if (manualNavigationRef.current === requestId) manualNavigationRef.current = null;
      }
    }
    const requestedPage = Math.min(mushafScript.pages, Math.max(1, next));
    if (requestedPage === pageNumber && loadedScriptRef.current === mushafScript.id && mushafPage?.pageNumber === requestedPage) { setSelectedReference(reference ?? null); if (reference) rememberReference(reference); return true; }
    const requestedMeta = getPageMeta(quranPage(requestedPage));
    setPageLoading(true); setPageError(null);
    try {
      const prepared = await prepareReaderPage(mushafScript, requestedPage, preferences.readingLayout, preferences.translationId);
      const { page: loadedPage, fontFamily: family, verses: loadedVerses } = prepared;
      if (requestId !== chapterRequestRef.current || signal?.aborted) return false;
      if (beforeDisplay) {
        // Commit the prepared neighbor before its animation starts, including
        // when a fast swipe outruns the background prefetch.
        flushSync(() => setAdjacentPages((current) => ({ ...current, [requestedPage]: prepared })));
        if (!await beforeDisplay()) return false;
      }
      if (requestId !== chapterRequestRef.current || signal?.aborted) return false;
      setMushafPage(loadedPage);
      loadedScriptRef.current = mushafScript.id;
      setMushafFont(family ? { pageNumber: requestedPage, family } : null);
      setReadingVerses(loadedVerses);
      setChapterId(requestedMeta.first[0]);
      setPageNumber(requestedPage);
      if (!preserveRecitation) setHintedWordKeys([]);
      closeVerse();
      const nextReference = reference ?? { chapterId: requestedMeta.first[0], verseId: requestedMeta.first[1] };
      setSelectedReference(reference ?? null);
      rememberReference(nextReference);
      return true;
    } catch { if (requestId === chapterRequestRef.current && !signal?.aborted && readerMountedRef.current) { setPageError(requestedPage); flash('This Quran page could not be loaded. Please try again.'); } }
    finally { if (requestId === chapterRequestRef.current) setPageLoading(false); }
    return false;
  }
  function changeReference(nextChapter: number, nextVerse = 1) { setDrawerOffset(0); setSortOpen(false); setOverlay(null); setView('reader'); void loadPage(findPage(surah(nextChapter), ayah(nextVerse)), { chapterId: nextChapter, verseId: nextVerse }); }
  useEffect(() => {
    if (previousScriptRef.current === mushafScript.id) return;
    previousScriptRef.current = mushafScript.id;
    setAdjacentPages({});
    void loadPage(Math.min(pageNumber, mushafScript.pages));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run only when the script id changes; loadPage/pageNumber are read for the reload.
  }, [mushafScript]);
  // Word-highlighted listening: follow the spoken word across page turns.
  useEffect(() => {
    const listeningKey = listeningWordKey ?? listeningVerseStartKey;
    if (!listeningKey) return;
    const page = getWordPage(listeningKey);
    const reference = parseWordKey(listeningKey);
    if (page && reference && page !== pageNumber && !pageLoading && pageError !== page && view === 'reader') void loadPage(page, reference, undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the highlighted word only; loadPage/pageNumber are read at fire time.
  }, [listeningWordKey, listeningVerseStartKey, pageNumber, pageLoading, pageError, view]);

  function extendTrackingReference() {
    const aligner = alignerRef.current;
    if (!aligner || !referenceWindowRef.current) return;
    const words = referenceWindowRef.current.take(aligner.getSnapshot().nextWordKey);
    if (!words.length) return;
    for (const word of words) {
      const key = referenceWordKey(word);
      wordPagesRef.current.set(key, getWordPage(key)!);
      wordTextRef.current.set(key, word.text);
    }
    aligner.addReferenceWords(words);
  }
  function cancelLocationJump() {
    if (!locationJumpRef.current) return;
    locationJumpRef.current.abort(); locationJumpRef.current = null;
    locationPageRetryRef.current = null;
    // A cancelled distant jump must not become ordinary one-page auto-turns.
    if (readerMountedRef.current) { setPageLoading(false); setConfirmedPage(null); }
  }
  function showStartingPage(wordKey: string) {
    const reference = parseWordKey(wordKey);
    const page = getWordPage(wordKey);
    const session = journalRef.current.getSnapshot();
    if (!reference || !page || !session || !readerMountedRef.current || !isActive) return;
    cancelLocationJump();
    voice.diagnostics.note('page', { page, reason: 'locate' });
    const request = new AbortController(); locationJumpRef.current = request;
    locationPageRetryRef.current = { wordKey, sessionId: session.id };
    void loadPage(page, reference, undefined, true, request.signal).then((loaded) => {
      if (loaded && locationJumpRef.current === request) locationPageRetryRef.current = null;
    }).finally(() => { if (locationJumpRef.current === request) locationJumpRef.current = null; });
  }
  function receiveTranscript(result: VoiceResult) {
    if (voiceSearchRef.current) {
      // Keep classifying drained packets as search, but never let them replace
      // typed/cleared text after the user has stopped or left voice search.
      if (!voiceSearchAcceptResultsRef.current) return;
      setQuery(result.text.trim());
      if (result.isFinal) { if (!result.text.trim()) flash('I could not hear Quran words clearly. Try again.'); void stopVoiceSearch(); }
      return;
    }
    const searching = startLocatorRef.current;
    if (searching) {
      const found = searching.locator.accept(result);
      voice.diagnostics.note('locator', { status: found.status, located: found.status === 'located', wordKey: found.match?.wordKey ?? null, utteranceId: result.utteranceId });
      if (found.status !== 'located' || !found.match) {
        if (journalRef.current.isListening && readerMountedRef.current && isActive) setFindingStart(found.status === 'located' ? 'listening' : found.status);
        return;
      }
      const { wordKey, replay, consumedUtteranceIds } = found.match;
      if (!journalRef.current.locateStart(wordKey, sessionClock())) return;
      // Lock before replay or page loading: no later phrase may re-run discovery.
      startLocatorRef.current = null;
      explicitResumeRef.current = true;
      locatedFinalIdsRef.current = new Set(consumedUtteranceIds);
      if (readerMountedRef.current) setFindingStart(null);
      referenceWindowRef.current = new RecitationReferenceWindow(searching.text, wordKey);
      alignerRef.current = new QuranTranscriptAligner([], { continuePastIssues: preferences.followPastMistakes, knownWords: knownQuranWords(searching.text) });
      lastSnapshotRef.current = null; clearCarriedAlignment();
      wordPagesRef.current.clear(); wordTextRef.current.clear(); extendTrackingReference();
      setSelectedWordKey(wordKey);
      // Only recognized final text is replayed. No skipped words are invented.
      for (const final of replay) applyTranscript(final, false);
      if (searching.intent === recordingIntentRef.current && journalRef.current.isListening && readerMountedRef.current && isActive) {
        const latest = alignerRef.current.getSnapshot();
        const visibleKey = latest.confirmedWordKeys.at(-1) ?? wordKey;
        showStartingPage(visibleKey);
        setConfirmedPage(getWordPage(visibleKey));
        const reference = parseWordKey(wordKey)!;
        flash(`Found ${chapters[reference.chapterId - 1].transliteration} ${reference.chapterId}:${reference.verseId}. Following your recitation.`);
      }
      return;
    }
    if (locatedFinalIdsRef.current.has(result.utteranceId)) return;
    applyTranscript(result);
  }
  function clearCarriedAlignment(resetPreview = true) {
    carriedKeysRef.current = null;
    setCarried(null);
    if (resetPreview) setRecitationPreviewKeys(new Set());
  }
  // Letter by letter: with hidden words and the follow engine, a word that has
  // been recited is shown a few letters at a time, at the reciter's pace,
  // instead of all at once. The scheduler is pure logic (letter-reveal.ts); the
  // per-frame width is written straight to the word's element so a sweep does
  // not re-render the page. React only learns which words are still playing.
  const letterRevealRef = useRef(new LetterReveal());
  const letterWordsRef = useRef(new Map<number, { key: string; text: string }>());
  const letterLoopRef = useRef<{ frame: number } | null>(null);
  // What is on screen for each word, gliding toward what the scheduler asks for.
  const wordGlideRef = useRef(new WordGlide());
  const [letterHold, setLetterHold] = useState<Set<string>>(() => new Set());
  function letterWordFor(ordinal: number) {
    const cached = letterWordsRef.current.get(ordinal);
    if (cached) return cached;
    for (const word of mushafPage?.words ?? []) {
      if (word.charType !== 'word') continue;
      const key = referenceWordKey(word);
      try {
        if (referenceOrdinal(key) === ordinal) { const found = { key, text: word.text }; letterWordsRef.current.set(ordinal, found); return found; }
      } catch { /* not a Quran word */ }
    }
    return null;
  }
  // The follow engine's live guess at the word being said, which moves ahead
  // of the confirmed words. It only moves the highlight.
  const cursorTimerRef = useRef<number | null>(null);
  function clearCursorTimer() { if (cursorTimerRef.current !== null) window.clearTimeout(cursorTimerRef.current); cursorTimerRef.current = null; }
  function resetCursor() { clearCursorTimer(); setCursorOrdinal(null); }
  function receiveCursor({ ordinal, dueIn, hold }: { ordinal: number; dueIn: number | null; hold: boolean }) {
    clearCursorTimer();
    if (hold) { setCursorOrdinal(null); return; }
    // Forward only, unless the reciter has clearly gone back.
    const show = (next: number) => setCursorOrdinal((current) => (current !== null && next === current - 1 ? current : next));
    show(ordinal);
    if (dueIn !== null) cursorTimerRef.current = window.setTimeout(() => show(ordinal + 1), dueIn * 1000);
  }
  function syncLetterHold() {
    const held = new Set<string>();
    for (const [ordinal, word] of letterWordsRef.current) if (letterRevealRef.current.holds(ordinal)) held.add(word.key);
    setLetterHold((current) => (current.size === held.size && [...held].every((key) => current.has(key)) ? current : held));
  }
  function drawWord(key: string, shown: number) {
    readerRef.current?.querySelectorAll<HTMLElement>(`[data-word-key="${key}"]`).forEach((element) => {
      // All there, and no longer hidden: an ordinary word again.
      if (shown >= 1 && !element.matches('.hidden-word, .hidden-flow-word')) { delete element.dataset.letters; element.style.removeProperty('--letters'); return; }
      element.dataset.letters = '1'; element.style.setProperty('--letters', shown.toFixed(3));
    });
  }
  function startLetterLoop() {
    if (letterLoopRef.current) return;
    const state = { frame: 0 };
    letterLoopRef.current = state;
    let last = -1;
    const tick = (time: number) => {
      if (last < 0) last = time;
      const seconds = Math.min(0.5, Math.max(0, (time - last) / 1000)); last = time;
      const frame = letterRevealRef.current.advance(seconds);
      const root = readerRef.current;
      if (root) {
        for (const { ordinal, fraction } of frame.changes) {
          const word = letterWordsRef.current.get(ordinal);
          if (word) wordGlideRef.current.aim(word.key, ordinal, letterEdge(word.text, fraction));
        }
      }
      // Glide toward the target, so a burst from the engine sweeps in instead of jumping.
      const glide = wordGlideRef.current.step(seconds);
      for (const { key, shown } of glide.changes) drawWord(key, shown);
      if (frame.released.length) syncLetterHold();
      if (frame.active || glide.moving) state.frame = requestAnimationFrame(tick); else letterLoopRef.current = null;
    };
    state.frame = requestAnimationFrame(tick);
  }
  function resetLetters() {
    resetCursor();
    if (letterLoopRef.current) cancelAnimationFrame(letterLoopRef.current.frame);
    letterLoopRef.current = null; letterRevealRef.current.reset(); letterWordsRef.current.clear(); wordGlideRef.current.reset();
    readerRef.current?.querySelectorAll<HTMLElement>('[data-letters]').forEach((element) => { delete element.dataset.letters; element.style.removeProperty('--letters'); });
    setLetterHold((current) => (current.size ? new Set() : current));
  }
  // Every hidden word that becomes visible sweeps in, whether or not its
  // letters were timed: one that was partly shown carries on from there. Runs
  // before the browser paints, so a word is never seen whole first.
  const visibleWordsRef = useRef<{ hidden: boolean; keys: Set<string> }>({ hidden: false, keys: new Set() });
  useLayoutEffect(() => {
    const keys = new Set([...followedKeys, ...tentativeKeys, ...recitationPreviewKeys].filter((key) => !letterHold.has(key)));
    if (waitingWordKey) keys.add(waitingWordKey);
    for (const key of hintedKeys) keys.add(key);
    const before = visibleWordsRef.current;
    visibleWordsRef.current = { hidden: hiddenLive, keys };
    if (!hiddenLive) { if (before.hidden) resetLetters(); return; }
    const added = [...keys].filter((key) => !before.keys.has(key));
    // A whole saved session coming back is not something being recited.
    if (!before.hidden || recitation === 'idle' || added.length > 12 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      for (const key of added) if (wordGlideRef.current.shown(key) !== null) { wordGlideRef.current.forget(key); drawWord(key, 1); }
      return;
    }
    for (const key of added) {
      try { wordGlideRef.current.aim(key, referenceOrdinal(key), 1); } catch { continue; }
      drawWord(key, wordGlideRef.current.shown(key) ?? 0);
    }
    if (added.length) startLetterLoop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the helpers only touch refs
  }, [followedKeys, tentativeKeys, recitationPreviewKeys, letterHold, waitingWordKey, hintedKeys, hiddenLive, recitation]);
  // The reciter started reciting somewhere else, outside what the engine can
  // follow from their place. Beginning another surah moves there, with a way back
  // (jump-rule.ts); anything else asks first, and reciting on from the old place
  // is the answer "Stay".
  const [jumpPrompt, setJumpPrompt] = useState<{ here: number; start: number; completed: number; heardKey: string; resumeKey: string } | null>(null);
  const jumpTimerRef = useRef<number | null>(null);
  const [movedNotice, setMovedNotice] = useState<{ heardKey: string; start: number; backKey: string } | null>(null);
  const movingRef = useRef(false);
  const forcePlaceRef = useRef(false);
  const jumpDeclinedRef = useRef<number | null>(null);
  function dismissJump() {
    if (jumpTimerRef.current !== null) { window.clearTimeout(jumpTimerRef.current); jumpTimerRef.current = null; }
    setJumpPrompt((current) => (current === null ? current : null));
    setMovedNotice((current) => (current === null ? current : null));
  }
  function stayHere() {
    // Remember the answer: the same place is not offered again this session.
    if (jumpPrompt) jumpDeclinedRef.current = jumpPrompt.start;
    dismissJump();
  }
  function receiveJump({ here, start, completed }: { here: number; start: number; completed: number }) {
    voice.diagnostics.note('jump', { here, start, completed });
    if (movingRef.current) return;
    if (jumpDeclinedRef.current !== null && Math.abs(start - jumpDeclinedRef.current) <= 40) return;
    // Resume after the last word heard there: the reciter carries on from it.
    const resumeKey = wordKeyAt(completed + 1) ?? wordKeyAt(start);
    const heardKey = wordKeyAt(start);
    if (!resumeKey || !heardKey) return;
    const backKey = wordKeyAt(here);
    if (journalRef.current.isListening && voice.status === 'listening' && backKey
      && movesByItself({ hereKey: backKey, heardKey, words: completed - start + 1, practicing: !!practiceRangeRef.current })) {
      void moveTo(resumeKey, backKey, { start, completed }).then((moved) => {
        if (!moved) return;
        setMovedNotice({ heardKey, start, backKey });
        jumpTimerRef.current = window.setTimeout(dismissJump, 12000);
      });
      return;
    }
    dismissJump();
    jumpTimerRef.current = window.setTimeout(dismissJump, 20000);
    setJumpPrompt({ here, start, completed, heardKey, resumeKey });
  }
  async function moveBack() {
    const moved = movedNotice;
    if (!moved) return;
    // Starting again forgets earlier answers, so remember this one afterwards.
    if (await moveTo(moved.backKey)) jumpDeclinedRef.current = moved.start;
  }
  /** Carries on reciting from `resumeKey`; false when that could not start. `leftKey`: the word due at the place left behind. */
  async function moveTo(resumeKey: string, leftKey?: string | null, heard?: { start: number; completed: number }): Promise<boolean> {
    if (movingRef.current) return false;
    movingRef.current = true;
    try {
      const moved = await openPlace(resumeKey, leftKey);
      const sessionId = journalRef.current.getSnapshot()?.id;
      if (moved && heard && sessionId) {
        const keys = Array.from({ length: Math.max(0, heard.completed - heard.start + 1) }, (_, index) => wordKeyAt(heard.start + index)).filter((key): key is string => !!key);
        setHeardAtMove({ sessionId, keys });
      }
      return moved;
    } finally { movingRef.current = false; }
  }
  // Until the move is noticed, the first word of the new place is heard where the
  // old one's next word belongs. That was not a mistake there: withdraw it.
  function withdrawMistakenFlag(leftKey: string) {
    const session = journalRef.current.getSnapshot();
    const flagged = session?.reviewWords.find((word) => word.key === leftKey && !word.resolvedAt && !word.dismissedAt);
    if (!session || !flagged || Date.now() - Date.parse(flagged.flaggedAt ?? session.updatedAt) > 20_000) return;
    const changed = changeReview(session, leftKey, 'dismiss');
    if (changed) persistSession(changed.session);
  }
  async function openPlace(resumeKey: string, leftKey?: string | null): Promise<boolean> {
    dismissJump();
    const [chapterId, verseId] = resumeKey.split(':').map(Number);
    if (journalRef.current.isListening && voice.status === 'listening') {
      // Hot move: the reciter is still talking, so keep the microphone and
      // engine running. End the old session, then start a new one at the new
      // place on the same audio stream instead of a full stop and restart.
      cancelWordPlayback(); resetLetters(); cancelLocationJump();
      checkpointSession('paused');
      if (leftKey) withdrawMistakenFlag(leftKey);
      alignerRef.current = null; trackingGenerationRef.current++;
      lastSnapshotRef.current = null; clearCarriedAlignment();
      practiceRangeRef.current = null; setPracticeRange(null); setPracticeComplete(false); setTestMode(false); setPausedForWord(null);
      sessionAttachedRef.current = false; explicitResumeRef.current = false;
      setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null); setHintedWordKeys([]);
      forcePlaceRef.current = true;
      await startRecitation(resumeKey);
      return journalRef.current.isListening;
    }
    // Opening the page ends this session; a new one starts at the word after the last one heard there.
    const loaded = await loadPage(findPage(surah(chapterId), ayah(verseId)), { chapterId, verseId });
    if (!loaded) return false;
    forcePlaceRef.current = true;
    setSelectedWordKey(resumeKey);
    armAutoStart();
    return true;
  }
  function receiveLetters(message: LetterMessage) {
    if (!(preferences.letterReveal && preferences.followEngine && hiddenLive)) return;
    const words = message.words.filter((word) => letterWordFor(word.ordinal));
    if (!words.length) return;
    letterRevealRef.current.accept({ ...message, words });
    syncLetterHold(); startLetterLoop();
  }
  const followSlabRef = useRef<{ base: number; end: number; forms: string[][] } | null>(null);
  function updateVoiceBias(wordKey: string | null, force = false) {
    const ref = referenceTextRef.current;
    try {
      const idx = ref && wordKey ? referenceOrdinal(wordKey) : -1;
      const range = practiceRangeRef.current;
      const end = range ? referenceOrdinal(practiceEndWordKey(range)) + 1 : ref?.length ?? 0;
      if (force || idx !== biasOrdinalRef.current) {
        biasOrdinalRef.current = idx;
        voice.sendBias(idx >= 0 ? [...new Set(ref!.slice(idx, Math.min(idx + 40, end)))] : []);
        if (idx >= 0 && preferences.followEngine) {
          // The follow engine tracks the text itself: give it the accepted
          // spellings around the reader's place, re-sent only when the place
          // nears the edge of what it already has.
          const slab = followSlabRef.current;
          if (!slab || idx < slab.base + 60 && slab.base > 0 || idx > slab.end - 120 && slab.end < end) {
            const base = Math.max(0, idx - 120);
            const last = Math.min(end, idx + 480);
            followSlabRef.current = { base, end: last, forms: ref!.slice(base, last).map(followForms) };
          }
          voice.sendExpect({ base: followSlabRef.current!.base, next: idx, forms: followSlabRef.current!.forms });
        }
      }
    } catch { biasOrdinalRef.current = -1; voice.sendBias([]); }
  }
  function receiveVowelReports(id: string, reports: VowelReport[]) {
    voice.diagnostics.note('vowel-check', { reports });
    if (!reports.length || journalRef.current.getSnapshot()?.id !== id) return;
    persistSession(journalRef.current.recordTashkeel(reports.map((report) => ({ key: report.key, heardText: report.heard, correct: !report.flagged })), sessionClock()));
    for (const report of reports) if (report.flagged) voice.recording.noteFlag(report.key);
  }
  function applyTranscript(result: VoiceResult, followPage = true) {
    extendTrackingReference();
    const startingWordKey = alignerRef.current?.getSnapshot().nextWordKey ?? null;
    let snapshot = alignerRef.current?.update(result);
    // The follow engine heard a different word where the next one belongs.
    if (result.wrongAt !== undefined && snapshot?.nextWordKey && !snapshot.issue && referenceOrdinal(snapshot.nextWordKey) === result.wrongAt) {
      snapshot = alignerRef.current?.reportWrongWord(snapshot.nextWordKey, result.text);
    }
    if (!snapshot) return;
    if (followPage && snapshot.tentativeWordKeys.length) setRecitationPreviewKeys((current) => {
      const added = snapshot.tentativeWordKeys.filter((key) => !current.has(key));
      return added.length ? new Set([...current, ...added]) : current;
    });
    // Tentative words a newer snapshot stops reporting keep their pending mark
    // until the next final judges them: a revised or truncated decode is not
    // proof they were never spoken. A held word leaves by being confirmed, by
    // matching tentatively again, or by reaching a second final unconfirmed —
    // two decodes then agreed it was not heard. Holds never cross an issue:
    // the waiting/review marking explains the change itself.
    const previous = lastSnapshotRef.current;
    lastSnapshotRef.current = snapshot;
    const confirmedNow = new Set(snapshot.confirmedWordKeys);
    const tentativeNow = new Set(snapshot.tentativeWordKeys);
    const suppressHold = !followPage || snapshot.issue !== null || snapshot.blockedWordKey !== null;
    const dropped = suppressHold || !previous ? []
      : previous.tentativeWordKeys.filter((key) => !confirmedNow.has(key) && !tentativeNow.has(key));
    const held = suppressHold ? [] : (carriedKeysRef.current ?? []).filter((key) => !confirmedNow.has(key) && !tentativeNow.has(key));
    for (const key of dropped) if (!held.includes(key)) held.push(key);
    if (result.isFinal) for (const key of [...held]) {
      if (!dropped.includes(key) && !confirmedNow.has(key) && !tentativeNow.has(key)) held.splice(held.indexOf(key), 1);
    }
    carriedKeysRef.current = held;
    setCarried(held.length ? { tentative: held, active: previous?.activeWordKey ?? null } : null);
    // A provisional guess must not teach the next decode to expect its own
    // prediction. Only settled progress moves the context; the first partial
    // may prime it from the selected/located starting word, before that guess.
    if (result.isFinal || !previous) {
      updateVoiceBias(result.isFinal ? snapshot.nextWordKey : startingWordKey, !previous);
    }
    setAlignment(snapshot);
    voice.diagnostics.note('aligner', { isFinal: result.isFinal, utteranceId: result.utteranceId, confirmed: snapshot.confirmedWordKeys.length, tentative: snapshot.tentativeWordKeys.length, matched: snapshot.matchedWordKeys.length, blocked: snapshot.blockedWordKey, issue: snapshot.issue ? { kind: snapshot.issue.kind, wordKey: snapshot.issue.wordKey } : null, ignoredTokens: snapshot.ignoredTokenCount, next: snapshot.nextWordKey });
    // A revised partial can clear a visual hold. Only a settled correction
    // rearms sound, so changing hypotheses cannot repeatedly warn for one gap.
    // Final audio draining on exit is saved silently.
    if (result.isFinal) {
      const issueKey = snapshot.issue?.wordKey ?? snapshot.blockedWordKey;
      // Only a real mistake reveals and marks a word. Unexplained tokens (often
      // a phrase cut mid-word) are not evidence the reciter got anything wrong.
      if (hiddenLive && issueKey) {
        journalRef.current.recordHints([issueKey]);
        setHintedWordKeys((current) => current.includes(issueKey) ? current : [...current, issueKey]);
      }
      const corrected = lastIssueRef.current;
      if (corrected && snapshot.matchedWordKeys.includes(corrected)) {
        if (correctedTimerRef.current) window.clearTimeout(correctedTimerRef.current);
        setCorrectedKeys([corrected]);
        correctedTimerRef.current = window.setTimeout(() => setCorrectedKeys([]), 1800);
        setPausedForWord(null);
      }
      if (!issueKey) warning.clear();
      setConfirmedReviewKeys(preferences.detectMistakes ? (snapshot.issues?.length ? snapshot.issues.map((item) => item.wordKey) : issueKey ? [issueKey] : []) : []);
      persistSession(journalRef.current.recordFinal(snapshot, sessionClock(), preferences.detectMistakes));
      for (const flagged of [issueKey, ...(snapshot.issues ?? []).map((item) => item.wordKey)]) if (flagged) voice.recording.noteFlag(flagged);
      // Diacritic check: only letters the engine actually vocalized count.
      // Unmarked heard text carries no evidence and flags nothing.
      if (preferences.detectTashkeel && vowels.ready) {
        // The closer check listens to the audio of this phrase; its answer arrives a moment later.
        const reference = referenceTextRef.current, session = journalRef.current.getSnapshot();
        const words = reference ? snapshot.matchedWordKeys.map((key) => { const ordinal = referenceOrdinal(key); return { key, ordinal, text: reference[ordinal] }; }) : [];
        vowels.check(session?.id ?? '', wordRuns(words), voice.queuedSamples() + (result.tailSamples ?? 0));
      } else if (preferences.detectTashkeel && snapshot.matchedWordKeys.length) {
        const graded = snapshot.matchedWordKeys.flatMap((key) => {
          const text = wordTextRef.current.get(key);
          return text ? [{ key, text }] : [];
        });
        const reports = gradeTashkeel(graded, result.text).filter((report) => report.gradedLetters > 0);
        if (reports.length) {
          persistSession(journalRef.current.recordTashkeel(reports.map((report) => ({ key: report.wordKey, heardText: report.heardText, correct: report.diffs.length === 0 })), sessionClock()));
          for (const report of reports) if (report.diffs.length) voice.recording.noteFlag(report.wordKey);
        }
      }
      if (preferences.detectMistakes && issueKey && journalRef.current.isListening && isActive && readerMountedRef.current && voice.status === 'listening' && voice.inputKind === 'microphone') {
        warning.notify(issueKey);
        if (issueKey !== lastIssueRef.current && preferences.mistakeVibrate && typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(70);
        if (preferences.pauseOnMistake) {
          setPausedForWord(issueKey); explicitResumeRef.current = true;
          preserveWarningRef.current = true; warning.finishCue();
          void stopRecitation('paused', true, true);
        }
      }
      lastIssueRef.current = issueKey;
      const range = practiceRangeRef.current;
      if (range && !issueKey && snapshot.confirmedWordKeys.includes(practiceEndWordKey(range))) {
        setPracticeComplete(true);
        void stopRecitation('completed', true);
      }
    }
    const confirmedKey = snapshot.blockedWordKey ?? snapshot.confirmedWordKeys.at(-1);
    const activePage = confirmedKey ? wordPagesRef.current.get(confirmedKey) : undefined;
    if (followPage && result.isFinal && activePage) setConfirmedPage(activePage);
    // Turn as soon as the word due is on the next page, not at the next pause.
    const due = snapshot.activeWordKey;
    if (followPage && due && (snapshot.confirmedWordKeys.length || snapshot.stableWordKeys.length) && getWordPage(due) === pageNumber + 1) setConfirmedPage(pageNumber + 1);
  }
  const followConfirmedPage = useEffectEvent(() => {
    if (!confirmedPage || confirmedPage <= pageNumber || autoTurnRef.current || locationJumpRef.current || manualNavigationRef.current !== null || pageLoading || pageError || overlay || contextVerse || voicePackOpen || practiceOpen || view !== 'reader' || !isActive) return;
    const next = pageNumber + 1;
    autoTurnRef.current = next;
    voice.diagnostics.note('page', { page: next, reason: 'auto-turn' });
    void turnPage(next).finally(() => { autoTurnRef.current = null; });
  });
  useEffect(() => {
    if (!confirmedPage || confirmedPage <= pageNumber || !isActive) return;
    followConfirmedPage();
    // Retry a confirmed turn after a gesture/dialog finishes. This never moves
    // words: the target can only come from a final recognized transcript.
    const retry = window.setInterval(followConfirmedPage, 500);
    return () => window.clearInterval(retry);
  }, [confirmedPage, pageNumber, isActive]);
  // Start on its own once the voice engine is ready, instead of showing the
  // voice sheet: used when the engine is still loading (or about to load from
  // this device) at the moment recitation is asked for. The sheet stays for
  // what needs a person: an error, or a download held back on a metered connection.
  const autoStartRef = useRef(false);
  const [autoStartToken, setAutoStartToken] = useState(0);
  function armAutoStart() { autoStartRef.current = true; setAutoStartToken((token) => token + 1); }
  function requestAutoStart(): boolean {
    const status = voice.status;
    const waiting = status === 'downloading' || status === 'verifying' || status === 'loading' || (status === 'unloaded' && !!voice.savedPack && !voice.error);
    if (status !== 'ready' && !waiting) return false;
    if (status === 'unloaded') voice.load();
    armAutoStart();
    if (status !== 'ready') flash('Getting the voice engine ready. Recitation starts as soon as it is.');
    return true;
  }
  // hotWordKey: a move to a new place while the microphone is already live.
  // It keeps the microphone and engine running (see voice.reseat) and starts
  // the new session at that word.
  async function startRecitation(hotWordKey?: string) {
    const hot = !!hotWordKey && voice.status === 'listening';
    if (voice.status !== 'ready' && !hot) { if (!requestAutoStart()) setVoicePackOpen(true); return; }
    if (!mushafPage || pageLoading || !sessionsReady || !isActive || !allWords.length || startAttemptRef.current) return;
    voiceSearchRef.current = false; voiceSearchAcceptResultsRef.current = false;
    locationPageRetryRef.current = null;
    preserveWarningRef.current = false; warning.prepare();
    cancelWordPlayback(); setListeningRevealedKeys(new Set()); setListeningWordKey(null); setListeningVerseStartKey(null);
    resetLetters();
    const attempt = {}; startAttemptRef.current = attempt;
    try {
    // Unlock audio during the tap. Loading a distant page/reference below can
    // outlive Safari's user activation; waiting until voice.start is too late.
    try { voice.prepareAudio(); } catch { /* voice.start reports the same unsupported-browser error. */ }
    const intent = ++recordingIntentRef.current;
    trackingGenerationRef.current++;
    const previous = journalRef.current.getSnapshot();
    const resume = !!(sessionAttachedRef.current && previous?.kind === 'recitation' && previous.status !== 'completed' && previous.resumeWordKey && (explicitResumeRef.current || preferences.resumableSessions));
    const explicitPlace = forcePlaceRef.current; forcePlaceRef.current = false; jumpDeclinedRef.current = null;
    const findStart = !explicitPlace && preferences.autoFindStart && !practiceRangeRef.current && !reviewWordKey
      && !(resume && (previous!.confirmedWordKeys.length || previous!.reviewWords.length));
    const segmentHints = resume ? [...new Set([...hintedWordKeys, ...previous!.segments.flatMap((segment) => segment.hintedWordKeys ?? [])])] : hintedWordKeys;
    const selected = hotWordKey ?? selectedWordKey ?? (selectedReference ? `${selectedReference.chapterId}:${selectedReference.verseId}:1` : referenceWordKey(allWords[0]));
    const wordKey = resume ? previous!.resumeWordKey! : selected;
    const reference = parseWordKey(wordKey);
    const targetPage = getWordPage(wordKey);
    if (!reference || !targetPage) { flash('Choose a word or verse to start a new session.'); return; }
    // Claim a paused draft before requesting permission, so a storage conflict
    // cannot start a microphone whose confirmed progress cannot be saved.
    if (!resume) journalRef.current.prepare({ id: crypto.randomUUID(), kind: 'recitation', wordKey, memorization: hiddenLive }, sessionClock());
    if (!persistSession(journalRef.current.getSnapshot())) { journalRef.current.restore(previous); setCurrentSession(previous); flash('Your session could not be saved. Please check session storage.'); return; }
    const draftId = journalRef.current.getSnapshot()!.id;
    if (!resume) pendingDraftRef.current = { id: draftId, previous };
    if (targetPage !== pageNumber && !await loadPage(targetPage, reference, undefined, true)) { discardPendingDraft(); return; }
    setReferenceLoading(true);
    const [page, referenceText] = await Promise.all([fetchMushafPage(mushafScript, targetPage), loadRecitationReference()]).catch(() => [null, null] as const);
    if (intent !== recordingIntentRef.current) return;
    if (!page || !referenceText) { discardPendingDraft(); flash('The Quran word reference could not load. Connect once and retry.'); return; }
    const ordered = page.words.filter((word) => word.charType === 'word');
    const selectedIndex = ordered.findIndex((word) => referenceWordKey(word) === wordKey);
    if (selectedIndex < 0) { discardPendingDraft(); flash('The saved word could not be found. Choose a verse to continue.'); return; }
    const words = ordered.slice(selectedIndex).filter((word) => !practiceRangeRef.current || wordInPracticeRange(word, practiceRangeRef.current));
    if (!words.length) { discardPendingDraft(); flash('Choose a word inside your practice range.'); return; }
    locatedFinalIdsRef.current.clear();
    startLocatorRef.current = findStart ? { locator: new QuranRecitationLocator(referenceText), text: referenceText, intent } : null;
    setFindingStart(findStart ? 'listening' : null);
    referenceWindowRef.current = findStart ? null : new RecitationReferenceWindow(referenceText, wordKey, practiceRangeRef.current ? practiceEndWordKey(practiceRangeRef.current) : undefined);
    referenceTextRef.current = referenceText;
    alignerRef.current = findStart ? null : new QuranTranscriptAligner([], { continuePastIssues: preferences.followPastMistakes, knownWords: knownQuranWords(referenceText), stablePartialUpdates: 2 });
    lastSnapshotRef.current = null; clearCarriedAlignment();
    wordPagesRef.current.clear(); wordTextRef.current.clear(); extendTrackingReference();
    setSelectedWordKey(wordKey); setSelectedReference(reference);
    setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null); setPausedForWord(null); setPracticeComplete(false);
    sessionAttachedRef.current = true;
    let started: boolean;
    if (hot) {
      started = voice.reseat();
      if (!started) { await voice.stop(true); started = await voice.start(); }
    } else started = await voice.start();
    if (intent !== recordingIntentRef.current) return;
    if (started) {
      if (!findStart) updateVoiceBias(wordKey, true);
      voice.diagnostics.note('session', { wordKey, findStart, resume, hidden: hiddenLive, page: pageNumber, practiceRange: !!practiceRangeRef.current });
      pendingDraftRef.current = null;
      if (!persistSession(journalRef.current.begin({ sessionId: draftId, segmentId: crypto.randomUUID(), kind: 'recitation', wordKey, memorization: hiddenLive, hintedWordKeys: segmentHints, resume: true }, sessionClock()))) { setVoicePackOpen(true); return; }
      setVoicePackOpen(false); setSessionActionsOpen(false);
    } else {
      startLocatorRef.current = null; setFindingStart(null);
      if (!resume) discardPendingDraft();
      setVoicePackOpen(true);
      return;
    }
    } catch (reason) {
      discardPendingDraft();
      flash(reason instanceof Error ? reason.message : 'Recitation could not start. Please try again.');
    } finally {
      if (startAttemptRef.current === attempt) {
        if (readerMountedRef.current) setReferenceLoading(false);
        if (!journalRef.current.isListening) { warning.stop(); void voice.stop(true); }
        startAttemptRef.current = null;
      }
    }
  }
  async function stopRecitation(status: RecitationSession['status'] = 'paused', immediate = false, preserveCue = false) {
    cancelWordPlayback();
    resetLetters(); dismissJump();
    if (voiceSearchRef.current) { await stopVoiceSearch(); return; }
    if (!preserveCue) { preserveWarningRef.current = false; warning.stop(); }
    recordingIntentRef.current++;
    if (!preserveCue) cancelLocationJump();
    if (readerMountedRef.current) setFindingStart(null);
    const searching = startLocatorRef.current;
    startAttemptRef.current = null;
    if (readerMountedRef.current) setReferenceLoading(false);
    discardPendingDraft();
    if (journalRef.current.isListening) checkpointSession(status);
    voice.diagnostics.note('stop', { status });
    await voice.stop(immediate);
    if (startLocatorRef.current === searching) startLocatorRef.current = null;
    const session = journalRef.current.getSnapshot();
    // The recording belongs to the microphone activation that just ended —
    // the last segment. Discard it silently when the session was a sample.
    const take = voice.recording.takeWav();
    if (take && session?.kind === 'recitation' && session.segments.length) {
      const segment = session.segments.at(-1)!;
      void saveRecording({ id: `${session.id}:${segment.id}`, sessionId: session.id, segmentId: segment.id, startedAt: segment.startedAt, seconds: take.seconds, wav: take.wav, flags: take.flags })
        .then((saved) => { if (!saved && readerMountedRef.current) flash('The session recording could not be saved on this device.'); });
    }
    if (session?.segments.length && session.status !== 'completed') checkpointSession(status);
  }
  // Restart capture only after the mic has fully released and word audio ended;
  // the effect always sees the latest render's startRecitation.
  const audioResumeHandledRef = useRef(0);
  useEffect(() => {
    if (audioResumeHandledRef.current === audioResumeAt || voice.status !== 'ready') return;
    audioResumeHandledRef.current = audioResumeAt;
    const resume = audioResumeForRef.current;
    if (!resume || resume.request !== wordPlaybackRef.current || resume.intent !== recordingIntentRef.current || !isActive || document.hidden) return;
    void startRecitation().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume when the token changes or the mic becomes ready; startRecitation is read at fire time.
  }, [audioResumeAt, voice.status]);
  // The start asked for while the engine was loading: go as soon as it is ready.
  // If loading fails the request is dropped; the next tap on the microphone
  // then opens the voice sheet, which explains the error.
  useEffect(() => {
    if (!autoStartRef.current) return;
    if (voice.status === 'error') { autoStartRef.current = false; return; }
    if (voice.status !== 'ready') return;
    autoStartRef.current = false;
    queueMicrotask(() => { void startRecitation().catch(() => {}); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire when the engine becomes ready or a start is requested; startRecitation is read at fire time.
  }, [voice.status, autoStartToken]);
  async function endSession() {
    setSessionActionsOpen(false);
    await stopRecitation('completed');
    if (journalRef.current.getSnapshot()) checkpointSession('completed');
    sessionAttachedRef.current = false; explicitResumeRef.current = false;
  }
  async function startNewSession() {
    setSessionActionsOpen(false);
    await stopRecitation();
    journalRef.current.restore(null); sessionAttachedRef.current = false; explicitResumeRef.current = false;
    alignerRef.current = null; trackingGenerationRef.current++;
    lastSnapshotRef.current = null; clearCarriedAlignment();
    setCurrentSession(null); setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null);
    setSelectedWordKey(null); setSessionSaved(true);
    setHintedWordKeys([]); setCorrectedKeys([]); setPausedForWord(null); lastIssueRef.current = null;
  }
  async function selectRecitationVerse(reference: VerseReference) {
    await loadPage(findPage(surah(reference.chapterId), ayah(reference.verseId)), reference);
    closeVerse();
    if (!requestAutoStart()) setVoicePackOpen(true);
  }
  async function startVoiceSearch() {
    if (voice.status !== 'ready') { setVoicePackOpen(true); return; }
    if (!isActive) return;
    const generation = ++voiceSearchGenerationRef.current;
    warning.stop(); voiceSearchRef.current = true; voiceSearchAcceptResultsRef.current = true; setVoiceSearch(true);
    const started = await voice.start();
    if (generation !== voiceSearchGenerationRef.current || !readerMountedRef.current) return;
    if (started && voiceSearchRef.current) setVoicePackOpen(false);
    else { voiceSearchRef.current = false; setVoiceSearch(false); setVoicePackOpen(true); }
  }
  async function stopVoiceSearch() {
    const generation = ++voiceSearchGenerationRef.current;
    voiceSearchAcceptResultsRef.current = false;
    setVoiceSearch(false);
    await voice.stop(true);
    voice.recording.takeWav();
    if (generation === voiceSearchGenerationRef.current) voiceSearchRef.current = false;
  }
  async function preparePractice(range: PracticeRange, testing = false, signal?: AbortSignal) {
    if (!validPracticeRange(range) || signal?.aborted || !readerMountedRef.current) return;
    await stopRecitation();
    if (signal?.aborted || !readerMountedRef.current) return;
    if (!await loadPage(findPage(surah(range.chapterId), ayah(range.firstVerse)), { chapterId: range.chapterId, verseId: range.firstVerse }, undefined, false, signal)) throw new Error('Practice page unavailable');
    if (signal?.aborted || !readerMountedRef.current) return;
    journalRef.current.restore(null); setCurrentSession(null); sessionAttachedRef.current = false; explicitResumeRef.current = false;
    practiceRangeRef.current = range; setPracticeRange(range); setPracticeComplete(false); setTestMode(testing);
    setSelectedWordKey(`${range.chapterId}:${range.firstVerse}:1`);
    setHintedWordKeys([]); setCorrectedKeys([]); setPausedForWord(null); lastIssueRef.current = null;
    updatePreferences({ hiddenVerses: true }); if (!signal) setPracticeOpen(false); closeVerse();
    flash(testing ? 'Try this verse from memory. Use a hint if you need one.' : 'Your verses are ready. Tap the microphone to begin.');
  }
  async function openPractice(reference?: VerseReference) {
    await stopRecitation();
    if (reference) setSelectedReference(reference);
    setListeningRevealedKeys(new Set()); setListeningWordKey(null);
    closeVerse(); setPracticeOpen(true);
  }
  async function trySample() {
    if (voice.status !== 'ready' || !sessionsReady || !isActive || startAttemptRef.current) return;
    warning.stop();
    if (!await loadPage(1, { chapterId: 1, verseId: 1 })) return;
    if (startAttemptRef.current) return;
    const attempt = {}; startAttemptRef.current = attempt;
    try {
    // Unlock audio during the tap, as in startRecitation: page/sample loading
    // below can outlive Safari's user activation.
    try { voice.prepareAudio(); } catch { /* voice.startSample reports the same unsupported-browser error. */ }
    const intent = ++recordingIntentRef.current;
    const [page, referenceText] = await Promise.all([fetchMushafPage(mushafScript, 1), loadRecitationReference().catch(() => null)]);
    if (intent !== recordingIntentRef.current) return;
    const words = page.words.filter((word) => word.charType === 'word');
    const previous = journalRef.current.getSnapshot();
    const draft = journalRef.current.prepare({ id: crypto.randomUUID(), kind: 'sample', wordKey: referenceWordKey(words[0]), memorization: hiddenLive }, sessionClock())!;
    if (!persistSession(draft)) { journalRef.current.restore(previous); setCurrentSession(previous); flash('The sample session could not be saved.'); return; }
    pendingDraftRef.current = { id: draft.id, previous };
    referenceWindowRef.current = null;
    referenceTextRef.current = referenceText;
    startLocatorRef.current = null; locatedFinalIdsRef.current.clear(); setFindingStart(null);
    alignerRef.current = new QuranTranscriptAligner(words, { continuePastIssues: preferences.followPastMistakes, knownWords: referenceText ? knownQuranWords(referenceText) : undefined, stablePartialUpdates: 2 });
    wordPagesRef.current = new Map(words.map((word) => [referenceWordKey(word), 1]));
    wordTextRef.current = new Map(words.map((word) => [referenceWordKey(word), word.text]));
    lastSnapshotRef.current = null; clearCarriedAlignment();
    setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null); sessionAttachedRef.current = false;
    const started = await voice.startSample();
    if (intent !== recordingIntentRef.current) return;
    if (started) {
      pendingDraftRef.current = null;
      if (!persistSession(journalRef.current.begin({ sessionId: draft.id, segmentId: crypto.randomUUID(), kind: 'sample', wordKey: draft.startWordKey, memorization: hiddenLive, resume: true }, sessionClock()))) return;
      setVoicePackOpen(false);
    } else discardPendingDraft();
    } catch (reason) {
      discardPendingDraft();
      flash(reason instanceof Error ? reason.message : 'The sample could not start. Please try again.');
    } finally {
      if (startAttemptRef.current === attempt) {
        if (!journalRef.current.isListening) void voice.stop(true);
        startAttemptRef.current = null;
      }
    }
  }

  const initializeReader = useEffectEvent(async (requestId: number) => {
    if (journalRef.current.isListening) await stopRecitation();
    if (requestId !== chapterRequestRef.current) return;
    const restored = resumeSessionId ? sessions.find((session) => session.id === resumeSessionId && session.kind === 'recitation') ?? null : null;
    const exactKey = reviewWordKey && parseWordKey(reviewWordKey) ? reviewWordKey : restored ? getRecitationResumeWordKey(restored) : null;
    const exactReference = exactKey ? parseWordKey(exactKey) : null;
    let reference: VerseReference = { chapterId: initialChapterId ?? 1, verseId: initialVerseId ?? 1 };
    if (exactReference) reference = exactReference;
    else if (!initialChapterId && !resumeSessionId && !reviewWordKey) {
      try { const saved = JSON.parse(window.localStorage.getItem('hifz-reader-location-v1') ?? 'null'); if (validReference(saved)) reference = saved; } catch { /* Use the first page when no valid reading position is saved. */ }
    }
    if (!validReference(reference)) reference = { chapterId: 1, verseId: 1 };
    const initialPage = exactKey ? getWordPage(exactKey) ?? findPage(surah(reference.chapterId), ayah(reference.verseId)) : findPage(surah(reference.chapterId), ayah(reference.verseId));
    try {
      const loadedPage = await fetchMushafPage(mushafScript, initialPage);
      if (requestId !== chapterRequestRef.current || !readerMountedRef.current) return;
      trackingGenerationRef.current++; recordingIntentRef.current++;
      alignerRef.current = null;
      lastSnapshotRef.current = null; clearCarriedAlignment();
      journalRef.current.restore(reviewWordKey ? null : restored);
      setHintedWordKeys(reviewWordKey ? [] : [...new Set(restored?.segments.flatMap((segment) => segment.hintedWordKeys ?? []) ?? [])]);
      sessionAttachedRef.current = !!restored && !reviewWordKey;
      explicitResumeRef.current = !!restored && !reviewWordKey;
      setCurrentSession(journalRef.current.getSnapshot()); setSessionSaved(true);
      setAlignment(null); setConfirmedReviewKeys([]); setConfirmedPage(null);
      setMushafPage(loadedPage); loadedScriptRef.current = mushafScript.id; setPageNumber(initialPage); setChapterId(reference.chapterId);
      setSelectedReference(reference); setSelectedWordKey(exactKey); rememberReference(reference);
      if (resumeSessionId && !restored) flash('That saved session is unavailable. You can start a new recitation here.');
    } catch { if (requestId === chapterRequestRef.current) { setPageError(initialPage); setToast('This Quran page could not be loaded'); } }
  });
  const invalidateInitialRequest = useEffectEvent((requestId: number) => { if (requestId === chapterRequestRef.current) chapterRequestRef.current++; });
  const initialSessionReady = !resumeSessionId || sessionsReady;
  // Home's Recite opens the reader and points at the microphone. Starting it
  // needs a tap on this page: iOS Safari rejects audio started after navigation.
  const recitePromptShownRef = useRef(false);
  useEffect(() => {
    if (!recitePrompt || !isActive || pageLoading || recitePromptShownRef.current) return;
    recitePromptShownRef.current = true;
    flash(voice.status === 'ready' ? 'Tap the microphone to start reciting' : 'Set up offline voice recognition to recite');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot prompt per opening
  }, [recitePrompt, isActive, pageLoading]);
  useEffect(() => {
    if (!initialSessionReady) return;
    const requestId = ++chapterRequestRef.current;
    void initializeReader(requestId);
    return () => invalidateInitialRequest(requestId);
  }, [initialChapterId, initialVerseId, resumeSessionId, reviewWordKey, initialSessionReady]);

  const saveListeningCheckpoint = useEffectEvent(() => { if (journalRef.current.isListening) checkpointSession('active'); });
  const refreshReaderSession = useEffectEvent(refreshAttachedSession);
  useEffect(() => {
    if (isActive && sessionsReady && voice.status !== 'listening' && voice.status !== 'starting' && voice.status !== 'stopping') queueMicrotask(refreshReaderSession);
  }, [isActive, sessionsReady, voice.status]);
  useEffect(() => {
    if (voice.status !== 'listening') return;
    const timer = window.setInterval(saveListeningCheckpoint, 5000);
    return () => window.clearInterval(timer);
  }, [voice.status]);
  const settleVoiceCheckpoint = useEffectEvent(() => {
    if (voice.status !== 'listening' && voice.status !== 'starting' && !preserveWarningRef.current) warning.stop();
    if (voice.status !== 'listening' && voice.status !== 'starting' && journalRef.current.isListening) {
      const current = journalRef.current.getSnapshot();
      checkpointSession(voice.status === 'error' ? 'interrupted' : current?.kind === 'sample' ? 'completed' : 'paused');
    }
  });
  useEffect(() => {
    // The audio hook owns immediate device cleanup; this records its completed
    // state transition, including an automatically finished sample or an error.
    queueMicrotask(settleVoiceCheckpoint);
  }, [voice.status]);
  function interruptSession() {
    cancelWordPlayback();
    preserveWarningRef.current = false; warning.stop();
    voiceSearchGenerationRef.current++; voiceSearchAcceptResultsRef.current = false;
    if (readerMountedRef.current) setVoiceSearch(false);
    recordingIntentRef.current++;
    cancelLocationJump();
    if (readerMountedRef.current) setFindingStart(null);
    startAttemptRef.current = null;
    if (readerMountedRef.current) setReferenceLoading(false);
    discardPendingDraft();
    if (journalRef.current.isListening) checkpointSession('interrupted');
    void voice.stop(true);
  }
  const interruptCheckpoint = useEffectEvent(interruptSession);
  useEffect(() => {
    const hidden = () => { if (document.hidden) interruptCheckpoint(); };
    const leaving = () => interruptCheckpoint();
    document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', leaving);
    return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving); };
  }, []);
  useLayoutEffect(() => () => { if (isActive) interruptCheckpoint(); }, [isActive]);
  useEffect(() => {
    readerMountedRef.current = true;
    return () => { readerMountedRef.current = false; interruptCheckpoint(); if (letterLoopRef.current) cancelAnimationFrame(letterLoopRef.current.frame); letterLoopRef.current = null; };
  }, []);
  useEffect(() => {
    if (!sessionActionsOpen) return;
    const outside = (event: PointerEvent) => { if (!(event.target instanceof Element) || !event.target.closest('.reader-session-strip')) setSessionActionsOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setSessionActionsOpen(false); };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [sessionActionsOpen]);
  useEffect(() => {
    let active = true;
    void loadMushafFont(mushafScript, pageNumber).then((family) => { if (active) setMushafFont({ pageNumber, family }); }).catch(() => { if (active) setMushafFont(null); });
    for (const neighbor of [pageNumber - 1, pageNumber + 1]) {
      if (neighbor >= 1 && neighbor <= mushafScript.pages) {
        void prepareReaderPage(mushafScript, neighbor, preferences.readingLayout, preferences.translationId).then((prepared) => {
          if (active) setAdjacentPages((current) => ({
            ...Object.fromEntries(Object.entries(current).filter(([key]) => Math.abs(Number(key) - pageNumber) <= 1)),
            [neighbor]: prepared,
          }));
        }).catch(() => undefined);
      }
    }
    return () => { active = false; };
  }, [pageNumber, preferences.readingLayout, preferences.translationId, mushafScript]);
  useEffect(() => () => { if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current); if (longPressTimer.current) window.clearTimeout(longPressTimer.current); if (correctedTimerRef.current) window.clearTimeout(correctedTimerRef.current); }, []);
  useEffect(() => { const timer = window.setTimeout(() => { try { const saved = JSON.parse(window.localStorage.getItem('hifz-bookmarks-v1') ?? '[]'); if (Array.isArray(saved)) setBookmarks(saved.filter(validReference)); const savedReads = JSON.parse(window.localStorage.getItem('hifz-recent-reads-v1') ?? 'null'); if (Array.isArray(savedReads) && savedReads.some(validReference)) setRecentReads(savedReads.filter(validReference).slice(0, 8)); } catch { /* bookmark persistence is optional */ } setBookmarksReady(true); }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (!bookmarksReady) return; try { window.localStorage.setItem('hifz-bookmarks-v1', JSON.stringify(bookmarks)); } catch { /* bookmark persistence is optional */ } }, [bookmarks, bookmarksReady]);
  useEffect(() => { if (!bookmarksReady) return; try { window.localStorage.setItem('hifz-recent-reads-v1', JSON.stringify(recentReads)); } catch { /* Recent reading is still available during this visit. */ } }, [recentReads, bookmarksReady]);
  useEffect(() => {
    if (preferences.readingLayout === 'Book' || !mushafPage) return;
    let active = true;
    const chapterIds = [...new Set(mushafPage.words.map((word) => word.chapterId))];
    const references = new Set(mushafPage.words.map((word) => `${word.chapterId}:${word.verseId}`));
    void Promise.all(chapterIds.map((id) => fetchReadingChapter(id, true))).then(async (loaded) => {
      const verses = loaded.flatMap((chapter) => chapter.verses.filter((verse) => references.has(`${chapter.id}:${verse.id}`)).map((verse) => ({ ...verse, chapterId: chapter.id, verseId: verse.id })));
      if (active) setReadingVerses(await applyTranslation(verses, preferences.translationId));
    }).catch(() => { if (active) setToast('The reading text could not be loaded. Please try Book layout.'); });
    return () => { active = false; };
  }, [preferences.readingLayout, preferences.translationId, mushafPage]);
  useEffect(() => {
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { closeVerse(); return; }
      const target = event.target;
      if (!(target instanceof HTMLElement) || !readerRef.current?.contains(target) || target.closest('input,textarea,select,[contenteditable="true"]') || event.altKey || event.ctrlKey || event.metaKey || event.repeat || overlay || contextVerse || view !== 'reader' || readerRef.current.closest('[hidden]')) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); void turnPage(pageNumber - 1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); void turnPage(pageNumber + 1); }
    };
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  });

  const searchResults = useMemo<SearchResult[]>(() => {
    const normalized = normalizeSearch(query).replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    if (!normalized) return [];
    const reference = normalized.match(/^(\d{1,3})\s*:\s*(\d{1,3})$/);
    if (reference) { const id = Number(reference[1]); const verse = Number(reference[2]); return chapters.filter((item) => item.id === id && verse >= 1 && verse <= item.total_verses).map((item) => ({ ...item, targetVerse: verse })); }
    const pageMatch = normalized.match(/^(?:pg\.?|page)\s*(\d+)$/);
    if (pageMatch) { const targetPage = Number(pageMatch[1]); if (targetPage < 1 || targetPage > mushafScript.pages) return []; const id = getPageMeta(quranPage(targetPage)).first[0]; return chapters.filter((item) => item.id === id).map((item) => ({ ...item, targetPage })); }
    if (/^\d+$/.test(normalized)) return chapters.filter((item) => item.id === Number(normalized));
    const chapterQuery = normalized.replace(/^(surah|sura|chapter)\s+/, '').replace(/\s/g, '');
    return chapters.filter((item) => normalizeSearch(`${item.transliteration} ${item.name} ${item.translation}`).replace(/\s/g, '').includes(chapterQuery)).slice(0, 20);
  }, [query, mushafScript]);

  function beginLongPress(event: React.PointerEvent<HTMLElement>) {
    cancelLongPress();
    if (!event.isPrimary || event.button !== 0) return;
    const [chapterId, verseId] = (event.currentTarget.dataset.verse ?? '').split(':').map(Number);
    // A long press on a word also carries the word, for its gloss, root and lemma.
    const wordKey = event.currentTarget.dataset.wordKey ?? (event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-word-key]')?.dataset.wordKey : undefined);
    const [wordChapter, wordVerse, wordPosition] = (wordKey ?? '').split(':').map(Number);
    const reference: VerseReference & { position?: number } = wordChapter === chapterId && wordVerse === verseId && wordPosition > 0 ? { chapterId, verseId, position: wordPosition } : { chapterId, verseId };
    if (validReference(reference)) longPressTimer.current = window.setTimeout(() => setContextVerse(reference), 520);
  }
  function cancelLongPress() { if (longPressTimer.current) window.clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  function toggleBookmark(reference: VerseReference, keepOpen = false) { const exists = bookmarks.some((item) => item.chapterId === reference.chapterId && item.verseId === reference.verseId); setBookmarks((current) => exists ? current.filter((item) => !(item.chapterId === reference.chapterId && item.verseId === reference.verseId)) : [...current, reference]); if (!keepOpen) closeVerse(); flash(exists ? 'Bookmark removed' : 'Verse bookmarked'); }
  function openSearchResult(result: SearchResult) { setView('reader'); if (result.targetPage) void loadPage(result.targetPage); else changeReference(result.id, result.targetVerse ?? 1); }
  function revealNextVerse() {
    const keys = nextHintWordKeys(availableHintKeys, visibleHintKeys, hintStartKey, true);
    setHintedWordKeys((current) => [...new Set([...current, ...keys])]);
    if (journalRef.current.isListening) persistSession(journalRef.current.recordHints(keys));
  }
  // Stop-at-mistakes mode: the reciter reveals the held word and moves on. The word earns no credit and stays flagged for review.
  function skipHeldWord() {
    const key = waitingWordKey;
    const aligner = alignerRef.current;
    if (!key || !aligner) return;
    warning.clear();
    setHintedWordKeys((current) => current.includes(key) ? current : [...current, key]);
    if (journalRef.current.isListening) persistSession(journalRef.current.recordHints([key]));
    setAlignment(aligner.skipHeldWord());
    setPausedForWord(null);
    lastIssueRef.current = null;
    flash('Word revealed. Carry on from the next word');
  }
  function revealNextWord() {
    setHintedWordKeys((current) => [...new Set([...current, ...nextHint])]);
    if (journalRef.current.isListening) persistSession(journalRef.current.recordHints(nextHint));
  }
  async function toggleHiddenVerses() {
    const next = !hiddenLive;
    await stopRecitation();
    updatePreferences({ hiddenVerses: next }); setHintedWordKeys([]);
    flash(next ? 'Words hidden. Tap the microphone to practise from memory.' : 'Words shown. Tap the microphone to continue reading.');
  }
  function renderFlowArabic(verse: ReadingVerse & VerseReference, preview = false, page: MushafPageData | null = mushafPage) {
    return (page?.words ?? []).filter((word) => word.charType === 'word' && word.chapterId === verse.chapterId && word.verseId === verse.verseId).map((word) => {
      const key = referenceWordKey(word);
      const active = !preview && key === highlightWordKey;
      const tentative = !preview && tentativeKeys.has(key);
      const waiting = !preview && key === waitingWordKey;
      const listening = !preview && key === listeningWordKey;
      const revealed = !hiddenLive || (!preview && (waiting || ((tentative || recitationPreviewKeys.has(key) || followedKeys.has(key)) && !letterHold.has(key)) || listeningRevealedKeys.has(key) || hintedKeys.has(key)));
      return <span lang="ar" aria-hidden={!revealed || undefined} data-word-key={key} data-listening-word={listening || undefined} data-recitation-waiting={waiting || undefined} data-recitation-evidence={preview ? undefined : tentative ? 'tentative' : followedKeys.has(key) ? 'confirmed' : hintedKeys.has(key) ? 'hint' : listeningRevealedKeys.has(key) ? 'listening' : recitationPreviewKeys.has(key) ? 'unconfirmed' : undefined} className={`${active ? 'active-word' : ''} ${waiting ? 'waiting-word' : ''} ${tentative ? 'tentative-word' : ''} ${listening ? 'listening-word' : ''} ${!revealed ? 'hidden-flow-word' : ''} ${!preview && preferences.detectMistakes && (reviewKeys.has(key) || historyHeat.has(key)) ? 'review-word' : ''} ${!preview && revealed && preferences.detectMistakes && historyHeat.has(key) ? `history-heat-${historyHeat.get(key)}` : ''} ${!preview && preferences.correctedHighlight && correctedKeys.includes(key) ? 'corrected-word' : ''} ${!preview && hintedKeys.has(key) && !followedKeys.has(key) ? 'hinted-word' : ''} ${!preview && tashkeelKeys.has(key) ? 'tashkeel-word' : ''}`} key={key} onClick={preview ? undefined : () => setContextVerse({ chapterId: word.chapterId, verseId: word.verseId, position: word.position })}>{tajweedWords ? tajweedNode(tajweedWords, key, word.text) : word.text}{' '}</span>;
    });
  }

  function renderPageSurface(prepared?: PreparedReaderPage, neighbor?: 'previous' | 'next') {
    const preview = !!neighbor;
    const surfaceRef = neighbor === 'previous' ? previousPageRef : neighbor === 'next' ? nextPageRef : pageSurfaceRef;
    const surfacePageData = prepared?.page ?? mushafPage;
    const surfacePageNumber = surfacePageData?.pageNumber ?? pageNumber;
    // A page glyph is one shape per word and cannot be coloured by rule, so
    // tajweed colours draw the Book page with Uthmani text instead.
    const colorFont = mushafScript.id === TAJWEED_FONT_SCRIPT;
    const tajweedText = preferences.tajweedColors && !!tajweedWords && !colorFont;
    const surfaceFontFamily = tajweedText && mushafScript.kind !== 'text' ? null : prepared ? prepared.fontFamily : mushafFontFamily;
    const surfaceReadingVerses = prepared ? prepared.verses : readingVerses;
    const surfaceLines = preview ? groupMushafLines(surfacePageData) : wordsByLine;
    const surfaceSpecialLines = preview ? new Map((surfacePageData?.specialLines ?? []).map((line) => [line.lineNumber, line])) : specialLines;
    const surfaceIndexes = preview ? new Map<number, number>() : globalWordIndexes;
    // Short pages (e.g. 1 and 2) render only their real lines, top-aligned at a
    // width-fitted size instead of stretching eight lines across fifteen rows.
    const surfaceLastLine = Math.max(0, ...surfaceLines.keys(), ...surfaceSpecialLines.keys());
    const surfaceLineRows = Math.min(15, Math.max(1, surfaceLastLine));
    const shortPage = surfaceLineRows < 15;
    return (
preferences.readingLayout === 'Book' ? <div ref={surfaceRef} data-neighbor={neighbor} data-reader-page={surfacePageNumber} aria-hidden={preview || undefined} inert={preview} className={preview ? "mushaf-frame reader-neighbor" : "mushaf-frame"}>
          <div
            className={`quran-lines ${colorFont ? 'tajweed-font' : ''} ${shortPage ? 'quran-lines-short' : ''} ${hiddenLive ? 'verses-hidden' : ''} ${!preview && contextVerse ? 'verse-picked' : ''} ${surfaceFontFamily ? 'qcf-ready' : tajweedText && mushafScript.kind !== 'text' ? 'tajweed-book' : 'qcf-pending'}`}
            dir="rtl"
            key={surfacePageNumber}
            data-page={surfacePageNumber}
            style={{ '--qcf-page-font': mushafScript.kind === 'text' ? mushafFontStack(mushafScript, surfacePageNumber) : surfaceFontFamily ? `"${surfaceFontFamily}"` : 'var(--font-quran)', ...(shortPage ? { gridTemplateRows: `repeat(${surfaceLineRows}, auto)` } : {}) } as React.CSSProperties}
          >
            {Array.from({ length: surfaceLineRows }, (_, index) => index + 1).map((lineNumber) => {
              const specialLine = surfaceSpecialLines.get(lineNumber);
              if (specialLine?.kind === 'surah-header') {
                return <div className="mushaf-line mushaf-surah-header" data-line={lineNumber} key={`special-${lineNumber}`}><div className="surah-cartouche"><SurahOrnament /><b className="surah-glyph" role="img" aria-label={`سُورَةُ ${chapters[specialLine.chapterId - 1]?.name ?? ''}`}>{`surah${String(specialLine.chapterId).padStart(3, '0')} surah-icon`}</b><SurahOrnament /></div></div>;
              }
              if (specialLine?.kind === 'basmala') {
                return <div className="mushaf-line mushaf-basmala" data-line={lineNumber} key={`special-${lineNumber}`}><span className="basmala-calligraphy" role="img" aria-label="بسم الله الرحمن الرحيم" /></div>;
              }
              const lineWords = surfaceLines.get(lineNumber) ?? [];
              const centeredLine = shouldCenterMushafLine(mushafScript, surfacePageData, surfacePageNumber, lineNumber);
              return <div className={`mushaf-line mushaf-text-line ${centeredLine ? 'centered-line' : ''} ${lineWords.length === 0 ? 'empty-line' : ''}`} id={preview ? undefined : `Page${surfacePageNumber}-Line${lineNumber}`} data-line={lineNumber} key={lineNumber} aria-label={lineWords.length > 0 ? `Quran page ${surfacePageNumber}, line ${lineNumber}` : undefined} aria-hidden={lineWords.length === 0 ? true : undefined}>
                {lineWords.map((word) => {
                  const reference = { chapterId: word.chapterId, verseId: word.verseId };
                  const globalIndex = surfaceIndexes.get(word.id);
                  const isEndMarker = word.charType === 'end';
                  const active = !preview && globalIndex === highlightGlobalWord;
                  const currentAyah = !preview && activeReference?.chapterId === word.chapterId && activeReference.verseId === word.verseId;
                  const tentative = !preview && word.charType === 'word' && tentativeKeys.has(referenceWordKey(word));
                  const waiting = !preview && word.charType === 'word' && referenceWordKey(word) === waitingWordKey;
                  const revealed = isEndMarker || !hiddenLive || (!preview && globalIndex !== undefined && (waiting || ((tentative || recitationPreviewKeys.has(referenceWordKey(word)) || followedKeys.has(referenceWordKey(word))) && !letterHold.has(referenceWordKey(word))) || listeningRevealedKeys.has(referenceWordKey(word)) || hintedKeys.has(referenceWordKey(word))));
                  const listening = !preview && word.charType === 'word' && referenceWordKey(word) === listeningWordKey;
                  const similar = false;
                  const renderedText = surfaceFontFamily && word.code != null ? word.code : isEndMarker && !tajweedText ? `۝${word.text}` : word.text;
                  const wordKey = word.charType === 'word' ? referenceWordKey(word) : null;
                  // eslint-disable-next-line react-hooks/refs -- click handler: ref access stays inside event context
                  // While not reciting, a tap on a verse opens its meaning and actions.
                  const openVerse = recitation === 'idle' && !preview && revealed && !hiddenLive && wordKey ? () => setContextVerse({ ...reference, position: Number(wordKey.split(':')[2]) || undefined }) : undefined;
                  const clickWord = isEndMarker ? () => setContextVerse(reference) : waiting && wordKey ? () => { playWordAudio(wordKey); } : openVerse;
                  return <span
                    style={word.fontPage && surfaceFontFamily ? { fontFamily: `"${mushafScript.fontFamilyPrefix}${word.fontPage}"` } : undefined}
                    className={`mushaf-token ${word.charType === 'word' ? 'quran-word' : 'mushaf-sign'} ${isEndMarker ? 'ayah-marker' : ''} ${active ? 'active-word' : ''} ${waiting ? 'waiting-word' : ''} ${tentative ? 'tentative-word' : ''} ${listening ? 'listening-word' : ''} ${currentAyah ? 'current-ayah' : ''} ${!preview && contextVerse?.chapterId === word.chapterId && contextVerse.verseId === word.verseId ? 'picked' : ''} ${similar ? 'similar-word' : ''} ${revealed ? '' : 'hidden-word'} ${isEndMarker && hiddenLive && preferences.hideMarkers ? 'hidden-marker' : ''} ${!preview && preferences.detectMistakes && (reviewKeys.has(referenceWordKey(word)) || historyHeat.has(referenceWordKey(word))) ? 'review-word' : ''} ${!preview && revealed && preferences.detectMistakes && historyHeat.has(referenceWordKey(word)) ? `history-heat-${historyHeat.get(referenceWordKey(word))}` : ''} ${!preview && preferences.correctedHighlight && correctedKeys.includes(referenceWordKey(word)) ? 'corrected-word' : ''} ${!preview && hintedKeys.has(referenceWordKey(word)) && !followedKeys.has(referenceWordKey(word)) ? 'hinted-word' : ''} ${!preview && tashkeelKeys.has(referenceWordKey(word)) ? 'tashkeel-word' : ''}`}
                    lang={isEndMarker ? undefined : 'ar'}
                    aria-hidden={!isEndMarker && !revealed || undefined}
                    data-recitation-waiting={waiting || undefined}
                    data-word-id={word.id}
                    data-word-key={word.charType === 'word' ? referenceWordKey(word) : undefined}
                    data-recitation-evidence={preview || word.charType !== 'word' ? undefined : tentative ? 'tentative' : followedKeys.has(referenceWordKey(word)) ? 'confirmed' : hintedKeys.has(referenceWordKey(word)) ? 'hint' : listeningRevealedKeys.has(referenceWordKey(word)) ? 'listening' : recitationPreviewKeys.has(referenceWordKey(word)) ? 'unconfirmed' : undefined}
                    data-verse={referenceKey(reference)}
                    data-listening-word={listening || undefined}
                    data-char-type={word.charType}
                    key={word.id}
                    role={isEndMarker ? 'button' : undefined}
                    tabIndex={isEndMarker ? 0 : undefined}
                    aria-label={isEndMarker ? `${chapters[word.chapterId - 1]?.transliteration} verse ${word.verseId}. Open verse actions` : undefined}
                    onClick={clickWord}
                    onPointerDown={beginLongPress}
                    onPointerUp={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onContextMenu={(event) => event.preventDefault()}
                    onKeyDown={isEndMarker ? (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setContextVerse(reference); } } : undefined}
                  ><span aria-hidden="true">{!isEndMarker && !(surfaceFontFamily && word.code != null) && tajweedWords ? tajweedNode(tajweedWords, referenceWordKey(word), word.text) : renderedText}</span>{!isEndMarker && revealed ? <span className="reader-accessible-word">{word.text}</span> : null}</span>;
                })}
              </div>;
            })}
          </div>
          {preview ? null : <GlassBubble surfaceRef={pageSurfaceRef} live={recitation !== 'idle' || listeningWordKey !== null} />}
        </div> : <div ref={surfaceRef} data-neighbor={neighbor} data-reader-page={surfacePageNumber} aria-hidden={preview || undefined} inert={preview} className={preview ? "flow-reading reader-neighbor" : "flow-reading"} style={mushafScript.kind === 'text' ? { '--font-quran': mushafFontStack(mushafScript, surfacePageNumber) } as React.CSSProperties : undefined}>{preview ? null : <GlassBubble surfaceRef={pageSurfaceRef} live={recitation !== 'idle' || listeningWordKey !== null} />}<div className="reading-size-control"><span className="overline">{preferences.readingLayout === 'Quran Text' ? 'Quran Text' : activeTranslationName}</span><div className="chip-group"><button className="icon-btn" type="button" aria-label="Decrease Quran text size" disabled={textSize <= 22} onClick={() => setTextSize((value) => Math.max(22, value - 2))}>A−</button><button className="icon-btn" type="button" aria-label="Increase Quran text size" disabled={textSize >= 44} onClick={() => setTextSize((value) => Math.min(44, value + 2))}>A+</button></div></div>{surfaceReadingVerses.filter((verse) => surfacePageData?.words.some((word) => word.chapterId === verse.chapterId && word.verseId === verse.verseId)).map((verse) => <article className="reading-verse" key={referenceKey(verse)}><button className="reading-verse-reference" type="button" onClick={() => setContextVerse(verse)}>{referenceKey(verse)}<Bookmark aria-hidden="true" size={14} fill={bookmarks.some((item) => item.chapterId === verse.chapterId && item.verseId === verse.verseId) ? 'currentColor' : 'none'} /></button><p className={hiddenLive ? 'flow-arabic hidden-flow' : 'flow-arabic'} dir="rtl" style={{ '--reading-text-size': `${textSize}px` } as React.CSSProperties}>{renderFlowArabic(verse, preview, surfacePageData)}</p>{preferences.readingLayout === 'Translation / Transliteration' ? <>{preferences.wordTranslationId && wordGlossPage?.id === preferences.wordTranslationId && wordGlossPage.chapters[verse.chapterId] ? <p className="verse-word-glosses" dir="rtl" lang="ar">{(surfacePageData?.words ?? []).filter((word) => word.chapterId === verse.chapterId && word.verseId === verse.verseId && word.charType === 'word').sort((a, b) => a.position - b.position).map((word) => <span className="word-gloss" key={word.id}><b>{word.text}</b><small dir="auto">{wordGloss(wordGlossPage.chapters[verse.chapterId], verse.verseId, word.position) ?? ''}</small></span>)}</p> : null}{!hiddenLive ? <p className="verse-transliteration">{verse.transliteration}</p> : null}<p className="verse-translation">{verse.translation}</p></> : null}</article>)}</div>
    );
  }

  if (view === 'search') return (
    <main ref={readerRef} className="reader-page search-page" tabIndex={-1}>
      <header><button type="button" onClick={() => { void stopRecitation().then(() => setView('reader')); }} aria-label="Back to Quran"><ChevronLeft aria-hidden="true" size={28} /></button><h1>Search</h1></header>
      <section className="search-results" aria-label="Quran search results">{searchResults.map((result) => <button type="button" key={`${result.id}-${'targetVerse' in result ? result.targetVerse ?? '' : ''}-${'targetPage' in result ? result.targetPage ?? '' : ''}`} onClick={() => openSearchResult(result)}><span>{result.id}</span><span><b>{result.transliteration}</b><small>{'targetPage' in result && result.targetPage ? `Page ${result.targetPage}` : 'targetVerse' in result && result.targetVerse ? `${result.id}:${result.targetVerse}` : `${result.translation} · ${result.total_verses} verses`}</small></span><strong className="surah-glyph" role="img" aria-label={result.name}>{`surah${String(result.id).padStart(3, '0')}`}</strong><ChevronRight aria-hidden="true" size={16} /></button>)}<QuranSearchPanel query={query} onSelect={changeReference} /></section>
      {voiceSearch ? <div className="voice-search-message" role="status"><Mic aria-hidden="true" size={42} /><h2>Recite a few words</h2><p>I will look for them in the Quran. Your voice stays on this device.</p><button type="button" onClick={() => { void stopVoiceSearch(); }}>Stop voice search</button></div> : null}
      <form className="search-dock" onSubmit={(event) => { event.preventDefault(); if (searchResults[0]) openSearchResult(searchResults[0]); }}><label><Search aria-hidden="true" size={26} /><input ref={searchInputRef} aria-label="Search by chapter, verse, Arabic words, or English meaning" autoFocus enterKeyHint="search" autoComplete="off" value={query} onChange={(event) => { if (voiceSearchRef.current) void stopVoiceSearch(); setQuery(event.target.value); }} placeholder="Surah, 1:4 or words" />{query ? <button type="button" aria-label="Clear search" onClick={() => { if (voiceSearchRef.current) void stopVoiceSearch(); setQuery(''); searchInputRef.current?.focus(); }}><X aria-hidden="true" size={17} /></button> : null}</label><button type="button" aria-label="Voice search" onClick={() => { searchInputRef.current?.blur(); if (voiceSearch) void stopVoiceSearch(); else void startVoiceSearch(); }}><Mic aria-hidden="true" size={24} /></button></form>
      {toast ? <Toast>{toast}</Toast> : null}
      {voicePackOpen ? <VoicePackSheet desktopMode={voice.desktopMode} desktopAvailable={voice.desktopAvailable} onDesktop={voice.useDesktopEngine} onBrowser={voice.useBrowserEngine} status={voice.status} progress={voice.progress} error={voice.error} cacheWarning={voice.cacheWarning} transcript={voice.transcript} savedPack={voice.savedPack} packUpdate={voice.packUpdate} onLoad={voice.load} onStart={() => { void startVoiceSearch(); }} onSample={() => { setView('reader'); setVoicePackOpen(false); void trySample(); }} onStop={() => { void stopVoiceSearch(); }} onCancel={() => { void stopVoiceSearch(); voice.cancel(); }} onRemove={voice.removePack} onClose={() => setVoicePackOpen(false)} diagnostics={voice.diagnostics} diagnosticsEnabled={preferences.voiceDiagnostics} /> : null}
    </main>
  );

  return (
    <main ref={readerRef} className={`reader-page ${recitation === 'live' ? 'reciting' : ''}`} tabIndex={-1}>
      <header className="reader-header">
        <button className="icon-btn reader-home" type="button" onClick={() => { void stopRecitation(); onBack(); }} aria-label="Home"><Home aria-hidden="true" size={22} /></button>
        <button className="icon-btn reader-menu" type="button" onClick={() => setOverlay('navigation')} aria-label="Open Quran navigation"><Menu aria-hidden="true" size={22} /></button>
        <div className="reader-location-chip">
          <button className="reader-location" type="button" onClick={() => setOverlay('navigation')}>
            <span><b>{chapterMeta.transliteration}</b><small>Page {pageNumber}<span className="sep">·</span>Juz {ayahMeta.juz}<span className="reader-location-hizb"><span className="sep">·</span>Hizb {ayahMeta.hizbId}</span><span className="reader-location-verse"><span className="sep">·</span>{displayReference.chapterId}:{displayReference.verseId}</span></small></span>
            <ChevronDown className="reader-location-more" aria-hidden="true" size={18} />
          </button>
          <button className="reader-bookmark" type="button" onClick={() => toggleBookmark(displayReference)} aria-label={bookmarks.some((item) => item.chapterId === displayReference.chapterId && item.verseId === displayReference.verseId) ? 'Remove bookmark' : 'Bookmark verse'}><Bookmark aria-hidden="true" size={18} fill={bookmarks.some((item) => item.chapterId === displayReference.chapterId && item.verseId === displayReference.verseId) ? 'currentColor' : 'none'} />
          </button>
        </div>
        <button className="icon-btn" type="button" onClick={() => { if (recitation !== 'idle') stopRecitation(); setView('search'); }} aria-label="Search Quran"><Search aria-hidden="true" size={22} /></button>
        <button className="icon-btn" type="button" aria-label="Listen and practise" title="Listen and practise" onClick={() => { void openPractice(); }}><Brain aria-hidden="true" size={22} /></button>
        <button className="icon-btn" type="button" onClick={() => { stopRecitation(); onSettings(); }} aria-label="Reader settings"><Settings aria-hidden="true" size={22} /></button>
      </header>
      <section ref={mushafViewportRef} className={`mushaf-viewport layout-${preferences.readingLayout.toLowerCase().replaceAll(' ', '-').replace('/', '')}`} aria-label="Quran pages. Swipe right for the next page, or left for the previous page. Use the left arrow key for the next page, or the right arrow key for the previous page." aria-busy={pageLoading} {...pageSwipeHandlers}>
        <div className="reader-page-window">
          {renderPageSurface()}
          {adjacentPages[pageNumber - 1]?.layout === preferences.readingLayout && adjacentPages[pageNumber - 1]?.translationId === preferences.translationId ? renderPageSurface(adjacentPages[pageNumber - 1], 'previous') : null}
          {adjacentPages[pageNumber + 1]?.layout === preferences.readingLayout && adjacentPages[pageNumber + 1]?.translationId === preferences.translationId ? renderPageSurface(adjacentPages[pageNumber + 1], 'next') : null}
        </div>
        {pageError ? <button className="reader-page-error" type="button" onClick={() => {
          const retry = locationPageRetryRef.current;
          if (retry && retry.sessionId === journalRef.current.getSnapshot()?.id) showStartingPage(retry.wordKey);
          else void loadPage(pageError);
        }}>This page could not be loaded. Tap to try again.</button> : !mushafPage || pageLoading ? <span className="reader-page-loading" role="status">Loading page…</span> : null}
      </section>
      {findingStart && recitation === 'live' ? <div className="reader-word-hold reader-finding-start" role="status" aria-live="polite" aria-atomic="true"><span><b>Finding your place…</b><small>{findingStart === 'ambiguous' ? 'These words appear in more than one place. Keep reciting a little more.' : findingStart === 'not-found' ? 'I could not find a clear match. Pause, then recite a few words again.' : 'Recite a few words. I will open the matching page when the phrase is clear.'}</small></span></div> : null}
      {recitation === 'live' && waitingWordKey && !alignment?.continuesPastIssues ? <div className="reader-hold-bar" role="status" aria-live="polite"><span><b>Say the highlighted word again</b><small>Nothing after it counts until you do.</small></span><button type="button" onClick={skipHeldWord}><SkipForward aria-hidden="true" size={16} /> Skip word</button></div> : null}
      {jumpPrompt && recitation === 'live' ? (() => {
        const [chapter, verse] = jumpPrompt.heardKey.split(':').map(Number);
        const ahead = jumpPrompt.start - jumpPrompt.here;
        return <div className="reader-hold-bar reader-jump-prompt" role="alertdialog" aria-live="assertive" aria-label="Move to a different place?">
          <span><b>Move to {chapters[chapter - 1]?.transliteration} {chapter}:{verse}?</b><small>{ahead > 0 && ahead <= 300 ? `It sounds like you started here, ${ahead} word${ahead === 1 ? '' : 's'} ahead of your place.` : ahead <= 0 && ahead >= -300 ? 'It sounds like you started here, before your place.' : 'It sounds like you started here, somewhere else in the Quran.'}</small></span>
          <span className="reader-jump-actions"><button type="button" onClick={stayHere}>Stay</button><button className="primary" type="button" onClick={() => { void moveTo(jumpPrompt.resumeKey, wordKeyAt(jumpPrompt.here), jumpPrompt); }}>Move here</button></span>
        </div>;
      })() : null}
      {movedNotice && recitation === 'live' ? (() => {
        const [chapter, verse] = movedNotice.heardKey.split(':').map(Number);
        return <div className="reader-hold-bar reader-jump-prompt" role="status" aria-live="polite">
          <span><b>Moved to {chapters[chapter - 1]?.transliteration} {chapter}:{verse}</b><small>You started reciting here. Your earlier place is saved.</small></span>
          <span className="reader-jump-actions"><button type="button" onClick={() => { void moveBack(); }}>Go back</button></span>
        </div>;
      })() : null}
      {practiceRange ? <div className={`reader-practice-strip ${practiceComplete ? 'complete' : ''}`} role="status"><span><b>{practiceComplete ? 'You finished this part!' : testMode ? 'Memory test' : 'From memory'}</b><small>{practiceRange.chapterId}:{practiceRange.firstVerse}{practiceRange.lastVerse !== practiceRange.firstVerse ? `–${practiceRange.lastVerse}` : ''} · {hintedWordKeys.length} {hintedWordKeys.length === 1 ? 'word' : 'words'} peeked at</small></span><button type="button" onClick={() => { void preparePractice(practiceRange, testMode); }}>Try again</button><button type="button" onClick={() => { void openPractice(); }}>Change</button><button type="button" aria-label="End practice range" onClick={() => { void stopRecitation().then(() => { practiceRangeRef.current = null; setPracticeRange(null); setTestMode(false); setPracticeComplete(false); }); }}><X aria-hidden="true" size={16} /></button></div> : null}
      <span className="reader-page-announcement" role="status" aria-live="polite" aria-atomic="true">Page {pageNumber} of {mushafScript.pages}. {chapterMeta.transliteration}.</span>
      <section className={toolsOpen ? 'reader-deck tools-open' : 'reader-deck'}>
        <div className="reader-deck-main">
        <div className="reader-metrics"><span className="voice-word-count" title="Words followed so far: those held steady while you speak count at once, and are saved when the phrase ends. This is not a pronunciation score."><Mic aria-hidden="true" size={16} /><b>{followedKeys.size} {followedKeys.size === 1 ? 'word' : 'words'}</b></span><VerseWave words={verseWaveWords} />{recitation !== 'idle' ? <span className={`recitation-timer ${recitation}`}><i />{formatTimer(elapsed)}<small>ON DEVICE</small></span> : null}</div>
        <div className="reader-actions">
          <button type="button" onClick={() => setOverlay('layout')} aria-label="Mushaf layout"><BookOpen aria-hidden="true" size={23} /><span className="action-label" aria-hidden="true">Layout</span></button>
          <div className={`hidden-verse-controls ${hiddenLive ? 'enabled' : ''}`}><button type="button" aria-pressed={hiddenLive} onClick={() => { void toggleHiddenVerses(); }} aria-label="Toggle hidden verses"><EyeOff aria-hidden="true" size={23} /><span className="action-label" aria-hidden="true">Hide</span></button>{hiddenLive ? <><button type="button" disabled={!nextHint.length} onClick={revealNextWord} aria-label="Reveal next word"><ChevronLeft aria-hidden="true" size={24} /><span className="action-label" aria-hidden="true">Word</span></button><button type="button" disabled={!nextHint.length} onClick={revealNextVerse} aria-label="Reveal next verse"><ChevronsLeft aria-hidden="true" size={24} /><span className="action-label" aria-hidden="true">Verse</span></button></> : null}</div>
          <button className={`mistakes-pill ${preferences.mistakeHistory ? 'active' : ''}`} type="button" aria-pressed={preferences.mistakeHistory} onClick={() => { const next = !preferences.mistakeHistory; updatePreferences({ mistakeHistory: next }); flash(`Highlight Mistakes: ${next ? 'Enabled' : 'Disabled'}`); }} aria-label="Mistake history"><Highlighter aria-hidden="true" size={23} /><span className="action-label" aria-hidden="true">Mistakes</span></button>
          <button className={preferences.similarPhrases ? 'active' : ''} type="button" aria-pressed={preferences.similarPhrases} onClick={() => { void stopRecitation().then(() => updatePreferences({ similarPhrases: !preferences.similarPhrases })); }} aria-label="Similar phrases"><Layers3 aria-hidden="true" size={23} /><span className="action-label" aria-hidden="true">Similar</span></button>
        </div>
        </div>
        <button ref={micButtonRef} className={`mic-control ${recitation !== 'idle' ? 'recording' : ''}`} type="button" disabled={voice.status === 'stopping' || pageLoading && recitation === 'idle' || !sessionsReady} onClick={() => { if (recitation === 'idle') { if (preferences.askRecitationMode) setModeChooserOpen(true); else void startRecitation(); } else void stopRecitation(); }} aria-label={recitation === 'idle' ? 'Start recitation' : 'Stop recitation'}>{recitation === 'connecting' ? <span className="mic-spinner" /> : recitation === 'live' ? <Square aria-hidden="true" size={36} fill="currentColor" strokeWidth={0} /> : <Mic aria-hidden="true" size={40} />}</button>
        <button className="reader-tools-toggle" type="button" aria-label="Reading tools" aria-expanded={toolsOpen} onClick={() => setToolsOpen((open) => !open)}><ChevronUp aria-hidden="true" size={20} /></button>
        {currentSession || storageError ? <div className={`reader-session-strip ${!sessionSaved || storageError ? 'has-error' : ''}`}>
          <button className="reader-session-summary" type="button" onClick={() => setVoicePackOpen(true)} title={storageError ?? (tentativeKeys.size ? 'Highlighted words are being followed live. They can change until the phrase is complete.' : undefined)} aria-label="Session status and voice settings">{!sessionSaved || storageError ? 'Session not saved' : referenceLoading ? 'Preparing Quran words…' : voice.status === 'stopping' ? 'Saving final words…' : waitingWordKey ? 'Waiting for the highlighted word' : currentSession?.kind === 'sample' ? `Sample test · ${tentativeKeys.size ? `${tentativeKeys.size} pending` : currentSession.status === 'active' ? 'Listening' : 'Saved'}` : currentSession?.status === 'active' ? tentativeKeys.size ? `Following live · ${tentativeKeys.size} pending` : 'Listening on this device' : currentSession?.status === 'completed' ? 'Session complete' : `${currentSession?.status === 'interrupted' ? 'Interrupted' : 'Paused'} · ${formatTimer(currentSession?.durationSeconds ?? 0)}`}</button>
          {currentSession && currentSession.segments.length > 0 && recitation === 'idle' && onSessionSaved ? <button className="reader-session-view" type="button" onClick={() => onSessionSaved(currentSession.id)}>View session</button> : null}
          <button className="reader-session-more" type="button" aria-label="Session actions" aria-haspopup="menu" aria-expanded={sessionActionsOpen} onClick={() => setSessionActionsOpen((open) => !open)}><MoreHorizontal aria-hidden="true" size={21} /></button>
          {sessionActionsOpen ? <div className="reader-session-menu" role="menu" aria-label="Session actions">
            {currentSession && !sessionSaved ? <button type="button" role="menuitem" onClick={retrySessionSave}>Retry saving</button> : null}
            <button type="button" role="menuitem" onClick={() => { void startNewSession(); }}>Start new session</button>
            {currentSession && currentSession.status !== 'completed' ? <button type="button" role="menuitem" onClick={() => { void endSession(); }}>End session</button> : null}
            {onReview ? <button type="button" role="menuitem" onClick={() => { setSessionActionsOpen(false); void stopRecitation().then(onReview); }}>Review words</button> : null}
            <button type="button" role="menuitem" onClick={() => { setSessionActionsOpen(false); setVoicePackOpen(true); }}>Voice settings</button>
          </div> : null}
        </div> : <button className={`reader-voice-status ${voice.error ? 'has-error' : ''} ${!voice.error && recitation !== 'live' && !['starting', 'stopping', 'downloading', 'verifying', 'loading', 'ready'].includes(voice.status) ? 'needs-setup' : ''}`} type="button" onClick={() => setVoicePackOpen(true)} aria-label="Manage offline voice recognition">{voice.error ? 'Voice recognition needs attention · Tap to open' : recitation === 'live' ? alignment?.uncertain ? 'Listening · Repeat the phrase to help me follow' : voice.inputKind === 'sample' ? 'Following sample recitation on this device' : 'Listening on this device' : voice.status === 'starting' ? voice.inputKind === 'sample' ? 'Starting the sample…' : 'Opening the microphone…' : voice.status === 'stopping' ? 'Finishing the last phrase…' : voice.status === 'downloading' ? 'Downloading voice pack…' : voice.status === 'verifying' ? 'Checking saved voice pack…' : voice.status === 'loading' ? 'Preparing voice engine…' : voice.status === 'ready' ? 'On-device voice ready' : <><Download aria-hidden="true" size={16} /> Set up offline voice recognition<ChevronRight aria-hidden="true" size={16} /></>}</button>}
      </section>
      {preferences.developerMode && (voice.diagnostics.seconds > 0 || voice.status === 'listening') ? <button className="reader-dev-report" type="button" onClick={() => { const note = window.prompt('What went wrong? (optional note saved inside the report)'); if (note?.trim()) voice.diagnostics.note('tester-note', { text: note.trim() }); voice.diagnostics.note('dev', { action: 'manual-download' }); voice.diagnostics.downloadNow(); }}>Save bug report</button> : null}
      {tajweedQuizOpen && isActive ? <TajweedQuizSheet reference={selectedReference ?? displayReference} onClose={() => setTajweedQuizOpen(false)} /> : null}
      {tajweedDrillSeeds !== null && isActive ? <TajweedDrillSheet reference={selectedReference ?? displayReference} preferences={preferences} seedWordKeys={tajweedDrillSeeds.length ? tajweedDrillSeeds : undefined} onClose={() => setTajweedDrillSeeds(null)} /> : null}
      {modeChooserOpen && isActive ? <RecitationModeSheet preferences={preferences} updatePreferences={updatePreferences} onChoose={() => void startRecitation()} onClose={() => setModeChooserOpen(false)} /> : null}
      {practiceOpen && !tajweedQuizOpen && tajweedDrillSeeds === null && isActive ? <ReaderPracticeSheet reference={selectedReference ?? displayReference} preferences={preferences} updatePreferences={updatePreferences} onPractice={(range, signal) => preparePractice(range, false, signal)} onTest={(range, signal) => preparePractice(range, true, signal)} onListeningWord={showListeningWord} onListeningVerse={showListeningVerse} onTajweedQuiz={() => setTajweedQuizOpen(true)} onTajweedDrill={() => { void (async () => { if (recitation !== 'idle') await stopRecitation(); setTajweedDrillSeeds([]); })(); }} onClose={() => { setPracticeOpen(false); setListeningWordKey(null); setListeningVerseStartKey(null); }} /> : null}
      {preferences.similarPhrases && isActive ? <Sheet className="reader-similar-sheet" onClose={() => updatePreferences({ similarPhrases: false })}><SimilarPhrasesPanel reference={displayReference} onSelect={(chapter, verse) => { updatePreferences({ similarPhrases: false }); changeReference(chapter, verse); }} onClose={() => updatePreferences({ similarPhrases: false })} /></Sheet> : null}
      {voicePackOpen ? <VoicePackSheet desktopMode={voice.desktopMode} desktopAvailable={voice.desktopAvailable} onDesktop={voice.useDesktopEngine} onBrowser={voice.useBrowserEngine} status={voice.status} progress={voice.progress} error={voice.error ?? storageError} cacheWarning={voice.cacheWarning} transcript={voice.transcript} savedPack={voice.savedPack} packUpdate={voice.packUpdate} onLoad={voice.load} onStart={() => { void startRecitation(); }} onSample={() => { void trySample(); }} onStop={() => { void stopRecitation(); }} onCancel={() => { interruptSession(); voice.cancel(); }} onRemove={voice.removePack} onClose={() => setVoicePackOpen(false)} diagnostics={voice.diagnostics} diagnosticsEnabled={preferences.voiceDiagnostics} /> : null}
      {toast ? <Toast>{toast}</Toast> : null}
      {contextVerse && !verseTab ? <VerseQuickCard title={`${chapters[contextVerse.chapterId - 1]?.transliteration ?? 'Quran'} ${contextVerse.chapterId}:${contextVerse.verseId}`} bookmarked={bookmarks.some((item) => item.chapterId === contextVerse.chapterId && item.verseId === contextVerse.verseId)} onBookmark={() => toggleBookmark(contextVerse, true)} onRecite={() => { void selectRecitationVerse(contextVerse); }} onListen={() => { playWordAudio(`${contextVerse.chapterId}:${contextVerse.verseId}:1`, true); }} onOpen={setVerseTab} onClose={() => closeVerse()} /> : null}
      {contextVerse && verseTab ? <VerseSheet initialTab={verseTab} reference={contextVerse} verseCount={chapters[contextVerse.chapterId - 1]?.total_verses ?? contextVerse.verseId} bookmarked={bookmarks.some((item) => item.chapterId === contextVerse.chapterId && item.verseId === contextVerse.verseId)} preferences={preferences} updatePreferences={updatePreferences} onClose={() => { closeVerse(); }} onNavigate={setContextVerse} onPlay={() => { playWordAudio(`${contextVerse.chapterId}:${contextVerse.verseId}:${contextVerse.position ?? 1}`, true); }} onBookmark={() => toggleBookmark(contextVerse, true)} onRecite={() => { void selectRecitationVerse(contextVerse); }} onAboutSurah={() => { setSurahInfoChapter(contextVerse.chapterId); closeVerse(); }} onTopics={() => { setTopicsOpen(true); closeVerse(); }} onSelectVerse={(nextChapter, nextVerse) => { closeVerse(); changeReference(nextChapter, nextVerse); }} notify={flash} /> : null}
      {tafsirVerse ? <TafsirSheet reference={tafsirVerse} preferences={preferences} updatePreferences={updatePreferences} onClose={() => setTafsirVerse(null)} /> : null}
      {surahInfoChapter != null ? <SurahInfoSheet chapterId={surahInfoChapter} onClose={() => setSurahInfoChapter(null)} /> : null}
      {topicsOpen ? <TopicsSheet onClose={() => setTopicsOpen(false)} onOpenVerse={(nextChapter, nextVerse) => { setTopicsOpen(false); changeReference(nextChapter, nextVerse); }} /> : null}
      {overlay === 'navigation' ? <NavigationDrawer chapterId={chapterId} recentReads={recentReads} navTab={navTab} setNavTab={setNavTab} sortOrder={sortOrder} setSortOrder={setSortOrder} sortOpen={sortOpen} setSortOpen={setSortOpen} expandedJuz={expandedJuz} setExpandedJuz={setExpandedJuz} bookmarks={bookmarks} onSelect={changeReference} onPage={(target) => { setDrawerOffset(0); setSortOpen(false); setOverlay(null); setView('reader'); void loadPage(target); }} onHome={() => { stopRecitation(); onBack(); }} onSettings={() => { stopRecitation(); onSettings(); }} onClose={() => { setDrawerOffset(0); setSortOpen(false); setOverlay(null); }} offset={drawerOffset} setOffset={setDrawerOffset} startYRef={drawerStartY} /> : null}
      {overlay === 'layout' ? <LayoutSheet preferences={preferences} updatePreferences={updatePreferences} manifest={mushafManifest} script={mushafScript} translationName={activeTranslationName} onClose={() => setOverlay(null)} /> : null}
    </main>
  );
}

function SurahOrnament() {
  return <svg className="surah-ornament" viewBox="0 0 120 40" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M2 2h116v36H2zM7 5c13 0 17 8 10 14S8 33 20 35c8 0 14-7 9-12S12 21 12 29M7 35c14-2 23-12 16-22S9 9 13 13s17-7 22 0-5 10-8 8M4 20c10-10 22-10 32 0S23 39 15 30M29 3c12 2 11 11 4 13s-6-9 1-8 3 16 15 18c7 0 9-9 3-11s-8 7-3 7M29 37c14-1 16-11 9-13s-5 8 1 7 6-15 18-17M43 3c6 11 23 1 23 10s-9 5-8 1 9-5 11 5M43 37c7-11 23-1 23-10s-9-5-8-1 9 5 11-5M3 6c10 2 8 11 0 14M3 34c10-2 8-11 0-14M77 5c-12 4-12 26 0 30M77 5h19c13 0 22 8 22 15s-9 15-22 15H77"/><ellipse cx="89" cy="20" rx="17" ry="14"/><path d="M70 4 66 1M70 36l-4 3M7 3l5 3M7 37l5-3"/></g></svg>;
}

function NavigationDrawer({ chapterId, recentReads, navTab, setNavTab, sortOrder, setSortOrder, sortOpen, setSortOpen, expandedJuz, setExpandedJuz, bookmarks, onSelect, onPage, onHome, onSettings, onClose, offset, setOffset, startYRef }: { chapterId: number; recentReads: VerseReference[]; navTab: NavTab; setNavTab: (tab: NavTab) => void; sortOrder: 'Ascending' | 'Descending'; setSortOrder: (value: 'Ascending' | 'Descending') => void; sortOpen: boolean; setSortOpen: (value: boolean) => void; expandedJuz: number | null; setExpandedJuz: (value: number | null) => void; bookmarks: VerseReference[]; onSelect: (id: number, verse?: number) => void; onPage: (page: number) => void; onHome: () => void; onSettings: () => void; onClose: () => void; offset: number; setOffset: (value: number) => void; startYRef: React.MutableRefObject<number | null> }) {
  const [shownProgress, setShownProgress] = useState('Memorization');
  // Verses done per chapter for the bar under each row: memorized verses, or verses recited in full.
  const { sessions: progressSessions } = useRecitationSessions();
  const chapterProgress = useMemo(() => {
    const stats = getProgressStats(progressSessions, [], new Date());
    const counts = new Map<number, number>();
    for (const key of shownProgress === 'Memorization' ? stats.memorizedVerseKeys : stats.completedVerseKeys) { const id = Number(key.split(':')[0]); counts.set(id, (counts.get(id) ?? 0) + 1); }
    return counts;
  }, [progressSessions, shownProgress]);
  const [progressOpen, setProgressOpen] = useState(false);
  const [snippets, setSnippets] = useState<Record<string, string>>({});
  const [gotoQuery, setGotoQuery] = useState('');
  const gotoResults = useMemo(() => parseGotoQuery(gotoQuery, chapters), [gotoQuery]);
  function commitGoto(result: GotoResult | undefined) {
    if (!result || result.kind === 'error') return;
    if (result.kind === 'page') onPage(result.page);
    else onSelect(result.chapter.id, result.kind === 'verse' ? result.verse : undefined);
  }

  const dialogRef = useRef<HTMLElement | null>(null);
  useReaderDialogFocus(dialogRef, onClose);
  const listRef = useRef<HTMLDivElement | null>(null);
  const orderedJuz = Array.from({ length: 30 }, (_, index) => index + 1);
  if (sortOrder === 'Descending') orderedJuz.reverse();
  const chapterJuz = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, getAyahMeta(findAyahIdBySurah(surah(chapter.id), ayah(1))).juz])), []);
  const sortedBookmarks = [...bookmarks].sort((a, b) => (sortOrder === 'Ascending' ? 1 : -1) * (a.chapterId - b.chapterId || a.verseId - b.verseId));

  useEffect(() => {
    if (navTab !== 'Parts') return;
    let active = true;
    const references = Array.from({ length: 30 }, (_, index) => getJuzMeta(juz(index + 1)).first);
    if (expandedJuz) references.push(...Array.from({ length: 8 }, (_, index) => getRubAlHizbMeta(rub((expandedJuz - 1) * 8 + index + 1)).first));
    const chapterIds = [...new Set(references.map(([id]) => id))];
    void Promise.all(chapterIds.map((id) => fetchReadingChapter(id))).then((loaded) => {
      if (!active) return;
      const next: Record<string, string> = {};
      references.forEach(([id, verse]) => { const text = loaded.find((chapter) => chapter.id === id)?.verses.find((item) => item.id === verse)?.text; if (text) next[`${id}:${verse}`] = text.split(/\s+/).slice(0, 4).join(' '); });
      setSnippets(next);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [navTab, expandedJuz]);

  const [dragging, setDragging] = useState(false);
  function drawerMove(event: React.PointerEvent) { if (startYRef.current == null) return; setOffset(Math.max(0, event.clientY - startYRef.current)); }
  function drawerEnd(event: React.PointerEvent) { const finalOffset = startYRef.current == null ? offset : Math.max(0, event.clientY - startYRef.current); startYRef.current = null; setDragging(false); if (finalOffset > 100) onClose(); setOffset(0); }
  return <div className="drawer-backdrop navigation-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <section ref={dialogRef} tabIndex={-1} className={`quran-drawer ${dragging ? 'dragging' : ''}`} role="dialog" aria-modal="true" aria-label="Quran navigation" style={{ transform: `translateY(${offset}px)` }} onPointerMove={drawerMove} onPointerUp={drawerEnd} onPointerCancel={drawerEnd}>
      <button className="drawer-grabber" type="button" onClick={onClose} onPointerDown={(event) => { startYRef.current = event.clientY - offset; setDragging(true); event.currentTarget.setPointerCapture(event.pointerId); }} aria-label="Close Quran navigation"><GripHorizontal aria-hidden="true" size={30} /></button>
      <div className="drawer-heading">
        <div className="drawer-topbar">
        <button className="icon-btn" type="button" aria-label="Home" title="Home" onClick={onHome}><Home aria-hidden="true" size={20} /></button>
        <div className="drawer-goto framed-card">
          <Search aria-hidden="true" size={18} />
          <input type="search" dir="auto" aria-label="Go to" autoComplete="off" placeholder="Surah name, 2:255, page 50, juz 3" value={gotoQuery} onChange={(event) => setGotoQuery(event.target.value)} onKeyDown={(event) => {
            if (event.key === 'Escape' && gotoQuery) { event.stopPropagation(); setGotoQuery(''); }
            else if (event.key === 'Enter') { event.preventDefault(); commitGoto(gotoResults[0]); }
          }} />
          {gotoQuery ? <button type="button" aria-label="Clear" onClick={() => setGotoQuery('')}><X aria-hidden="true" size={15} /></button> : null}
        </div>
        <button className="icon-btn" type="button" aria-label="Settings" title="Settings" onClick={onSettings}><Settings aria-hidden="true" size={20} /></button>
        </div>
        {gotoQuery ? <div className="goto-results" role="listbox" aria-label="Go to results">{gotoResults.length ? gotoResults.map((result, index) => {
          if (result.kind === 'error') return <p className="goto-error" role="alert" key="error">{result.message}</p>;
          const first = result.kind === 'page' ? getPageMeta(quranPage(result.page)).first : null;
          const chapter = result.kind === 'page' ? chapters[first![0] - 1] : result.chapter;
          const label = result.kind === 'page' ? `Page ${result.page}` : result.kind === 'verse' ? `${result.chapter.id}:${result.verse}` : String(result.chapter.id);
          const detail = result.kind === 'page' ? `Opens at ${chapter.transliteration} ${first!.join(':')}` : result.kind === 'verse' ? `Verse ${result.chapter.id}:${result.verse} · Page ${findPage(surah(result.chapter.id), ayah(result.verse))}` : `${result.chapter.translation} · ${result.chapter.total_verses} verses`;
          return <button type="button" role="option" aria-selected={index === 0} key={result.kind === 'page' ? `page-${result.page}` : `${chapter.id}-${result.kind === 'verse' ? result.verse : ''}`} onClick={() => commitGoto(result)}><span>{label}</span><span><b>{result.kind === 'page' ? `Page ${result.page}` : chapter.transliteration}</b><small>{detail}</small></span><strong className="surah-glyph" role="img" aria-label={chapter.name}>{`surah${String(chapter.id).padStart(3, '0')}`}</strong><ChevronRight aria-hidden="true" size={16} /></button>;
        }) : <p className="goto-empty">No matches</p>}</div>
          : <div className="recent-reads" aria-label="Recently read">{recentReads.slice(0, 3).map((item) => <button className={chapterId === item.chapterId ? 'active' : ''} type="button" key={referenceKey(item)} onClick={() => onSelect(item.chapterId, item.verseId)}><b>{chapters[item.chapterId - 1].transliteration}</b><small>{referenceKey(item)}</small></button>)}</div>}
        <div className="drawer-tabs" role="tablist" aria-label="Quran navigation sections">{(['Chapters', 'Parts', 'Bookmarks'] as NavTab[]).map((tab) => <button className={navTab === tab ? 'active' : ''} type="button" role="tab" aria-selected={navTab === tab} key={tab} onClick={() => { setNavTab(tab); setSortOpen(false); setProgressOpen(false); listRef.current?.scrollTo(0, 0); }}>{tab === 'Bookmarks' ? <Bookmark aria-hidden="true" size={18} fill="currentColor" /> : null}{tab}</button>)}</div>
        <div className={`drawer-filters ${navTab === 'Bookmarks' ? 'bookmarks-filters' : ''}`}>
          <div className="drawer-filter"><ArrowDownUp aria-hidden="true" size={21} /><div><button type="button" aria-haspopup="menu" aria-expanded={sortOpen} onClick={() => { setSortOpen(!sortOpen); setProgressOpen(false); }}>{navTab === 'Bookmarks' ? 'Quran order' : 'Sort'}: {sortOrder}</button></div>{sortOpen ? <div className="sort-menu" role="menu">{(['Ascending', 'Descending'] as const).map((value) => <button type="button" role="menuitemradio" aria-checked={sortOrder === value} key={value} onClick={() => { setSortOrder(value); setSortOpen(false); listRef.current?.scrollTo(0, 0); }}>{sortOrder === value ? <Check aria-hidden="true" size={16} /> : <span />}{value}</button>)}</div> : null}</div>
          {navTab !== 'Bookmarks' ? <div className="drawer-filter"><Brain aria-hidden="true" size={23} /><div><button type="button" aria-haspopup="menu" aria-expanded={progressOpen} onClick={() => { setProgressOpen(!progressOpen); setSortOpen(false); }}>Progress: {shownProgress}</button></div>{progressOpen ? <div className="sort-menu" role="menu">{['Memorization', 'Completion'].map((value) => <button type="button" key={value} role="menuitemradio" aria-checked={shownProgress === value} onClick={() => { setShownProgress(value); setProgressOpen(false); }}>{shownProgress === value ? <Check aria-hidden="true" size={16} /> : <span />}{value}</button>)}</div> : null}</div> : null}
        </div>
      </div>
      <div className={`drawer-list-area ${navTab === 'Bookmarks' ? 'bookmarks-area' : ''}`}>
        <div className="drawer-scroll" ref={listRef}>
          {navTab === 'Chapters' ? <div className="drawer-chapters" role="tabpanel">{orderedJuz.map((juzNumber) => { const items = chapters.filter((item) => chapterJuz.get(item.id) === juzNumber); if (!items.length) return null; if (sortOrder === 'Descending') items.reverse(); return <section key={juzNumber} id={`juz-${juzNumber}`}><h3>Juz {juzNumber}</h3>{items.map((item) => <button className={item.id === chapterId ? 'current' : ''} type="button" key={item.id} onClick={() => onSelect(item.id)}><span>{item.id}</span><span><b>{item.transliteration}</b><small>{item.total_verses} verses · {item.type === 'meccan' ? 'Meccan' : 'Medinan'}</small></span><strong className="surah-glyph" aria-label={item.name} role="img">{`surah${String(item.id).padStart(3, '0')}`}</strong>{chapterProgress.get(item.id) ? <span className="drawer-chapter-progress" role="progressbar" aria-label={`${shownProgress}: ${chapterProgress.get(item.id) ?? 0} of ${item.total_verses} verses`} aria-valuemin={0} aria-valuemax={item.total_verses} aria-valuenow={Math.min(item.total_verses, chapterProgress.get(item.id) ?? 0)}><i style={{ width: `${Math.min(100, ((chapterProgress.get(item.id) ?? 0) / item.total_verses) * 100)}%` }} /></span> : null}</button>)}</section>; })}</div> : null}
          {navTab === 'Parts' ? <div className="parts-list" role="tabpanel">{orderedJuz.map((juzNumber) => { const meta = getJuzMeta(juz(juzNumber)); return <section key={juzNumber} id={`part-${juzNumber}`}><button type="button" aria-expanded={expandedJuz === juzNumber} onClick={() => setExpandedJuz(expandedJuz === juzNumber ? null : juzNumber)}><span><b>Juz {juzNumber}</b><small>{chapters[meta.first[0] - 1].transliteration} - {meta.first[0]}:{meta.first[1]}</small></span><strong dir="rtl">{snippets[`${meta.first[0]}:${meta.first[1]}`]}</strong><ChevronDown aria-hidden="true" className={expandedJuz === juzNumber ? 'rotated' : ''} size={21} /></button>{expandedJuz === juzNumber ? <div className="part-subdivisions">{Array.from({ length: 8 }, (_, quarter) => { const quarterMeta = getRubAlHizbMeta(rub((juzNumber - 1) * 8 + quarter + 1)); return <button type="button" key={quarter} onClick={() => onSelect(quarterMeta.first[0], quarterMeta.first[1])}><i>{quarter % 4 === 0 ? (juzNumber - 1) * 2 + quarter / 4 + 1 : ''}</i><span>{chapters[quarterMeta.first[0] - 1].transliteration} - {quarterMeta.first[0]}:{quarterMeta.first[1]}</span><strong dir="rtl">{snippets[`${quarterMeta.first[0]}:${quarterMeta.first[1]}`]}</strong></button>; })}</div> : null}</section>; })}</div> : null}
          {navTab === 'Bookmarks' ? sortedBookmarks.length ? <div className="bookmark-list" role="tabpanel">{sortedBookmarks.map((item) => <button type="button" key={referenceKey(item)} onClick={() => onSelect(item.chapterId, item.verseId)}><Bookmark aria-hidden="true" size={22} /><span><b>{chapters[item.chapterId - 1].transliteration}</b><small>{referenceKey(item)} · Page {findPage(surah(item.chapterId), ayah(item.verseId))}</small></span><ChevronRight aria-hidden="true" size={22} /></button>)}</div> : <div className="bookmarks-empty" role="tabpanel"><p>You have no bookmarks. To create one, long press on an ayah and then tap the bookmark button.</p></div> : null}
        </div>
      </div>
    </section>
  </div>;
}

function LayoutSheet({ preferences, updatePreferences, manifest, script, translationName, onClose }: { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void; manifest: MushafManifest; script: MushafScript; translationName: string; onClose: () => void }) {
  const [fontDetails, setFontDetails] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [wordTranslationCatalog, setWordTranslationCatalog] = useState<WordTranslationCatalog | null>(null);
  useEffect(() => {
    let active = true;
    void fetchWordTranslationCatalog().then((catalog) => { if (active) setWordTranslationCatalog(catalog); });
    return () => { active = false; };
  }, []);
  const wordTranslations = wordTranslationCatalog?.wordTranslations ?? [];
  const dialogRef = useRef<HTMLElement | null>(null);
  useReaderDialogFocus(dialogRef, onClose);
  return <div className="drawer-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}><section ref={dialogRef} tabIndex={-1} className="layout-sheet" role="dialog" aria-modal="true" aria-labelledby="layout-sheet-title"><button className="sheet-close" type="button" onClick={onClose} aria-label="Close Mushaf layout"><X aria-hidden="true" size={28} /></button><h1 id="layout-sheet-title">Mushaf Layout</h1>{manifest.scripts.some((item) => item.id === TAJWEED_FONT_SCRIPT) ? <PreferenceRowLike title="Tajweed Quran" value={script.id === TAJWEED_FONT_SCRIPT} onChange={(value) => updatePreferences({ mushafScript: value ? TAJWEED_FONT_SCRIPT : manifest.default })} /> : null}<small>READING LAYOUT</small><p>Select how you wish to read the Quran.</p><div className="layout-options" role="radiogroup" aria-label="Reading layout">{(['Book', 'Quran Text', 'Translation / Transliteration'] as const).map((item, index) => <button className={preferences.readingLayout === item ? 'selected' : ''} type="button" role="radio" aria-checked={preferences.readingLayout === item} key={item} onClick={() => updatePreferences({ readingLayout: item })}>{index === 0 ? <BookOpen aria-hidden="true" size={26} /> : index === 1 ? <Text aria-hidden="true" size={26} /> : <Languages aria-hidden="true" size={26} />}<span><b>{item}</b><small>{index === 0 ? script.name : index === 1 ? 'Resizable Quran Text' : translationName}</small></span><i /></button>)}</div><small>SCRIPT</small><div className="layout-options" role="radiogroup" aria-label="Mushaf script">{manifest.scripts.map((item) => <button className={script.id === item.id ? 'selected' : ''} type="button" role="radio" aria-checked={script.id === item.id} key={item.id} onClick={() => updatePreferences({ mushafScript: item.id })}><BookOpen aria-hidden="true" size={26} /><span><b>{item.name}</b><small>{item.pages} pages · {item.linesPerPage} lines{item.edition ? ` · ${item.edition}` : ''}</small></span><i /></button>)}</div>{wordTranslations.length ? <><small>WORD BY WORD</small><div className="layout-options" role="radiogroup" aria-label="Word by word translation"><button className={!preferences.wordTranslationId ? 'selected' : ''} type="button" role="radio" aria-checked={!preferences.wordTranslationId} onClick={() => updatePreferences({ wordTranslationId: '' })}><Languages aria-hidden="true" size={26} /><span><b>Off</b></span><i /></button>{wordTranslations.map((item) => <button className={preferences.wordTranslationId === item.id ? 'selected' : ''} type="button" role="radio" aria-checked={preferences.wordTranslationId === item.id} key={item.id} onClick={() => updatePreferences({ wordTranslationId: item.id })}><Languages aria-hidden="true" size={26} /><span><b>{item.name}</b><small>{item.languageName}</small></span><i /></button>)}</div></> : null}<button className="layout-font-row" type="button" aria-expanded={fontDetails} onClick={() => setFontDetails((value) => !value)}><span><small>MUSHAF LAYOUT AND FONT</small><b>Choose the different Mushaf layouts and fonts.</b></span><ChevronRight aria-hidden="true" size={23} className={fontDetails ? 'rotated' : ''} /></button>{fontDetails ? <div className="layout-font-details"><BookOpen aria-hidden="true" size={24} /><span><b>{script.name}</b><small>Hafs · {script.pages} pages · {script.linesPerPage} lines per page</small></span><Check aria-hidden="true" size={21} /></div> : null}<button className="layout-font-row" type="button" aria-expanded={legendOpen} onClick={() => setLegendOpen((value) => !value)}><span><small>TAJWEED</small><b>Colour the recitation rules in the Quran text.</b></span><ChevronRight aria-hidden="true" size={23} className={legendOpen ? 'rotated' : ''} /></button>{legendOpen ? <div className="layout-font-details tajweed-legend"><PreferenceRowLike title="Show Tajweed colors" value={preferences.tajweedColors} onChange={(value) => updatePreferences({ tajweedColors: value })} />{TAJWEED_LEGEND.map((entry) => <p className="tajweed-legend-row" key={entry.rule}><i className="tajweed-swatch" style={{ background: TAJWEED_COLORS[entry.rule] ?? 'currentColor' }} /><span><b>{entry.name}</b><small>{entry.note}</small></span></p>)}</div> : null}</section></div>;
}

/** Compact switch row for the layout sheet's tajweed legend. */
function PreferenceRowLike({ title, value, onChange }: { title: string; value: boolean; onChange: (value: boolean) => void }) {
  return <label className="preference-inline"><span>{title}</span><input type="checkbox" role="switch" checked={value} onChange={(event) => onChange(event.target.checked)} /></label>;
}

function TafsirSheet({ reference, preferences, updatePreferences, onClose }: { reference: VerseReference; preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void; onClose: () => void }) {
  const [catalog, setCatalog] = useState<TafsirCatalog | null>(null);
  const requestKey = `${preferences.tafsirId}::${reference.chapterId}`;
  const [loaded, setLoaded] = useState<{ key: string; value: { id: string; ayahs: string[] } | 'error' | 'empty' } | null>(null);
  useEffect(() => {
    let active = true;
    void fetchTafsirCatalog().then((value) => { if (active) setCatalog(value); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void fetchTafsirChapter(requestKey)
      .then((data) => { if (active) setLoaded({ key: requestKey, value: data ? { id: data.id, ayahs: data.ayahs } : 'empty' }); })
      .catch(() => { if (active) setLoaded({ key: requestKey, value: 'error' }); });
    return () => { active = false; };
  }, [requestKey]);
  const chapter = loaded?.key === requestKey ? loaded.value : 'loading';
  const tafsir = catalog?.tafsirs.find((entry) => entry.id === preferences.tafsirId) ?? catalog?.tafsirs[0];
  const html = chapter === 'loading' || chapter === 'error' || chapter === 'empty' ? null : chapter.ayahs[reference.verseId - 1] ?? null;
  return <Sheet onClose={onClose} className="tafsir-sheet">
    <h1>Tafsir {reference.chapterId}:{reference.verseId}</h1>
    <label className="stacked-field">Commentary
      <select value={preferences.tafsirId} onChange={(event) => updatePreferences({ tafsirId: event.target.value })}>
        {catalog?.tafsirs.length ? catalog.tafsirs.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.languageName}</option>) : <option value={preferences.tafsirId}>{preferences.tafsirId}</option>}
      </select>
    </label>
    {chapter === 'loading' ? <p className="notice-muted" role="status">Loading tafsir…</p>
      : chapter === 'error' ? <p className="notice-muted" role="alert">This tafsir could not be loaded. Please try again.</p>
      : chapter === 'empty' || html == null ? <p className="notice-muted">No tafsir is available for this verse.</p>
      : <div className="tafsir-body" dir="auto" lang={tafsir?.language} dangerouslySetInnerHTML={{ __html: html }} />}
  </Sheet>;
}


