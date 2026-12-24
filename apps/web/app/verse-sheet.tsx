'use client';

import { useEffect, useRef, useState } from 'react';
import { referenceOrdinal } from '@hifz/recitation-core';
import { Bookmark, BookOpen, ChevronLeft, ChevronRight, Copy, Languages, Mic, NotebookPen, Play, Share2, X } from 'lucide-react';
import type { Preferences } from './app-model';
import { chapters } from './data';
import { fetchAyahTheme, fetchWordMorphology, type AyahTheme, type WordMorphology } from './quran-knowledge';
import { fetchTafsirCatalog, fetchTafsirChapter, fetchTranslation, fetchTranslationCatalog, fetchWordTranslationCatalog, fetchWordTranslationChapter, wordGloss, type TafsirEntry, type TranslationEntry, type WordTranslationEntry } from './quran-resources';
import { SimilarPhrasesPanel } from './quran-search-panel';
import { Sheet } from './ui';
import './verse-sheet.css';

export type VerseSheetReference = { chapterId: number; verseId: number; position?: number };
export type VerseTab = 'words' | 'translation' | 'tafsir' | 'similar' | 'about';
const TABS: Array<[VerseTab, string]> = [['words', 'Word by word'], ['translation', 'Translation'], ['tafsir', 'Tafsir'], ['similar', 'Similar verses'], ['about', 'Theme']];
const NOTES_KEY = 'hifz-verse-notes-v1';
const DEFAULT_WORDS = 'en-wbw-qul';

// The verse's words numbered as the app numbers them everywhere else. Splitting
// the verse text on spaces gets a few verses wrong.
let wordList: Promise<string[]> | null = null;
function verseWords(chapterId: number, verseId: number): Promise<string[]> {
  wordList ??= fetch('/quran-reference-v1.json')
    .then((response) => { if (!response.ok) throw new Error('Word list unavailable'); return response.json() as Promise<{ words: string[] }>; })
    .then((data) => data.words)
    .catch((error) => { wordList = null; throw error; });
  return wordList.then((words) => {
    const found: string[] = [];
    for (let position = 1; ; position += 1) {
      try { found.push(words[referenceOrdinal(`${chapterId}:${verseId}:${position}`)]); } catch { return found; }
    }
  });
}

function useAsync<T>(key: string, load: () => Promise<T>): { value?: T; failed: boolean } {
  const [state, setState] = useState<{ key: string; value?: T; failed: boolean }>({ key: '', failed: false });
  useEffect(() => {
    let active = true;
    load().then((value) => { if (active) setState({ key, value, failed: false }); }, () => { if (active) setState({ key, failed: true }); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key identifies the request
  }, [key]);
  return state.key === key ? state : { failed: false };
}

type ChapterText = { verses: Array<{ id: number; text: string; translation: string }> };
const chapterText = async (chapterId: number): Promise<ChapterText> => {
  const response = await fetch(`/quran-en/${chapterId}.json`);
  if (!response.ok) throw new Error('Verse text unavailable');
  return response.json() as Promise<ChapterText>;
};

function readNotes(): Record<string, string> {
  try { return JSON.parse(window.localStorage.getItem(NOTES_KEY) || '{}') as Record<string, string>; } catch { return {}; }
}

/** Languages the reader most likely wants come first. */
const byLanguage = <T extends { language: string }>(entries: T[]) => [...entries].sort((a, b) => ['ar', 'en'].indexOf(b.language) - ['ar', 'en'].indexOf(a.language));

/** What a tapped verse shows first: the everyday actions, leaving the page in view. */
export function VerseQuickCard({ title, bookmarked, onBookmark, onRecite, onListen, onOpen, onClose }: {
  title: string; bookmarked: boolean; onBookmark: () => void; onRecite: () => void; onListen: () => void; onOpen: (tab: VerseTab) => void; onClose: () => void;
}) {
  const card = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    // Touching anything else puts it away; a click on another verse then opens that one.
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !card.current?.contains(event.target)) close.current(); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  return <section ref={card} className="verse-quick" role="dialog" aria-label={title}>
    <header><b>{title}</b><button type="button" onClick={onClose} aria-label="Close verse actions"><X aria-hidden="true" size={20} /></button></header>
    <div>
      <button type="button" aria-pressed={bookmarked} onClick={onBookmark}><Bookmark aria-hidden="true" size={21} fill={bookmarked ? 'currentColor' : 'none'} />{bookmarked ? 'Saved' : 'Bookmark'}</button>
      <button type="button" onClick={onRecite}><Mic aria-hidden="true" size={21} />Recite</button>
      <button type="button" onClick={onListen}><Play aria-hidden="true" size={21} />Listen</button>
      <button type="button" onClick={() => onOpen('words')}><Languages aria-hidden="true" size={21} />Meaning</button>
      <button type="button" onClick={() => onOpen('tafsir')}><BookOpen aria-hidden="true" size={21} />Tafsir</button>
    </div>
  </section>;
}

export function VerseSheet({ initialTab = 'words', reference, verseCount, bookmarked, preferences, updatePreferences, onClose, onNavigate, onPlay, onBookmark, onRecite, onAboutSurah, onTopics, onSelectVerse, notify }: {
  initialTab?: VerseTab; reference: VerseSheetReference; verseCount: number; bookmarked: boolean; preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void;
  onClose: () => void; onNavigate: (reference: VerseSheetReference) => void; onPlay: () => void; onBookmark: () => void; onRecite: () => void;
  onAboutSurah: () => void; onTopics: () => void; onSelectVerse: (chapterId: number, verseId: number) => void; notify: (message: string) => void;
}) {
  const { chapterId, verseId, position } = reference;
  const verseKey = `${chapterId}:${verseId}`;
  const [tab, setTab] = useState<VerseTab>(initialTab);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(() => ({ key: verseKey, text: readNotes()[verseKey] ?? '' }));
  if (note.key !== verseKey) setNote({ key: verseKey, text: readNotes()[verseKey] ?? '' });
  const chapter = useAsync(`text:${chapterId}`, () => chapterText(chapterId));
  const verse = chapter.value?.verses[verseId - 1];
  const name = chapters[chapterId - 1]?.transliteration ?? `Surah ${chapterId}`;
  const shareText = () => `${verse?.text ?? ''}\n\n${verse?.translation ?? ''}\n\n— Quran ${verseKey}`;

  const saveNote = (text: string) => {
    setNote({ key: verseKey, text });
    const notes = readNotes();
    if (text.trim()) notes[verseKey] = text; else delete notes[verseKey];
    try { window.localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch { notify('This note could not be saved'); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(shareText()); notify('Verse copied'); } catch { notify('Copy is not available here'); }
  };
  const share = async () => {
    if (!navigator.share) { await copy(); return; }
    try { await navigator.share({ text: shareText() }); } catch { /* The user closed the share sheet. */ }
  };

  return <Sheet onClose={onClose} className="verse-sheet">
    <header className="verse-sheet-title">
      <h2>{name} · Ayah {verseId}</h2>
      <button type="button" onClick={onClose} aria-label="Close verse actions"><X aria-hidden="true" size={20} /></button>
    </header>
    <p className="verse-sheet-arabic" lang="ar" dir="rtl">{verse?.text ?? (chapter.failed ? 'This verse could not be loaded.' : '…')}</p>
    <div className="verse-sheet-actions">
      <button type="button" onClick={onPlay}><Play aria-hidden="true" size={20} />Play</button>
      <button type="button" aria-pressed={noteOpen} onClick={() => setNoteOpen((open) => !open)}><NotebookPen aria-hidden="true" size={20} />Note{note.text.trim() ? ' •' : ''}</button>
      <button type="button" aria-pressed={bookmarked} onClick={onBookmark} aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark verse'}><Bookmark aria-hidden="true" size={20} fill={bookmarked ? 'currentColor' : 'none'} />Bookmark</button>
      <button type="button" onClick={() => { void copy(); }}><Copy aria-hidden="true" size={20} />Copy</button>
      <button type="button" onClick={() => { void share(); }}><Share2 aria-hidden="true" size={20} />Share</button>
      <button type="button" onClick={onRecite} aria-label="Recite from here"><Mic aria-hidden="true" size={20} />Recite</button>
    </div>
    {noteOpen ? <textarea className="verse-sheet-note" value={note.text} rows={3} placeholder="Your note on this verse, saved on this device" aria-label="Your note" onChange={(event) => saveNote(event.target.value)} /> : null}
    <div className="verse-sheet-chips" role="tablist" aria-label="About this verse">
      {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    <div className="verse-sheet-body" role="tabpanel">
      {tab === 'words' ? <Words key={verseKey} reference={reference} position={position} preferences={preferences} updatePreferences={updatePreferences} /> : null}
      {tab === 'translation' ? <Translation chapterId={chapterId} verseId={verseId} bundled={verse?.translation} preferences={preferences} updatePreferences={updatePreferences} /> : null}
      {tab === 'tafsir' ? <Tafsir chapterId={chapterId} verseId={verseId} preferences={preferences} updatePreferences={updatePreferences} /> : null}
      {tab === 'similar' ? <SimilarPhrasesPanel reference={{ chapterId, verseId }} onSelect={onSelectVerse} onClose={() => setTab('words')} /> : null}
      {tab === 'about' ? <About chapterId={chapterId} verseId={verseId} onAboutSurah={onAboutSurah} onTopics={onTopics} /> : null}
    </div>
    <nav className="verse-sheet-nav" aria-label="Move between verses">
      <button type="button" disabled={verseId <= 1} onClick={() => onNavigate({ chapterId, verseId: verseId - 1 })}><ChevronLeft aria-hidden="true" size={18} />Previous</button>
      <button type="button" disabled={verseId >= verseCount} onClick={() => onNavigate({ chapterId, verseId: verseId + 1 })}>Next<ChevronRight aria-hidden="true" size={18} /></button>
    </nav>
  </Sheet>;
}

type Settings = { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void };

function Choices<T extends { id: string; name: string; languageName: string }>({ entries, value, onChange, label }: { entries: T[]; value: string; onChange: (id: string) => void; label: string }) {
  if (!entries.length) return null;
  return <label className="verse-sheet-source">{label}
    <select value={value} onChange={(event) => onChange(event.target.value)}>
      {entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.languageName} · {entry.name}</option>)}
    </select>
  </label>;
}

function Words({ reference, position, preferences, updatePreferences }: { reference: VerseSheetReference; position?: number } & Settings) {
  const { chapterId, verseId } = reference;
  const source = preferences.wordTranslationId || DEFAULT_WORDS;
  const catalog = useAsync('word-catalog', fetchWordTranslationCatalog);
  const glosses = useAsync(`words:${source}:${chapterId}`, () => fetchWordTranslationChapter(`${source}::${chapterId}`));
  const list = useAsync(`word-list:${chapterId}:${verseId}`, () => verseWords(chapterId, verseId));
  const words = list.value ?? [];
  const [open, setOpen] = useState(position ?? 0);
  const details = useAsync<WordMorphology | null>(`root:${chapterId}:${verseId}:${open}`, () => open ? fetchWordMorphology(chapterId, verseId, open) : Promise.resolve(null));
  return <>
    <Choices<WordTranslationEntry> label="Meanings in" entries={catalog.value?.wordTranslations ?? []} value={source} onChange={(id) => updatePreferences({ wordTranslationId: id })} />
    <ol className="verse-words">
      {words.map((word, index) => <li key={index}>
        <button type="button" aria-expanded={open === index + 1} onClick={() => setOpen(open === index + 1 ? 0 : index + 1)}>
          <span dir="auto">{wordGloss(glosses.value ?? null, verseId, index + 1) ?? (glosses.value === undefined && !glosses.failed ? '…' : '—')}</span>
          <b lang="ar" dir="rtl">{word}</b>
        </button>
        {open === index + 1 && details.value ? <p>
          {details.value.root ? <span>Root <b lang="ar" dir="rtl">{details.value.root}</b> · {details.value.rootCount.toLocaleString()}× in the Quran</span> : null}
          {details.value.lemma ? <span>Dictionary form <b lang="ar" dir="rtl">{details.value.lemma}</b> · {details.value.lemmaCount.toLocaleString()}×</span> : null}
        </p> : null}
      </li>)}
    </ol>
  </>;
}

function Translation({ chapterId, verseId, bundled, preferences, updatePreferences }: { chapterId: number; verseId: number; bundled?: string } & Settings) {
  const id = preferences.translationId;
  const catalog = useAsync('translation-catalog', fetchTranslationCatalog);
  const data = useAsync(`translation:${id}`, () => id === 'quran-en' ? Promise.resolve(null) : fetchTranslation(id));
  const built: TranslationEntry = { id: 'quran-en', name: 'Saheeh International', language: 'en', languageName: 'English', source: 'tanzil', license: '', file: '' };
  const text = id === 'quran-en' ? bundled : data.value?.chapters[chapterId - 1]?.[verseId - 1];
  return <>
    <Choices<TranslationEntry> label="Translation" entries={[built, ...byLanguage(catalog.value?.translations ?? [])]} value={id} onChange={(next) => updatePreferences({ translationId: next })} />
    <p className="verse-sheet-text" dir="auto">{text ?? (data.failed || data.value === null && id !== 'quran-en' ? 'This translation could not be loaded.' : 'Loading…')}</p>
  </>;
}

function Tafsir({ chapterId, verseId, preferences, updatePreferences }: { chapterId: number; verseId: number } & Settings) {
  const catalog = useAsync('tafsir-catalog', fetchTafsirCatalog);
  const id = preferences.tafsirId;
  const data = useAsync(`tafsir:${id}:${chapterId}`, () => fetchTafsirChapter(`${id}::${chapterId}`));
  const entries = byLanguage(catalog.value?.tafsirs ?? []);
  const entry: TafsirEntry | undefined = entries.find((item) => item.id === id);
  const html = data.value?.ayahs[verseId - 1];
  return <>
    <Choices<TafsirEntry> label="Commentary" entries={entries} value={id} onChange={(next) => updatePreferences({ tafsirId: next })} />
    {html ? <div className="verse-sheet-text tafsir-body" dir="auto" lang={entry?.language} dangerouslySetInnerHTML={{ __html: html }} />
      : <p className="verse-sheet-text">{data.value === undefined && !data.failed ? 'Loading tafsir…' : data.failed ? 'This tafsir could not be loaded.' : 'No tafsir is available for this verse.'}</p>}
  </>;
}

function About({ chapterId, verseId, onAboutSurah, onTopics }: { chapterId: number; verseId: number; onAboutSurah: () => void; onTopics: () => void }) {
  const theme = useAsync<AyahTheme | null>(`theme:${chapterId}:${verseId}`, () => fetchAyahTheme(chapterId, verseId));
  return <>
    <p className="verse-sheet-text">{theme.value ? <><small>{theme.value.from === theme.value.to ? `Verse ${theme.value.from}` : `Verses ${theme.value.from}–${theme.value.to}`}</small><br />{theme.value.theme}</> : theme.value === null || theme.failed ? 'No theme is recorded for this verse.' : 'Loading…'}</p>
    <div className="verse-sheet-links"><button type="button" onClick={onAboutSurah}>About this surah</button><button type="button" onClick={onTopics}>Browse topics</button></div>
  </>;
}
