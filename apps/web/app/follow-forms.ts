import { orthographicForms } from '@hifz/recitation-core';

// A hamza written on a tatweel (شَيۡـًٔا) is heard and often spelt on a yeh seat (شيئا).
const SEATED_HAMZA = /ـ[ً-ٕٓ-ٟ]*ٔ/g;

/**
 * Spellings the follow engine accepts for one Quran word: the reader's own
 * accepted forms, the hamza-on-yeh spelling of a hamza written on a tatweel,
 * and each form without the alif that only carries a final "-an" (شَيْـًٔا is
 * heard as شيئ + n, and the speech model often leaves the silent alif out).
 * A bare hamza inside a word (رُءْيَاكَ, يَسْتَهْزِءُونَ) is also accepted on the seat
 * ordinary spelling gives it, which is how the model writes it (12:5 was always flagged).
 * Mirrored by quranWordForms in public/offline-recitation/follow/start-finder.mjs.
 */
export function followForms(text: string): string[] {
  const forms = new Set(orthographicForms(text));
  if (SEATED_HAMZA.test(text)) for (const form of orthographicForms(text.replace(SEATED_HAMZA, 'ئ'))) forms.add(form);
  SEATED_HAMZA.lastIndex = 0;
  if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1));
  for (const form of [...forms]) if (/.ء./.test(form)) for (const seat of 'ؤئا') forms.add(form.replace(/(?<=.)ء(?=.)/, seat));
  return [...forms];
}
