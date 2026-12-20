'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type CheckedWord = { key: string; ordinal: number; text: string };
export type VowelReport = { key: string; heard: string; flagged: boolean; letters: number; sounds: number };
type WorkerMessage = { type: 'ready' | 'unavailable' | 'failed' | 'reports'; message?: string; id?: string; reports?: ({ ordinal: number } & Omit<VowelReport, 'key'>)[] };

/** Splits matched words into runs that follow each other in the Quran. A lone
 * word has no neighbour to place it by, so it is left unchecked. */
export function wordRuns(words: readonly CheckedWord[]): CheckedWord[][] {
  const sorted = [...new Map(words.filter((word) => word.ordinal >= 0 && word.text).map((word) => [word.ordinal, word])).values()].sort((a, b) => a.ordinal - b.ordinal);
  const runs: CheckedWord[][] = [];
  for (const word of sorted) {
    const run = runs.at(-1);
    if (run && run.at(-1)!.ordinal === word.ordinal - 1) run.push(word); else runs.push([word]);
  }
  return runs.filter((run) => run.length > 1);
}

/**
 * The opt-in closer vowel check, in its own worker so recognition is never
 * held up. Anything that goes wrong leaves `ready` false and the reader on its
 * standard check. Audio stays in the worker's memory.
 */
export function useVowelCheck(enabled: boolean, onReports: (id: string, reports: VowelReport[]) => void, onReady: () => void, onUnavailable: () => void) {
  const workerRef = useRef<Worker | null>(null);
  const keysRef = useRef(new Map<number, string>());
  const handlers = useRef({ onReports, onReady, onUnavailable });
  const [ready, setReady] = useState(false);
  useEffect(() => { handlers.current = { onReports, onReady, onUnavailable }; });
  useEffect(() => {
    if (!enabled || typeof Worker === 'undefined') return;
    const keys = keysRef.current;
    let current = true;
    let worker!: Worker;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unavailable = (message?: string) => {
      if (!current) return;
      current = false; workerRef.current = null; clearTimeout(timer); worker.terminate(); setReady(false);
      console.warn('Closer vowel check unavailable:', message);
      handlers.current.onUnavailable();
    };
    // Starting the models on several threads never finishes in some browsers:
    // if nothing came back in time, start over on one thread.
    const start = (single: boolean) => {
      worker = new Worker('/offline-recitation/vowels/vowel-worker.mjs', { type: 'module' });
      worker.onmessage = onMessage; worker.onerror = (event) => unavailable(event.message);
      worker.postMessage({ type: 'load', single });
      if (!single) timer = setTimeout(() => { if (!current || workerRef.current) return; worker.terminate(); start(true); }, 40000);
    };
    const onMessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.type === 'ready') { if (current) { clearTimeout(timer); workerRef.current = worker; setReady(true); handlers.current.onReady(); } }
      else if (data.type === 'reports' && data.id !== undefined) handlers.current.onReports(data.id, (data.reports ?? []).flatMap(({ ordinal, ...report }) => { const key = keys.get(ordinal); return key ? [{ ...report, key }] : []; }));
      else if (data.type === 'unavailable' || data.type === 'failed') unavailable(data.message);
    };
    start(false);
    return () => {
      current = false; workerRef.current = null; setReady(false); clearTimeout(timer);
      worker.postMessage({ type: 'close' }); // finishes the phrase it is checking, then ends
    };
  }, [enabled]);
  const accept = useCallback((samples: Float32Array, session: string) => { workerRef.current?.postMessage({ type: 'audio', session, samples }); }, []);
  /** Call once per finished phrase, with no runs when nothing matched, so the next phrase starts in the right place.
   * `queued`: samples the recogniser has not reached yet; the phrase ended before them. */
  const check = useCallback((id: string, runs: CheckedWord[][], queued: number) => {
    for (const run of runs) for (const word of run) keysRef.current.set(word.ordinal, word.key);
    workerRef.current?.postMessage({ type: 'check', id, queued, runs: runs.map((run) => run.map(({ ordinal, text }) => ({ ordinal, text }))) });
  }, []);
  return { ready, accept, check };
}
