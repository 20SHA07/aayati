'use client';

// Standalone tajweed knowledge quiz — no audio, no recitation credit. Word
// markup comes only from the generated tajweed asset via loadTajweedWords();
// questions, bags and scoring all live in @hifz/recitation-core (see
// tajweed-quiz.ts) with persistence in tajweed-quiz-store.ts.
import { useEffect, useRef, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import { VERSE_WORD_COUNTS } from '@hifz/recitation-core';
import { Sheet } from './ui';
import { TAJWEED_COLORS, TAJWEED_LEGEND, loadTajweedWords, parseTajweed, tajweedSpans, type TajweedSpan } from './tajweed';
import {
  TAJWEED_FAMILIES, buildTajweedQuestion, checkTajweedAnswer, recordTajweedResult, tajweedAccuracy,
  tajweedQuestionCandidates, type TajweedQuestion, type TajweedQuizScope, type TajweedWord,
} from './tajweed-quiz';
import { drawTajweedQuestionId, loadTajweedQuizState, saveTajweedQuizState, type TajweedQuizState } from './tajweed-quiz-store';

const RULE_NAMES = new Map(TAJWEED_LEGEND.map((entry) => [entry.rule, entry.name]));
const RULE_NOTES = new Map(TAJWEED_LEGEND.map((entry) => [entry.rule, entry.note]));
const ruleName = (rule: string) => RULE_NAMES.get(rule) ?? rule;

function ayahWordsOf(words: Record<string, string>, chapterId: number, verseId: number): TajweedWord[] {
  const count = VERSE_WORD_COUNTS[chapterId - 1]?.[verseId - 1] ?? 0;
  return Array.from({ length: count }, (_, index) => {
    const key = `${chapterId}:${verseId}:${index + 1}`;
    return { key, marked: words[key] ?? null };
  });
}

export function TajweedQuizSheet({ reference, onClose }: { reference: { chapterId: number }; onClose: () => void }) {
  const [words, setWords] = useState<Record<string, string> | null>(null);
  const [quiz, setQuiz] = useState<TajweedQuizState>(() => loadTajweedQuizState(localStorage));
  const [scope, setScope] = useState<TajweedQuizScope>({
    family: quiz.last?.family ?? 'all',
    chapterId: quiz.last?.chapterId === null ? null : reference.chapterId,
  });
  const [question, setQuestion] = useState<TajweedQuestion | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<{ correct: boolean; missed: string[]; extra: string[] } | null>(null);
  const [session, setSession] = useState({ asked: 0, correct: 0 });
  const [error, setError] = useState('');
  const candidatesRef = useRef(new Map<string, string[]>());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    void loadTajweedWords().then((map) => { if (mountedRef.current) setWords(map); });
    return () => { mountedRef.current = false; };
  }, []);

  const accuracy = tajweedAccuracy(quiz.scores, scope.family);

  function nextQuestion(current: TajweedQuizState, currentScope: TajweedQuizScope) {
    if (!words) return;
    const key = `${currentScope.family}:${currentScope.chapterId ?? 'all'}`;
    let candidates = candidatesRef.current.get(key);
    if (!candidates) {
      candidates = tajweedQuestionCandidates(words, currentScope);
      candidatesRef.current.set(key, candidates);
    }
    // An id that cannot be built from the loaded markup is bad data — it stays
    // consumed rather than going back into the bag. Bail out after a few tries
    // rather than spinning on bad data.
    let state = current;
    for (let attempt = 0; attempt < 5; attempt++) {
      const drawn = drawTajweedQuestionId(localStorage, state, currentScope, candidates);
      if (!drawn) { setError('No questions for this scope yet.'); return; }
      state = drawn.state;
      const [, chapterId, verseId] = drawn.id.split(':');
      try {
        const built = buildTajweedQuestion(drawn.id, ayahWordsOf(words, Number(chapterId), Number(verseId)));
        setQuiz(state);
        setQuestion(built);
        setPicked(null);
        setSelected(new Set());
        setResult(null);
        setError('');
        return;
      } catch { /* Bad data — drop the id and try the next one. */ }
    }
    setError('Questions could not load for this scope.');
  }

  function answer(value: string | readonly string[]) {
    if (!question || result) return;
    const outcome = checkTajweedAnswer(question, value);
    const rule = question.kind === 'identify' ? question.answer : question.rule;
    const next = { ...quiz, scores: recordTajweedResult(quiz.scores, rule, outcome.correct, new Date().toISOString()) };
    saveTajweedQuizState(localStorage, next);
    setQuiz(next);
    setResult(outcome);
    setSession((current) => ({ asked: current.asked + 1, correct: current.correct + (outcome.correct ? 1 : 0) }));
  }

  function identifyBody() {
    if (!question || question.kind !== 'identify') return null;
    const spans: TajweedSpan[] = parseTajweed(question.marked);
    const reveal = result != null;
    return <>
      <p className="tajweed-quiz-prompt">Which rule marks the underlined part of this word?</p>
      <p className="tajweed-quiz-word" dir="rtl" lang="ar">
        {spans.map((span, index) => (
          <span
            key={index}
            className={index === question.spanIndex ? 'tajweed-quiz-target' : ''}
            style={reveal && span.rule ? { color: TAJWEED_COLORS[span.rule] } : undefined}
          >{span.text}</span>
        ))}
      </p>
      <div className="tajweed-quiz-choices">
        {question.choices.map((rule) => (
          <button
            type="button"
            key={rule}
            disabled={reveal}
            className={`tajweed-quiz-choice ${reveal && rule === question.answer ? 'correct' : ''} ${reveal && picked === rule && rule !== question.answer ? 'wrong' : ''}`}
            onClick={() => { setPicked(rule); answer(rule); }}
          >{ruleName(rule)}</button>
        ))}
      </div>
    </>;
  }

  function findBody() {
    if (!question || question.kind !== 'find') return null;
    const reveal = result != null;
    return <>
      <p className="tajweed-quiz-prompt">Tap every word with {ruleName(question.rule)} ({question.chapterId}:{question.verseId}).</p>
      <div className="tajweed-quiz-chips" dir="rtl" lang="ar">
        {question.words.map((word) => {
          const spans = tajweedSpans({ [word.key]: word.marked ?? '' }, word.key, '·');
          const state = reveal
            ? question.answer.includes(word.key) ? 'correct' : result.extra.includes(word.key) ? 'extra' : ''
            : selected.has(word.key) ? 'picked' : '';
          return (
            <button
              type="button"
              key={word.key}
              disabled={reveal}
              className={`tajweed-quiz-chip ${state}`}
              onClick={() => setSelected((current) => {
                const next = new Set(current);
                if (next.has(word.key)) next.delete(word.key); else next.add(word.key);
                return next;
              })}
            >{spans.map((span, index) => (
              <span key={index} style={reveal && span.rule ? { color: TAJWEED_COLORS[span.rule] } : undefined}>{span.text}</span>
            ))}</button>
          );
        })}
      </div>
      {!reveal ? <button type="button" className="primary-action" onClick={() => answer([...selected])}>Check</button> : null}
    </>;
  }

  const answerRule = question ? (question.kind === 'identify' ? question.answer : question.rule) : null;
  const note = revealNote(result != null, answerRule);

  return <Sheet className="reader-practice-sheet reader-tajweed-sheet" onClose={onClose}>
    <span className="practice-eyebrow">TAJWEED QUIZ</span>
    <h1>Know your rules.</h1>
    <p className="tajweed-quiz-score" role="status">
      {session.asked ? `This session: ${session.correct}/${session.asked} correct · ` : ''}
      {accuracy.asked ? `Rule accuracy: ${accuracy.correct}/${accuracy.asked}` : 'No answers recorded yet'}
    </p>
    {error ? <p className="practice-error" role="alert">{error}</p> : null}
    {words === null ? <p role="status">Loading tajweed data…</p> : null}
    {words !== null && !Object.keys(words).length ? <p className="practice-error" role="status">Tajweed markup is unavailable right now, so the quiz cannot start.</p> : null}
    {words && Object.keys(words).length > 0 && !question ? (
      <>
        <fieldset className="practice-fields"><legend>Your quiz</legend>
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
        <button type="button" className="primary-action" onClick={() => nextQuestion(quiz, scope)}><BookOpenCheck size={18} />Start</button>
      </>
    ) : null}
    {question ? (
      <div className="tajweed-quiz-card">
        {identifyBody()}
        {findBody()}
        {note ? <p className={`practice-note tajweed-quiz-verdict ${result?.correct ? 'correct' : ''}`} role="status">{result?.correct ? 'Correct. ' : 'Not quite. '}{note}</p> : null}
        {result ? <button type="button" className="primary-action" onClick={() => nextQuestion(quiz, scope)}>Next question</button> : null}
        {result ? <button type="button" className="secondary-action tajweed-quiz-done" onClick={onClose}>Done</button> : null}
      </div>
    ) : null}
  </Sheet>;
}

function revealNote(answered: boolean, rule: string | null): string {
  if (!answered || !rule) return '';
  return RULE_NOTES.get(rule) ?? '';
}
