// Finds where in the Quran a recitation starts, from the audio itself.
//
// The model's own reading of the first second or two is too rough to look up
// as text ("ال تري ان الل"). Instead the rough reading only nominates
// candidate places, and every candidate is then checked against the audio by
// aligning that passage's words to the per-frame output (ctc-align.mjs).
// The place is locked when one passage explains the audio clearly better than
// every other passage — usually after two or three words, longer for phrases
// that occur in many places.
import { align, buildGraph, frameScores, greedyWords } from './ctc-align.mjs';
import { bareLetters } from './follow-tracker.mjs';

/** Accepted spellings of one Quran word (mirrors orthographicForms + followForms; a test keeps them equal). */
export function quranWordForms(text) {
  const forms = new Set(orthographic(text));
  if (/ـ[ً-ٕٓ-ٟ]*ٔ/.test(text)) for (const form of orthographic(text.replace(/ـ[ً-ٕٓ-ٟ]*ٔ/g, 'ئ'))) forms.add(form);
  if (text.includes('ً')) for (const form of [...forms]) if (form.length > 2 && form.endsWith('ا')) forms.add(form.slice(0, -1));
  for (const form of [...forms]) if (/.ء./.test(form)) for (const seat of 'ؤئا') forms.add(form.replace(/(?<=.)ء(?=.)/, seat));
  return [...forms];
}

function orthographic(text) {
  const expanded = text.replace(/(ه[ـً-ٟ]*)([ۥۦ])/g, '$1').replace(/ۥ/g, 'و').replace(/ۦ/g, 'ي');
  const maqsura = (value) => value.replace(/(ى[ً-ٟ]*)ٰ/g, '$1');
  // Most of these variants are the same text: clean each different one once.
  const variants = new Set();
  const medial = (value) => value.replace(/ى[\u064b-\u065f]*\u0670[\u064b-\u065f\u06d6-\u06ed]*(?=[\u0621-\u063a\u0641-\u064a\u0671])/g, 'ا');
  for (const source of [text, expanded, maqsura(text), maqsura(expanded), medial(text), medial(expanded)]) {
    const modernWaw = source.replace(/و[ً-ٟ]*ٰ/g, 'ا');
    const modernHamza = source.replace(/ٰٓ?ؤ[ً-ٟ]*ا[ْ۟]?$/u, 'اء')
      .replace(/َؤ[ً-ٟ]*ا[ْ۟]?$/u, 'َأ');
    for (const variant of [source, modernWaw, source.replace(/ٰ/g, 'ا'), modernWaw.replace(/ٰ/g, 'ا'), modernHamza, modernHamza.replace(/ٰ/g, 'ا')]) variants.add(variant);
  }
  const forms = new Set();
  for (const variant of variants) forms.add(bareLetters(variant));
  if (/\u064e\u0627[\u06e0\u0652\u06df][\u06d6-\u06dc]*$/u.test(text)) {
    for (const form of [...forms]) if (form.length > 3 && form.endsWith('ا') && !/^[وف]?انا$/u.test(form)) forms.add(form.slice(0, -1));
  }
  forms.delete('');
  return forms;
}

// Letter pairs of a word, for a fuzzy lookup that survives a dropped or
// misheard letter ("خق" still shares "خ…ق" structure with "خلق").
function grams(word) {
  const out = new Set();
  const padded = `^${word}$`;
  for (let i = 0; i + 1 < padded.length; i += 1) out.add(padded.slice(i, i + 2));
  return out;
}

// Said before the recitation itself, and not part of the verse that follows: "I seek
// refuge with Allah…", the basmala, or both. Left out, the first is taken for 16:98 and
// the second for whichever passage holds the same words (2:163 before "…خلق السماوات").
const REFUGE = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'];
const BASMALA = ['بسم', 'الله', 'الرحمن', 'الرحيم'];
const spellings = (words) => words.map((word) => (word === 'الشيطان' ? [word, 'الشيطن'] : [word]));
const OPENERS = [spellings([...REFUGE, ...BASMALA]), spellings(REFUGE)];
// Al-Fatihah's basmala is its first verse, never an opener: its second verse starts here.
const FATIHAH_BODY = 4;
// The words that show an opener was said ("الله" and "من" are everywhere).
const OPENER_GRAMS = ['اعوذ', 'الشيطان', 'الرجيم', 'بسم', 'الرحمن', 'الرحيم'].map(grams);

/** Index of the first heard word after an opener, or -1 when none was heard. */
function afterOpener(heard) {
  let end = -1;
  for (let i = 0; i < heard.length && (end < 0 || i - end <= 3); i += 1) {
    const own = grams(heard[i]);
    if (OPENER_GRAMS.some((other) => { let shared = 0; for (const g of own) if (other.has(g)) shared += 1; return (2 * shared) / (own.size + other.size) >= 0.6; })) end = i;
  }
  return end < 0 ? -1 : end + 1;
}

export class StartFinder {
  /**
   * @param vocabulary from createVocabulary
   * @param {string[]} words the whole Quran, one Uthmani word per entry (quran-reference-v1.json)
   */
  constructor(vocabulary, skeletons, wordStart, words, options = {}) {
    this.vocabulary = vocabulary;
    this.skeletons = skeletons;
    this.wordStart = wordStart;
    // 77,000 words but far fewer different ones: work each out once and share it.
    // One by one this took 7 to 10 s, holding up the voice engine beside it.
    const known = new Map();
    const entries = words.map((word) => {
      let entry = known.get(word);
      if (!entry) { const forms = quranWordForms(word); entry = { forms, grams: grams(forms[0]) }; known.set(word, entry); }
      return entry;
    });
    this.forms = entries.map((entry) => entry.forms);
    this.wordGrams = entries.map((entry) => entry.grams);
    this.minWords = options.minWords ?? 3;          // words the winner must have aligned
    // Lead over the best different passage, in total log-probability over the
    // window: evidence adds up as more is heard, so a long common phrase
    // still has to be outscored by real differences.
    this.margin = options.margin ?? 6;
    // With `short`, two words are enough when they are long and far ahead of every
    // other passage. Measured on 97 verse openings by 3 reciters: found 75 -> 81,
    // 0.3 s sooner, none in the wrong place either way.
    this.shortMargin = options.shortMargin ?? 9; this.shortLetters = options.shortLetters ?? 8;
    this.candidates = options.candidates ?? 60;
    this.span = options.span ?? 14;                 // words aligned per candidate
    // word bigram index: gram -> ordinals whose main spelling contains it
    this.index = new Map();
    this.wordGrams.forEach((own, ordinal) => {
      for (const gram of own) {
        const list = this.index.get(gram);
        if (list) list.push(ordinal); else this.index.set(gram, [ordinal]);
      }
    });
  }

  // Similarity of a heard word to a Quran word, 0..1 (Dice over letter pairs).
  similarity(heard, ordinal) {
    const a = grams(heard), b = this.wordGrams[ordinal];
    let shared = 0; for (const g of a) if (b.has(g)) shared += 1;
    return (2 * shared) / (a.size + b.size);
  }

  /** Candidate start ordinals for the heard words, best first. */
  nominate(heard) {
    const votes = new Map();
    heard.forEach((word, i) => {
      if (word.length < 2) return;
      // Words sharing at least half of the heard word's letter pairs.
      const counts = new Map();
      const own = grams(word);
      for (const gram of own) for (const ordinal of this.index.get(gram) ?? []) counts.set(ordinal, (counts.get(ordinal) ?? 0) + 1);
      for (const [ordinal, shared] of counts) {
        const score = (2 * shared) / (own.size + this.wordGrams[ordinal].size);
        if (score < 0.5) continue;
        // The heard word i usually sits near reference word start + i.
        for (let shift = -1; shift <= 1; shift += 1) {
          const start = ordinal - i + shift;
          if (start < 0) continue;
          votes.set(start, (votes.get(start) ?? 0) + score * (shift === 0 ? 1 : 0.6));
        }
      }
    });
    return [...votes].sort((a, b) => b[1] - a[1]).slice(0, this.candidates).map(([start]) => start);
  }

  /**
   * @returns null while listening, else { start, completed, words } — the first
   *   word of the passage and the last word the audio has finished.
   */
  find(logProbs, frames, { short = false } = {}) {
    const scores = frameScores(this.vocabulary, logProbs, frames);
    const heard = greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, 0, frames - 1).filter((word) => word.length > 0);
    if (heard.length < 2) return null;
    const starts = this.nominate(heard);
    if (!starts.length) return { listening: true, heard };
    // Align each candidate passage (a little before its start, in case the
    // first word was clipped) and score it per frame of speech.
    const results = [];
    for (const start of starts) {
      const first = Math.max(0, start - 2);
      const last = Math.min(this.forms.length, start + this.span);
      const graph = buildGraph(this.vocabulary, this.forms.slice(first, last));
      const result = align(this.vocabulary, graph, scores);
      if (result.completed < 0) continue;
      let spokenFirst = Infinity;
      for (const [word, item] of result.evidence) if (item.emitted > 0 && word < spokenFirst) spokenFirst = word;
      if (!Number.isFinite(spokenFirst)) continue;
      results.push({ start: first + spokenFirst, completed: first + result.completed, score: result.score, words: result.completed - spokenFirst + 1 });
    }
    // The same passages said straight after an opener, and the opener on its own.
    const after = afterOpener(heard);
    if (after >= 0) {
      const alone = align(this.vocabulary, buildGraph(this.vocabulary, OPENERS[0]), scores);
      if (alone.completed >= 0) results.push({ opener: true, start: -1, completed: -100, score: alone.score, words: 0 });
      const next = after < heard.length ? this.nominate(heard.slice(after)) : [];
      if (next.includes(FATIHAH_BODY) && !next.includes(0)) next.push(0);
      for (const start of next) for (const opener of OPENERS) {
        const result = this.alignAfter(opener, start, Math.min(this.forms.length, start + this.span), scores);
        if (result) results.push(result);
      }
    }
    if (!results.length) return { listening: true, heard };
    results.sort((a, b) => b.score - a.score || b.words - a.words);
    const best = results[0];
    if (best.opener) return { listening: true, heard };
    // The runner-up must be a different passage, not the same one entered a word earlier or later.
    const rival = results.find((item) => Math.abs(item.completed - best.completed) > 3);
    const lead = rival ? (best.score - rival.score) * frames : Infinity;
    const letters = () => this.forms.slice(best.start, best.completed + 1).reduce((sum, forms) => sum + forms[0].length, 0);
    const sure = (best.words >= this.minWords && lead >= this.margin)
      || (short && best.words === 2 && lead >= this.shortMargin && letters() >= this.shortLetters);
    return { listening: !sure, heard, best, lead: Number.isFinite(lead) ? lead : null, ...(sure ? { start: best.start, completed: best.completed } : {}) };
  }

  /** Align an opener followed by the words from `start`; null when the audio does not reach them. */
  alignAfter(opener, start, end, scores) {
    if (opener === OPENERS[0] && start === FATIHAH_BODY) return null;
    const result = align(this.vocabulary, buildGraph(this.vocabulary, [...opener, ...this.forms.slice(start, end)]), scores);
    const words = result.completed - opener.length + 1;
    // Only when some of the opener was really heard; without it this is the plain passage.
    if (words < 1 || ![...result.evidence].some(([word, item]) => word < opener.length && item.emitted > 0)) return null;
    return { start, completed: start + words - 1, score: result.score, words, after: true };
  }

  /**
   * The lock comes from the newest few seconds, so on a common opening the
   * true first words may already have left that window. Given per-frame output
   * for everything heard since the reciter began, find the first word of the
   * locked passage that was actually said.
   */
  firstSpoken(logProbs, frames, found, back = 30) {
    // Heard straight after an opener: that is the first word.
    if (found.best?.after) return found.start;
    const scores = frameScores(this.vocabulary, logProbs, frames);
    const first = Math.max(0, found.start - back);
    const graph = buildGraph(this.vocabulary, this.forms.slice(first, found.completed + 1));
    const result = align(this.vocabulary, graph, scores);
    let spoken = Infinity;
    for (const [word, item] of result.evidence) if (item.emitted > 0 && word < spoken) spoken = word;
    let start = Number.isFinite(spoken) && first + spoken <= found.start ? first + spoken : found.start;
    // An opener that has left the newest window must not be forced onto the words before the passage.
    const heard = greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, 0, frames - 1).filter((word) => word.length > 0);
    if (afterOpener(heard) >= 0) {
      let score = result.score;
      for (let from = first; from <= found.start; from += 1) for (const opener of OPENERS) {
        const said = this.alignAfter(opener, from, found.completed + 1, scores);
        if (said && said.completed === found.completed && said.score > score) { score = said.score; start = from; }
      }
    }
    return start;
  }
}
