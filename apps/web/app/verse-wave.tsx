import { memo, useEffect, useRef, useState } from 'react';
import { verseWave, type WaveWord } from './verse-wave-shape';
import { voiceMeter, type VoiceBeat } from './voice-shape';

const LIVE_BARS = 28;

/** Our mark, made from the verse itself: a bar for each word, as tall as the word is long, filling right to left as it is recited. */
export const VerseWave = memo(function VerseWave({ words, className = '' }: { words: WaveWord[]; className?: string }) {
  const bars = verseWave(words);
  // While the microphone is open in the reader, the wave is the reciter's voice:
  // taller when louder, higher or lower with their pitch, newest at the left.
  const [hearing, setHearing] = useState(false);
  const live = useRef<HTMLSpanElement>(null);
  const beats = useRef<VoiceBeat[]>([]);
  const wanted = bars.some((bar) => bar.state !== 'ahead');
  useEffect(() => {
    if (!wanted || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stop = voiceMeter.listen((beat) => {
      beats.current = beat ? [...beats.current.slice(1 - LIVE_BARS), beat] : [];
      setHearing(beat !== null);
      const items = live.current?.children;
      if (!items) return;
      for (let index = 0; index < items.length; index++) {
        const item = items[index] as HTMLElement;
        const past = beats.current[beats.current.length - items.length + index];
        item.style.height = `${Math.round((past?.loud ?? 0) * 70)}%`;
        item.style.translate = `0 ${Math.round((past?.tone ?? 0) * -6)}px`;
        item.style.opacity = past?.loud ? '1' : '.35';
      }
    });
    return () => { stop(); setHearing(false); };
  }, [wanted]);
  if (!bars.length) return null;
  if (hearing && wanted) return <span key="live" ref={live} className={`verse-wave ${className}`} dir="rtl" aria-hidden="true">{Array.from({ length: LIVE_BARS }, (_, index) => <i key={index} className="said" style={{ height: 0, transition: 'height .09s linear, translate .09s linear' }} />)}</span>;
  return <span className={`verse-wave ${className}`} dir="rtl" aria-hidden="true">{bars.map((bar, index) => <i key={index} className={bar.state} style={{ height: `${Math.round(bar.height * 100)}%` }} />)}</span>;
});
