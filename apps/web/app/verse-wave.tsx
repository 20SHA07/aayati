import { memo } from 'react';
import { verseWave, type WaveWord } from './verse-wave-shape';

/** Our mark, made from the verse itself: a bar for each word, as tall as the word is long, filling right to left as it is recited. */
export const VerseWave = memo(function VerseWave({ words, className = '' }: { words: WaveWord[]; className?: string }) {
  const bars = verseWave(words);
  if (!bars.length) return null;
  return <span className={`verse-wave ${className}`} dir="rtl" aria-hidden="true">{bars.map((bar, index) => <i key={index} className={bar.state} style={{ height: `${Math.round(bar.height * 100)}%` }} />)}</span>;
});
