'use client';

import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { chapters } from './data';
import { findSimilarQuranPhrases, loadQuranSearchIndex, normalizeQuranSearch, searchQuranText, splitHighlightedText, type QuranSearchIndex, type QuranTextMatch, type TextRange, type VerseReference } from './quran-search';
import './quran-search.css';

type SelectVerse = (chapterId: number, verseId: number) => void;

function useQuranIndex(enabled = true) {
  const [state, setState] = useState<{ index: QuranSearchIndex | null; error: boolean }>({ index: null, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    loadQuranSearchIndex().then((index) => { if (current) setState({ index, error: false }); })
      .catch(() => { if (current) setState({ index: null, error: true }); });
    return () => { current = false; };
  }, [enabled, attempt]);
  return { ...state, retry: () => { setState({ index: null, error: false }); setAttempt((value) => value + 1); } };
}

function HighlightedText({ text, ranges }: { text: string; ranges: TextRange[] }) {
  return splitHighlightedText(text, ranges).map((part, index) => part.highlighted ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>);
}

function LoadingText({ error, retry }: { error: boolean; retry: () => void }) {
  return error ? <div className="quran-discovery-status" role="alert"><p>We could not load the Quran text. Please try again.</p><button type="button" onClick={retry}>Try again</button></div>
    : <p className="quran-discovery-status" role="status">Loading Quran text…</p>;
}

function VerseMatch({ match, onSelect, caption }: { match: QuranTextMatch; onSelect: SelectVerse; caption?: string }) {
  const { verse, ranges, language } = match;
  const chapter = chapters[verse.chapterId - 1];
  return <button className="quran-discovery-result" type="button" onClick={() => onSelect(verse.chapterId, verse.verseId)} aria-label={`Open ${chapter?.transliteration ?? 'Surah'} ${verse.chapterId}:${verse.verseId}`}>
    <span className="quran-discovery-reference"><b>{chapter?.transliteration ?? `Surah ${verse.chapterId}`} · {verse.chapterId}:{verse.verseId}</b><ChevronRight size={17} /></span>
    {caption ? <small>{caption}</small> : null}
    <span className="quran-discovery-arabic" dir="rtl" lang="ar"><HighlightedText text={verse.text} ranges={language === 'ar' ? ranges : []} /></span>
    {language === 'en' ? <span className="quran-discovery-translation"><HighlightedText text={verse.translation} ranges={ranges} /></span> : null}
  </button>;
}

export function QuranSearchPanel({ query, onSelect }: { query: string; onSelect: SelectVerse }) {
  const normalized = normalizeQuranSearch(query);
  const searchable = normalized.length > 0 && !/^\d+(?:\s+\d+)*$/.test(normalized);
  const { index, error, retry } = useQuranIndex(searchable);
  const result = useMemo(() => index && searchable ? searchQuranText(index, query) : null, [index, query, searchable]);
  return <section className="quran-discovery quran-text-search" aria-label="Search Quran words">
    <h2><Search size={18} /> Quran words</h2>
    {!searchable ? <p className="quran-discovery-status">Type Arabic words or a phrase from the English translation.</p>
      : !index ? <LoadingText error={error} retry={retry} />
        : result?.total ? <><p className="quran-discovery-count" role="status">{result.total > result.matches.length ? `Showing ${result.matches.length} of ${result.total} verses` : `${result.total} ${result.total === 1 ? 'verse' : 'verses'} found`}</p><div className="quran-discovery-list">{result.matches.map((match) => <VerseMatch key={`${match.verse.chapterId}:${match.verse.verseId}`} match={match} onSelect={onSelect} />)}</div></>
          : <p className="quran-discovery-status" role="status">No matching phrase. Try fewer words in the same order.</p>}
  </section>;
}

export function SimilarPhrasesPanel({ reference, onSelect, onClose }: { reference: VerseReference; onSelect: SelectVerse; onClose: () => void }) {
  const { index, error, retry } = useQuranIndex();
  const { chapterId, verseId } = reference;
  const matches = useMemo(() => index ? findSimilarQuranPhrases(index, { chapterId, verseId }) : [], [index, chapterId, verseId]);
  const source = index?.byReference.get(`${reference.chapterId}:${reference.verseId}`);
  return <section className="quran-discovery quran-similar-panel" aria-label="Similar Quran phrases">
    <header><div><h2>Similar phrases</h2><p>Words shared with {reference.chapterId}:{reference.verseId}</p></div><button className="quran-discovery-close" type="button" onClick={onClose} aria-label="Close similar phrases"><X size={23} /></button></header>
    {!index ? <LoadingText error={error} retry={retry} /> : <>
      {source ? <div className="quran-discovery-source"><small>{chapters[source.chapterId - 1]?.transliteration} · {source.chapterId}:{source.verseId}</small><p className="quran-discovery-arabic" dir="rtl" lang="ar"><HighlightedText text={source.text} ranges={matches.map((match) => match.sourceRange)} /></p></div> : null}
      <p className="quran-discovery-explanation">Matching groups of 3 or more words. Read the whole verse to see what changes.</p>
      {matches.length ? <div className="quran-discovery-list">{matches.map((match) => <VerseMatch key={`${match.verse.chapterId}:${match.verse.verseId}`} match={match} onSelect={onSelect} caption={`${match.sharedWords} words in common`} />)}</div> : <p className="quran-discovery-status" role="status">No other verse shares 3 words in a row with this verse.</p>}
    </>}
  </section>;
}
