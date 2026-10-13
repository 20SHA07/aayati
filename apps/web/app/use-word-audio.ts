// Word-level recitation audio. Loads assets/recitation-segments/<slug>.json
// lazily and plays ayah audio clipped to a word's [startMs, endMs] segment
// (with a small padding), or the whole ayah when segments are missing.
// Version-2 packs (QUL surah-by-surah recitations) attach startMs/endMs to
// each ayah: the url is the whole surah file and segments are absolute ms
// inside it, so whole-ayah playback seeks into the file and stops early.
// The reciter picker is catalog-driven: built-in quran.com packs plus
// whatever assets/recitation-segments/catalog.json lists.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isPracticeReciter, practiceReciters, recitationAudioUrl } from './practice-tools';

const PADDING_MS = 100;

/** practice-tools reciter name → generated segments file (quran.com ids). */
export const SEGMENT_RECITERS: Record<string, { slug: string; reciterId: number }> = {
  'Mishari Al-Afasy': { slug: 'alafasy', reciterId: 7 },
  'Mahmoud Husary (Murattal)': { slug: 'husary', reciterId: 6 },
};

export type SegmentAyah = { url: string; segments: Array<[number, number, number]>; startMs?: number; endMs?: number };
export type SegmentPack = { audioBase: string; ayahs: Record<string, SegmentAyah> };
export type SegmentCatalog = {
  version: number;
  reciters: Array<{ slug: string; name: string; style: string | null; audioKind: 'ayah' | 'surah'; hasSegments: boolean; source: string }>;
};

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

const emptyCatalog: SegmentCatalog = { version: 1, reciters: [] };
let catalogRequest: Promise<SegmentCatalog> | undefined;

export function fetchSegmentCatalog(): Promise<SegmentCatalog> {
  return (catalogRequest ??= fetch('/recitation-segments/catalog.json')
    .then(async (response) => {
      if (!response.ok) return emptyCatalog;
      const data = (await response.json()) as SegmentCatalog;
      return data && Array.isArray(data.reciters) ? data : emptyCatalog;
    })
    .catch(() => emptyCatalog));
}

/** Built-in quran.com packs win by name; catalog entries resolve by exact name. */
export function resolveSegmentReciter(reciter: string, catalog: SegmentCatalog | null): { slug: string } | null {
  const built = SEGMENT_RECITERS[reciter];
  if (built) return built;
  const entry = catalog?.reciters.find((item) => item.name === reciter);
  return entry ? { slug: entry.slug } : null;
}

/** Practice reciters first, then catalog names — deduped for picker lists.
 * A catalog entry whose slug a built-in reciter already serves (e.g. the
 * quran.com 'alafasy'/'husary' packs behind 'Mishari Al-Afasy') is the same
 * recording under a different display name, so it merges into that entry. */
export function reciterNames(catalog: SegmentCatalog | null): string[] {
  const names: string[] = practiceReciters.map((reciter) => reciter.name);
  const servedSlugs = new Set(Object.values(SEGMENT_RECITERS).map((item) => item.slug));
  for (const entry of catalog?.reciters ?? []) {
    if (servedSlugs.has(entry.slug)) continue;
    if (!names.includes(entry.name)) names.push(entry.name);
  }
  return names;
}

export function isKnownReciter(name: string, catalog: SegmentCatalog | null): boolean {
  return isPracticeReciter(name) || !!catalog?.reciters.some((entry) => entry.name === name);
}

export type AyahAudio = { url: string; startMs?: number; endMs?: number; ayah?: SegmentAyah };

/** Pack audio always wins when the pack and ayah exist; the everyayah
 * fallback only serves built-in practice reciters. */
export async function resolveAyahAudio(reciter: string, chapterId: number, verseId: number, catalog: SegmentCatalog | null): Promise<AyahAudio> {
  const resolved = resolveSegmentReciter(reciter, catalog);
  const pack = resolved ? await loadSegments(resolved.slug) : null;
  const ayah = pack?.ayahs[`${chapterId}:${verseId}`];
  if (pack && ayah) return { url: `${pack.audioBase}${ayah.url}`, startMs: ayah.startMs, endMs: ayah.endMs, ayah };
  if (!ayah && isPracticeReciter(reciter)) return { url: recitationAudioUrl(chapterId, verseId, reciter) };
  throw new Error('no audio for reciter');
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
  const catalogRef = useRef<SegmentCatalog | null>(null);
  const [, refresh] = useState(0);

  useEffect(() => {
    let active = true;
    void fetchSegmentCatalog().then((value) => {
      if (!active) return;
      catalogRef.current = value;
      refresh((tick) => tick + 1);
    });
    return () => { active = false; };
  }, []);

  const stop = useCallback(() => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    if (audioRef.current) {
      audioRef.current.ontimeupdate = null;
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.onloadedmetadata = null;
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
    const resolved = await resolveAyahAudio(reciter, chapterId, verseId, catalogRef.current);
    const { ayah } = resolved;
    // `from` plays the ayah from the word's segment to the end; otherwise a
    // position plays just that word's clip.
    const wordClip = position != null ? (wordWindow(ayah, position) ?? null) : null;
    const fromSeconds = from && position != null && ayah
      ? Math.max(0, ((ayah.segments.find(([word]) => word === position)?.[1] ?? 0) - PADDING_MS) / 1000)
      : null;
    // Surah packs: whole-ayah playback seeks to the ayah's offset inside the
    // surah file and stops at its end; `from` mode ends there too.
    const seekSeconds = wordClip?.startSeconds ?? fromSeconds ?? (ayah?.startMs != null ? ayah.startMs / 1000 : null);
    const endSeconds = wordClip?.endSeconds ?? (ayah?.endMs != null ? ayah.endMs / 1000 : null);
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
      if (endSeconds != null) {
        const guard = () => {
          if (audioRef.current !== audio) return;
          if (audio.currentTime >= endSeconds) { finish(); return; }
          frameRef.current = requestAnimationFrame(guard);
        };
        if (seekSeconds != null) audio.onloadedmetadata = () => { audio.currentTime = seekSeconds; };
        audio.ontimeupdate = () => { if (audio.currentTime >= endSeconds) finish(); };
        audio.onended = () => finish();
        frameRef.current = requestAnimationFrame(guard);
      } else {
        if (seekSeconds != null) audio.onloadedmetadata = () => { audio.currentTime = seekSeconds; };
        audio.onended = () => finish();
      }
      audio.src = resolved.url;
      void audio.play().catch(() => finish(true));
    });
  }, [reciter, createAudio, stop]);

  return useMemo(() => ({ play, stop, get hasSegments() { return resolveSegmentReciter(reciter, catalogRef.current) != null; } }), [play, stop, reciter]);
}
