// Word-level recitation audio. Loads assets/recitation-segments/<slug>.json
// lazily and plays ayah audio clipped to a word's [startMs, endMs] segment
// (with a small padding), or the whole ayah when segments are missing.
import { useCallback, useEffect, useRef } from 'react';
import { recitationAudioUrl } from './practice-tools';

const PADDING_MS = 100;

/** practice-tools reciter name → generated segments file (quran.com ids). */
export const SEGMENT_RECITERS: Record<string, { slug: string; reciterId: number }> = {
  'Mishari Al-Afasy': { slug: 'alafasy', reciterId: 7 },
  'Mahmoud Husary (Murattal)': { slug: 'husary', reciterId: 6 },
};

export type SegmentAyah = { url: string; segments: Array<[number, number, number]> };
export type SegmentPack = { audioBase: string; ayahs: Record<string, SegmentAyah> };

const packs = new Map<string, Promise<SegmentPack | null>>();

export function loadSegments(slug: string): Promise<SegmentPack | null> {
  if (!packs.has(slug)) {
    packs.set(slug, fetch(`/recitation-segments/${slug}.json`)
      .then(async (response) => {
        if (!response.ok) return null;
        const data = (await response.json()) as SegmentPack;
        return data && typeof data.audioBase === 'string' && data.ayahs ? data : null;
      })
      .catch(() => null));
  }
  return packs.get(slug)!;
}

/** Computes the clip window; returns null when no segment fits the word. */
export function wordWindow(ayah: SegmentAyah | undefined, position: number): { startSeconds: number; endSeconds: number } | null {
  const segment = ayah?.segments.find(([word]) => word === position);
  if (!segment) return null;
  const [, start, end] = segment;
  return { startSeconds: Math.max(0, (start - PADDING_MS) / 1000), endSeconds: (end + PADDING_MS) / 1000 };
}

/** Word position whose [startMs, endMs] contains `ms`, or null. */
export function wordPositionAt(ayah: SegmentAyah | undefined, ms: number): number | null {
  const hit = ayah?.segments.find(([, start, end]) => ms >= start && ms < end);
  return hit ? hit[0] : null;
}

export function useWordAudio(reciter: string, createAudio: () => HTMLAudioElement = () => new Audio()) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const frameRef = useRef<number>(0);

  const stop = useCallback(() => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    if (audioRef.current) {
      audioRef.current.ontimeupdate = null;
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load?.();
    }
    audioRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  /** Plays one ayah (or one word segment). Resolves when playback ends,
   * rejects on error; callers decide how to handle mic pause/resume. */
  const play = useCallback(async ({ chapterId, verseId, position, from }: { chapterId: number; verseId: number; position?: number; from?: boolean }) => {
    stop();
    const segments = SEGMENT_RECITERS[reciter];
    const pack = segments ? await loadSegments(segments.slug) : null;
    const ayah = pack?.ayahs[`${chapterId}:${verseId}`];
    // `from` plays the ayah from the word's segment to the end; otherwise a
    // position plays just that word's clip.
    const window = position != null ? (wordWindow(ayah, position) ?? null) : null;
    const fromSeconds = from && position != null && ayah
      ? Math.max(0, ((ayah.segments.find(([word]) => word === position)?.[1] ?? 0) - PADDING_MS) / 1000)
      : null;
    const url = ayah ? `${pack!.audioBase}${ayah.url}` : recitationAudioUrl(chapterId, verseId, reciter);
    const audio = createAudio();
    audioRef.current = audio;
    return new Promise<void>((resolve, reject) => {
      let done = false;
      const finish = (failed?: boolean) => {
        if (done) return;
        done = true;
        if (frameRef.current) cancelAnimationFrame(frameRef.current);
        frameRef.current = 0;
        audio.ontimeupdate = null; audio.onended = null; audio.onerror = null;
        audio.pause();
        if (failed) reject(new Error('word audio failed')); else resolve();
      };
      audio.onerror = () => finish(true);
      if (window) {
        const guard = () => {
          if (audioRef.current !== audio) return;
          if (audio.currentTime >= window.endSeconds) { finish(); return; }
          frameRef.current = requestAnimationFrame(guard);
        };
        audio.onloadedmetadata = () => { audio.currentTime = window.startSeconds; };
        audio.ontimeupdate = () => { if (audio.currentTime >= window.endSeconds) finish(); };
        audio.onended = () => finish();
        frameRef.current = requestAnimationFrame(guard);
      } else {
        if (fromSeconds != null) audio.onloadedmetadata = () => { audio.currentTime = fromSeconds; };
        audio.onended = () => finish();
      }
      audio.src = url;
      void audio.play().catch(() => finish(true));
    });
  }, [reciter, createAudio, stop]);

  return { play, stop, hasSegments: reciter in SEGMENT_RECITERS };
}
