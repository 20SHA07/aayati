'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Search } from 'lucide-react';
import { chapters } from './data';
import { Sheet } from './ui';
import { fetchAyahTheme, fetchSurahInfo, fetchTopics, fetchWordMorphology, searchTopics, type AyahTheme, type SurahInfo, type Topic, type WordMorphology } from './quran-knowledge';
import './quran-knowledge.css';

type Loaded<T> = { key: string; value: T | null } | null;

function useLoaded<T>(key: string | null, load: () => Promise<T | null>): T | null | 'loading' {
  const [loaded, setLoaded] = useState<Loaded<T>>(null);
  useEffect(() => {
    if (!key) return;
    let active = true;
    void load().then((value) => { if (active) setLoaded({ key, value }); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key identifies the request
  }, [key]);
  if (!key) return null;
  return loaded?.key === key ? loaded.value : 'loading';
}

// The theme of the verse's passage and, for a tapped word, its root and lemma.
export function VerseKnowledge({ chapterId, verseId, position }: { chapterId: number; verseId: number; position?: number }) {
  const theme = useLoaded<AyahTheme>(`theme:${chapterId}:${verseId}`, () => fetchAyahTheme(chapterId, verseId));
  const word = useLoaded<WordMorphology>(position != null ? `word:${chapterId}:${verseId}:${position}` : null, () => fetchWordMorphology(chapterId, verseId, position ?? 0));
  const hasTheme = theme && theme !== 'loading';
  const hasWord = word && word !== 'loading';
  if (!hasTheme && !hasWord) return null;
  return <div className="verse-knowledge">
    {hasWord ? <p className="verse-knowledge-word">
      {word.root ? <span><small>Root</small> <b lang="ar" dir="rtl">{word.root}</b> <small>{word.rootCount.toLocaleString()}× in the Quran</small></span> : null}
      {word.lemma ? <span><small>Lemma</small> <b lang="ar" dir="rtl">{word.lemma}</b> <small>{word.lemmaCount.toLocaleString()}×</small></span> : null}
    </p> : null}
    {hasTheme ? <p className="verse-knowledge-theme"><small>{theme.from === theme.to ? `Verse ${theme.from}` : `Verses ${theme.from}–${theme.to}`}</small> {theme.theme}</p> : null}
  </div>;
}

export function SurahInfoSheet({ chapterId, onClose }: { chapterId: number; onClose: () => void }) {
  const info = useLoaded<SurahInfo>(`surah:${chapterId}`, () => fetchSurahInfo(chapterId));
  const chapter = chapters.find((item) => item.id === chapterId);
  return <Sheet onClose={onClose} className="tafsir-sheet knowledge-sheet">
    <h1>About {chapter?.transliteration ?? `Surah ${chapterId}`}</h1>
    {info === 'loading' ? <p className="notice-muted" role="status">Loading…</p>
      : !info ? <p className="notice-muted">No introduction is available for this surah.</p>
      : <div className="tafsir-body">
        {info.short ? <p className="knowledge-lead">{info.short}</p> : null}
        {/* Sanitized at import time to a fixed tag allowlist with no attributes. */}
        <div dangerouslySetInnerHTML={{ __html: info.html }} />
        <p className="knowledge-source">Source: Quranic Universal Library (QUL) surah information.</p>
      </div>}
  </Sheet>;
}

export function TopicsSheet({ onClose, onOpenVerse }: { onClose: () => void; onOpenVerse: (chapterId: number, verseId: number) => void }) {
  const topics = useLoaded<Topic[]>('topics', fetchTopics);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const list = topics && topics !== 'loading' ? topics : null;
  const results = useMemo(() => (list ? searchTopics(list, query) : []), [list, query]);
  const open = openId != null ? list?.find((topic) => topic.id === openId) ?? null : null;
  const children = useMemo(() => (open && list ? list.filter((topic) => topic.parent === open.id) : []), [open, list]);
  return <Sheet onClose={onClose} className="tafsir-sheet knowledge-sheet">
    {open ? <>
      <h1><button className="icon-btn" type="button" onClick={() => setOpenId(null)} aria-label="Back to topics"><ChevronLeft aria-hidden="true" size={20} /></button>{open.name}{open.arabic ? <span lang="ar" dir="rtl" className="knowledge-arabic">{open.arabic}</span> : null}</h1>
      <div className="tafsir-body">
        {open.about ? <p>{open.about}</p> : null}
        {children.length ? <div className="knowledge-chips">{children.map((topic) => <button key={topic.id} className="chip" type="button" onClick={() => setOpenId(topic.id)}>{topic.name}</button>)}</div> : null}
        {open.ayahs.length ? <>
          <h2>{open.ayahs.length.toLocaleString()} {open.ayahs.length === 1 ? 'verse' : 'verses'}</h2>
          <div className="knowledge-ayahs">{open.ayahs.map((key) => {
            const [chapterId, verseId] = key.split(':').map(Number);
            const chapter = chapters.find((item) => item.id === chapterId);
            return <button key={key} type="button" onClick={() => onOpenVerse(chapterId, verseId)}><b>{key}</b><span>{chapter?.transliteration ?? ''}</span></button>;
          })}</div>
        </> : <p className="notice-muted">This topic groups other topics and has no verses of its own.</p>}
      </div>
    </> : <>
      <h1>Topics</h1>
      <label className="knowledge-search"><Search aria-hidden="true" size={18} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search topics, e.g. patience, Musa, prayer" aria-label="Search topics" /></label>
      {topics === 'loading' ? <p className="notice-muted" role="status">Loading topics…</p>
        : !list ? <p className="notice-muted">Topics are not available in this build.</p>
        : results.length === 0 ? <p className="notice-muted">No topic matches “{query}”.</p>
        : <div className="tafsir-body knowledge-topics">{results.map((topic) => <button key={topic.id} type="button" onClick={() => setOpenId(topic.id)}>
          <span><b>{topic.name}</b>{topic.arabic ? <i lang="ar" dir="rtl">{topic.arabic}</i> : null}</span>
          <small>{topic.ayahs.length.toLocaleString()} {topic.ayahs.length === 1 ? 'verse' : 'verses'}</small>
        </button>)}</div>}
    </>}
  </Sheet>;
}
