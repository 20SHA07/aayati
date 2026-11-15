import { orthographicForms } from '@hifz/recitation-core';

/**
 * Spellings the follow engine accepts for one Quran word: the reader's own
 * accepted forms, plus the form without the alif that only carries a final
 * "-an" (شَيْـًٔا is heard as شيئ + n, and the speech model often leaves the
 * silent alif out).
 */
export function followForms(text: string): string[] {
  const forms = new Set(orthographicForms(text));
  if (text.includes('\u064b')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1));
  return [...forms];
}
