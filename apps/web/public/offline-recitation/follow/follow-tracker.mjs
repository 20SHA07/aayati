// Position logic on top of ctc-align: keeps "the last word the reciter
// finished" as audio windows arrive, and reports each newly reached word with
// how well the audio fitted it.
import { align, buildGraph, frameScores, greedyWords } from './ctc-align.mjs';

export const FRAME_SECONDS = 0.08;
const UNHEARD = -99;

export class Follower {
  /**
   * @param vocabulary from createVocabulary
   * @param {string[]} skeletons bare-letter text per token id
   * @param {boolean[]} wordStart token begins a word
   */
  constructor(vocabulary, skeletons, wordStart, options = {}) {
    this.vocabulary = vocabulary;
    this.skeletons = skeletons;
    this.wordStart = wordStart;
    this.back = options.back ?? 28;
    this.ahead = options.ahead ?? 14;
    // Nobody recites faster than this; fewer seconds than words * this
    // between two heard words means the words in between were not said.
    this.minWordSeconds = options.minWordSeconds ?? 0.15;
    this.heardUntil = null;        // end time of the last word with audio of its own
    this.nominalWordSeconds = options.nominalWordSeconds ?? 0.6;
    this.clearSpeech = options.clearSpeech ?? -0.25;
    this.stallClarity = 0; this.stallFrames = 0;
    // Stepping over this many words or more with no audio of their own is only
    // believed when seen on two updates running: thin evidence (a short window on
    // a slow device) can match a word that also occurs further on.
    this.leapWords = options.leapWords ?? 2;
    this.leapHeard = options.leapHeard ?? 3; this.leapLong = options.leapLong ?? 12;
    // Heard letters a leap must land on: short common words turn up everywhere.
    this.leapLetters = options.leapLetters ?? 8; this.leapFit = options.leapFit ?? -0.5;
    this.leapPerWord = options.leapPerWord ?? 2;  // extra landing letters needed per word stepped over beyond the first four
    this.leapOverlap = options.leapOverlap ?? 0.5;  // seconds a leap's landing words may overlap audio already credited
    // After this long a gap, stepping over even one word needs the same proof: the
    // reciter may have begun another passage that shares a phrase with the next
    // verse ("O you who believe" shown as 14:23's "...those who believe", 2026-12-23).
    // Part of the gap must be silence: a slow reciter's wrong word can fill two seconds.
    this.leapPause = options.leapPause ?? 2; this.leapQuiet = options.leapQuiet ?? 1;
    this.pausedAt = null;          // the position a pause was seen at: the silence itself soon leaves the window
    this.leapTarget = null; this.leapVotes = 0;
    this.lostLetters = options.lostLetters ?? 4; this.clearFit = options.clearFit ?? -0.3;
    this.lastClear = null;         // the last word, if it was heard clearly
    // Another word said in place of one with no audio of its own: its letters, how sure
    // the model must be of its reading, and how much of the expected word may be in it.
    this.insteadLetters = options.insteadLetters ?? 3; this.insteadSure = options.insteadSure ?? -0.3; this.insteadShare = options.insteadShare ?? 0.6; this.insteadSeen = options.insteadSeen ?? 2;
    this.insteadHeld = options.insteadHeld ?? 10;  // frames without a new letter after which the newest word is taken as finished
    this.instead = null;           // such a word, seen while waiting: { ordinal, word, seen }
    // Real re-reads land on words that fit perfectly (0.00 in the 2026-11-22
    // recording); the false one, other audio resembling an earlier verse, fit -0.57.
    this.backFit = options.backFit ?? -0.3;
    this.backSure = options.backSure ?? -0.6;
    // A word counts only beside one heard clearly: this many letters and this fit.
    this.goodLetters = options.goodLetters ?? 2; this.goodFit = options.goodFit ?? -0.5; this.maxUnsure = options.maxUnsure ?? 1; this.goodShare = options.goodShare ?? 0.5;
    this.unsure = this.maxUnsure;  // poorly heard words credited since the last clear one
    this.voicedFrames = options.voicedFrames ?? 2;      // spoken frames needed in the newest two seconds
    this.base = 0;                 // absolute ordinal of forms[0]
    this.forms = [];
    this.position = -1;            // absolute ordinal of the last finished word
    this.backVotes = 0;
    this.backTarget = null;
    this.graphKey = '';
    this.graph = null;
  }

  /** Accepted spellings for a run of words starting at absolute ordinal `base`. */
  setWords(base, forms) { this.base = base; this.forms = forms; this.graphKey = ''; }
  /** The reciter is about to say the word after `ordinal`. */
  setPosition(ordinal) { this.position = ordinal; this.instead = null; this.pausedAt = null; this.lastClear = null; this.unsure = this.maxUnsure; this.backVotes = 0; this.backTarget = null; this.heardUntil = null; this.stallClarity = 0; this.stallFrames = 0; this.leapTarget = null; this.leapVotes = 0; }
  get loadedEnd() { return this.base + this.forms.length; }

  /**
   * @param {Float32Array} logProbs [frames * vocabularySize] for one window
   * @param {number} frames
   * @param {number} windowEnd seconds of audio heard so far
   * @returns {{ reached: {ordinal:number, time:number, fit:number, emitted:number, heard:string[]}[], position:number, inside:number|null, insideFraction:number, voiced:boolean, wentBack:boolean }}
   */
  update(logProbs, frames, windowEnd) {
    const scores = frameScores(this.vocabulary, logProbs, frames);
    // Follow only while someone is speaking: a silent tail carries no evidence.
    // The model commits to a sound about a second late, so look back two.
    const recent = Math.min(frames, Math.round(2 / FRAME_SECONDS));
    let spoken = 0;
    for (let t = frames - recent; t < frames; t += 1) if (this.vocabulary.tokenSkeleton[scores.bestToken[t]] >= 0) spoken += 1;
    const voiced = spoken >= this.voicedFrames;
    // A sound held for seconds brings no new letters either. Letters heard since the
    // last credited word are still evidence for the next ones, however long ago.
    const windowStart = windowEnd - frames * FRAME_SECONDS;
    let unread = 0;
    if (!voiced && this.heardUntil !== null) {
      for (let t = Math.max(0, Math.ceil((this.heardUntil - windowStart) / FRAME_SECONDS)); t < frames; t += 1) if (this.vocabulary.tokenSkeleton[scores.bestToken[t]] >= 0) unread += 1;
    }
    // How clearly the newest second was heard (0 = certain), over its spoken frames.
    let clarity = 0, clarityFrames = 0;
    for (let t = Math.max(0, frames - Math.round(1 / FRAME_SECONDS)); t < frames; t += 1) {
      if (this.vocabulary.tokenSkeleton[scores.bestToken[t]] >= 0) { clarity += scores.best[t]; clarityFrames += 1; }
    }
    const idle = { reached: [], position: this.position, inside: null, insideFraction: 0, voiced, wentBack: false };
    if ((!voiced && unread < this.voicedFrames) || !this.forms.length) return idle;

    const first = Math.max(this.base, this.position + 1 - this.back);
    const last = Math.min(this.loadedEnd, this.position + 1 + this.ahead);
    if (last <= first) return idle;
    const key = `${first}:${last}`;
    if (key !== this.graphKey) { this.graph = buildGraph(this.vocabulary, this.forms.slice(first - this.base, last - this.base)); this.graphKey = key; }
    const result = align(this.vocabulary, this.graph, scores, { prefer: this.position + 1 - first, pull: 0.02 });
    let done = first + result.completed;       // absolute ordinal of the last finished word
    const clearlyBefore = (ordinal) => {
      const item = result.evidence.get(ordinal - 1 - first);
      return !!item && (item.fit - item.bestFit) / (item.last - item.first + 1) > this.clearFit;
    };
    const describe = (ordinal) => {
      const item = result.evidence.get(ordinal - first);
      // Passed without any audio of its own (the alignment restarted beyond
      // it). Whether that is a skip is decided below from how much time passed.
      if (!item) return { ordinal, time: windowEnd, fit: 0, sure: 0, emitted: 0, heard: [], unheard: true };
      const count = item.last - item.first + 1;
      return {
        ordinal,
        time: windowStart + (item.last + 1) * FRAME_SECONDS,
        // 0 = the expected word is exactly what the model heard; more negative = worse.
        fit: (item.fit - item.bestFit) / count,
        // How sure the model is of its own reading there (0 = certain).
        sure: item.bestFit / count,
        emitted: item.emitted,
        // The worst single letter-group of the word (0 = every one as good as the model's best).
        worst: item.worst,
        // The same for letters said that the word does not have: inside it, and between it and the word before.
        // Only after a word this window heard clearly: other speech before the first word
        // it knows, or the rest of a wrong word, would otherwise count against this one.
        ...(clearlyBefore(ordinal) ? { extra: item.extra, before: item.before, added: item.beforeFrom < 0 ? [] : greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, item.beforeFrom, item.first - 1) } : {}),
        // [seconds, share of the word's letters said] each time a token was committed.
        marks: item.marks.map(([t, share]) => [windowStart + (t + 0.5) * FRAME_SECONDS, share]),
        heard: greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, item.first, item.last),
      };
    };
    const out = { reached: [], position: this.position, inside: result.insideWord == null ? null : first + result.insideWord, insideFraction: result.insideFraction, insideRest: result.insideRest, voiced, wentBack: false,
      finished: done,                 // the last word this window completes, credited or not
      evidence: (ordinal) => (result.evidence.has(ordinal - first) ? describe(ordinal) : null),
      // What the model itself reads in the audio after `time`, and how sure it is.
      heardSince: (time) => {
        const from = Math.max(0, Math.round((time - windowStart) / FRAME_SECONDS));
        let sum = 0, count = 0;
        for (let t = from; t < frames; t += 1) if (this.vocabulary.tokenSkeleton[scores.bestToken[t]] >= 0) { sum += scores.best[t]; count += 1; }
        return { words: greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, from, frames - 1), sure: count ? sum / count : -Infinity };
      } };
    // The longest stretch between two times in which the model reads no letters: its length in seconds and the frame it ends at.
    const quietBetween = (from, to) => {
      let longest = 0, run = 0, end = 0;
      const last = Math.min(frames, Math.round((to - windowStart) / FRAME_SECONDS));
      for (let t = Math.max(0, Math.round((from - windowStart) / FRAME_SECONDS)); t < last; t += 1) {
        run = this.skeletons[scores.bestToken[t]] ? 0 : run + 1;
        if (run > longest) { longest = run; end = t + 1; }
      }
      return { seconds: longest * FRAME_SECONDS, end };
    };
    // A leap over several words nobody was heard saying: wait to see it again.
    let leaping = false;
    if (done > this.position) {
      // Words with no audio of their own, or only a poor match, count as unheard.
      let unheard = 0; let firstHeard = null;
      for (let ordinal = this.position + 1; ordinal <= done; ordinal += 1) {
        if (!result.evidence.has(ordinal - first)) { unheard += 1; continue; }
        const word = describe(ordinal);
        if (word.heard.length === 0 || word.fit <= this.leapFit) unheard += 1;
        else firstHeard ??= { ordinal, start: word.time - this.nominalWordSeconds, last: result.evidence.get(ordinal - first).last };   // its own start may have swallowed other speech
      }
      let afterPause = false;
      if (this.heardUntil !== null && firstHeard !== null && firstHeard.ordinal > this.position + 1 && firstHeard.start - this.heardUntil >= this.leapPause) {
        // One word said before the landing one is a wrong word in the expected one's place, not another passage.
        const quiet = quietBetween(this.heardUntil, firstHeard.start);
        const said = greedyWords(this.vocabulary, scores, this.skeletons, this.wordStart, quiet.end, firstHeard.last).length;
        afterPause = this.pausedAt === this.position || (said !== 2 && quiet.seconds >= this.leapQuiet);
      }
      if (afterPause) this.pausedAt = this.position;
      if (unheard >= this.leapWords || afterPause) {
        this.leapVotes = this.leapTarget !== null && Math.abs(this.leapTarget - done) <= 2 ? this.leapVotes + 1 : 1;
        this.leapTarget = done;
        // One lucky short word (a "fihi" that also sits in another verse) must not
        // carry the reciter over everything before it: the words it lands on
        // have to be clearly heard, at least `leapHeard` of them.
        let landed = 0;
        let letters = 0;
        let earliest = Infinity;
        for (let ordinal = this.position + 1; ordinal <= done; ordinal += 1) {
          const item = result.evidence.get(ordinal - first);
          if (!item) continue;
          const word = describe(ordinal);
          if (word.heard.length > 0 && word.fit > this.leapFit) { landed += 1; letters += Math.min(word.heard.join('').length, Math.max(...this.forms[ordinal - this.base].map((form) => form.length))); earliest = Math.min(earliest, windowStart + item.first * FRAME_SECONDS); }
        }
        // The landing words cannot sit on audio that was already credited to
        // earlier words: that is the same speech explained a second way (a
        // wrong word followed by a phrase that also ends another verse), not a
        // reciter who skipped ahead. Once newer audio follows, the claim holds.
        const reexplains = this.heardUntil !== null && earliest < this.heardUntil - this.leapOverlap;
        // The further it claims to leap, the more clearly heard letters it must land on: two chance matches cannot carry the reciter over a whole page.
        // Two long words count as much as three short ones: fast speech merges the short ones away.
        const enough = landed >= this.leapHeard || (landed === this.leapHeard - 1 && letters >= this.leapLong);
        // A single word stepped over after a pause needs the proof but not the second look: waiting blurs what was said in its place.
        leaping = (unheard >= this.leapWords && this.leapVotes < 2) || !enough || letters < this.leapLetters + this.leapPerWord * Math.max(0, unheard - 4) || reexplains;
      }
    }
    // Remember another word said where the next one should be, before the window moves past it.
    if (this.heardUntil !== null) {
      const ordinal = this.position + 1, seen = this.instead?.ordinal === ordinal ? this.instead.seen : 0;
      const { word, own } = this.saidInstead(ordinal, scores, windowStart, frames - 1, true);
      if (word) this.instead = { ordinal, word, seen: seen + 1 };
      else if (own || !seen || windowStart <= this.heardUntil) this.instead = null;
    }
    if (done <= this.position) { this.leapVotes = 0; this.leapTarget = null; }
    // Without new speech only going forward is believed: old audio is no sign of a re-read.
    if (!voiced && done <= this.position) {
      // ...but a word begun since the last credited one may be the reciter's last, read only now.
      const started = result.insideWord === null || first + result.insideWord !== this.position + 1 ? null : out.evidence(this.position + 1);
      return started ? { ...idle, unread: { inside: started.ordinal, insideRest: result.insideRest, item: started } } : idle;
    }
    if (leaping) {
      // not believed yet: no progress on this update
    } else if (done > this.position) {
      this.leapVotes = 0; this.leapTarget = null;
      for (let ordinal = this.position + 1; ordinal <= done; ordinal += 1) out.reached.push(describe(ordinal));
      // Nothing is credited on poor evidence alone. Noise, a hum, or a different
      // verse still lines up with a few short words of the expected text, so a
      // word counts only beside one that was clearly heard: words before the last
      // clear one are kept (a merged or slurred word), and after it at most
      // `maxUnsure` in a row (a real slip is one word, then the reciter goes on).
      let lastGood = -1;
      for (let i = 0; i < out.reached.length; i += 1) {
        const item = out.reached[i];
        // At least half the word's own letters, in order: a hum reads as a stray "an", which also ends many longer words.
        if (!item.unheard && item.fit > this.goodFit && this.clearlyHeard(item)) lastGood = i;
      }
      let unsure = lastGood >= 0 ? 0 : this.unsure;
      let keep = lastGood + 1;
      while (keep < out.reached.length && unsure < this.maxUnsure) { keep += 1; unsure += 1; }
      // Another word seems to be said where a word without audio of its own should be: judge
      // that when the word after it has been heard, not on speech still under way.
      const another = (ordinal) => this.heardUntil !== null && this.saidInstead(ordinal, scores, windowStart, frames - 1, false).word !== null;
      while (keep > 0 && out.reached[keep - 1].unheard && another(out.reached[keep - 1].ordinal)) { keep -= 1; unsure = Math.max(0, unsure - 1); }
      this.unsure = unsure;
      out.reached.length = keep;
      done = keep > 0 ? out.reached[keep - 1].ordinal : this.position;
      // A run of words with no audio of their own, between two words that
      // were heard: if there was not even time to say them, they were skipped
      // (a missed verse). If there was time, the tracker lost its place on
      // unclear audio and they keep the benefit of the doubt.
      for (let i = 0; i < out.reached.length; i += 1) {
        // What is left of a wrong word noted earlier can still be aligned, badly, to the expected one.
        const badly = out.reached[i];
        if (!badly.unheard && badly.fit <= this.goodFit && this.instead?.ordinal === badly.ordinal && this.instead.seen >= this.insteadSeen && !this.sharesOwn(badly.ordinal, badly.heard.join(''))) {
          badly.fit = UNHEARD; badly.heard = [this.instead.word]; badly.instead = true;
        }
        if (!out.reached[i].unheard) { this.heardUntil = out.reached[i].time; this.lastClear = out.reached[i].heard.length > 0 && out.reached[i].fit > this.clearFit ? out.reached[i].ordinal : null; continue; }
        let j = i; while (j < out.reached.length && out.reached[j].unheard) j += 1;
        const next = j < out.reached.length ? result.evidence.get(out.reached[j].ordinal - first) : null;
        // Where the next heard word ends is reliable; where it starts is not
        // (a window can open in the middle of it). Allow it a nominal length.
        const nextStart = next ? windowStart + (next.last + 1) * FRAME_SECONDS - this.nominalWordSeconds : windowEnd;
        // A start before the window began is only known to be "at least this
        // late": the gap measured from it is a lower bound, which proves nothing
        // about whether there was time to say the words (a short window on a slow
        // device cuts earlier audio off). Such a gap never counts as a skip.
        const clamped = next && nextStart < windowStart;
        const resumed = next ? Math.max(windowStart, nextStart) : windowEnd;
        // Time running backwards means this alignment cannot be trusted either way.
        const gap = this.heardUntil === null ? null : resumed - this.heardUntil;
        // Clear speech that fitted none of the expected words while the
        // tracker waited means the reciter said something else: also a skip.
        // Only time is trusted: a pause, a slow start or a word the model
        // merged into its neighbour all leave a word without audio of its own,
        // but none of them leave less time than it takes to say the words.
        let skipped = !clamped && gap !== null && gap > -0.2 && gap < (j - i) * this.minWordSeconds;
        // A long word with nothing heard between two clearly heard words was skipped,
        // however long the pause: a word that is said leaves some of its letters.
        if (!skipped && !clamped && next && j - i === 1 && gap !== null && gap > -0.2 && this.lastClear === out.reached[i].ordinal - 1) {
          const after = describe(out.reached[j].ordinal);
          const letters = this.forms[out.reached[i].ordinal - this.base]?.[0]?.length ?? 0;
          skipped = letters >= this.lostLetters && after.heard.length > 0 && after.fit > this.clearFit;
        }
        for (let k = i; k < j; k += 1) { out.reached[k].fit = skipped ? UNHEARD : 0; out.reached[k].time = resumed; }
        // There was time to say it, but another word was clearly said in that time:
        // read now, or while waiting if a slow reciter's window has moved past it since.
        if (this.heardUntil !== null) for (let k = i; k < j; k += 1) {
          const { ordinal } = out.reached[k];
          const now = j - i === 1 ? this.saidInstead(ordinal, scores, windowStart, next ? next.last : frames - 1, !next) : { word: null, own: false };
          const word = now.own ? null : now.word ?? (this.instead?.ordinal === ordinal && this.instead.seen >= this.insteadSeen ? this.instead.word : null);
          if (word) { out.reached[k].fit = UNHEARD; out.reached[k].heard = [word]; out.reached[k].instead = true; }
        }
        i = j - 1;
      }
      this.position = done; this.backVotes = 0; this.backTarget = null;
      if (keep > 0) { this.stallClarity = 0; this.stallFrames = 0; }
    } else if (done < this.position - 1) {
      // Going back (a re-read) must be seen twice running before it is believed.
      // ...and the words it lands on must be clearly heard: unclear audio can
      // look like any earlier passage.
      const landed = [done, done - 1].filter((ordinal) => ordinal >= first).map(describe);
      const clear = landed.length > 0 && landed.every((item) => !item.unheard && item.heard.length > 0 && item.fit > this.backFit && item.sure > this.backSure);
      this.backVotes = !clear ? 0 : this.backTarget !== null && Math.abs(this.backTarget - done) <= 2 ? this.backVotes + 1 : 1;
      this.backTarget = clear ? done : null;
      if (this.backVotes >= 2) {
        out.reached.push(describe(done)); out.wentBack = true;
        // After a jump back the clock between words is not comparable.
        this.heardUntil = null; this.unsure = 0;
        this.position = done; this.backVotes = 0; this.backTarget = null;
      }
    } else { this.backVotes = 0; this.backTarget = null; }
    // No progress on this update: remember how clear the speech was meanwhile.
    if (!out.reached.length) { this.stallClarity += clarity; this.stallFrames += clarityFrames; }
    out.position = this.position;
    out.voiced = voiced || out.reached.length > 0;
    return out;
  }

  /**
   * What the model read after the last credited word, in the place of word `ordinal`
   * which has no audio of its own. `word` is a clearly read word that is not a repeat
   * or a piece of a neighbour, or null; `own` tells that it may have been the word itself.
   * `waiting`: the word after it has not been heard yet, so the reading may run on into the next few.
   */
  saidInstead(ordinal, scores, windowStart, to, waiting) {
    const forms = (at) => this.forms[at - this.base] ?? [];
    const from = Math.round((this.heardUntil - windowStart) / FRAME_SECONDS);
    const words = readWords(this.vocabulary, scores, this.skeletons, this.wordStart, Math.max(0, from), to);
    if (waiting && words.length && scores.frames - words.at(-1).last < this.insteadHeld) words.pop();   // still being said
    const letters = words.map((item) => item.word).join('');
    if (this.sharesOwn(ordinal, letters)) return { word: null, own: true };
    if (from < -1) words.shift();                 // its beginning may be outside the window: no proof of another word
    const near = [...forms(ordinal)];
    for (let at = ordinal - 10; at <= ordinal + (waiting ? 3 : 1); at += 1) if (at !== ordinal) near.push(...forms(at));
    return { word: words.find(({ word, sure }) => word.length >= this.insteadLetters && sure > this.insteadSure && !soundsLike(word, near))?.word ?? null, own: false };
  }

  /** So many of the word's own letters are in `letters`, in order, that it may have been said. */
  sharesOwn(ordinal, letters) { return (this.forms[ordinal - this.base] ?? []).some((form) => sharedLetters(form, letters) >= Math.max(1, this.insteadShare * form.length)); }

  /** Enough of the word's own letters were heard to count as that word. */
  clearlyHeard(item) {
    const heard = item.heard.join('');
    return heard.length >= this.goodLetters && (this.forms[item.ordinal - this.base] ?? [])
      .some((form) => sharedLetters(form, heard) >= Math.max(Math.min(this.goodLetters, form.length), this.goodShare * form.length));
  }
}

// The model's own reading of a stretch, word by word, with how sure it is of each (0 = certain).
function readWords(vocabulary, scores, skeletons, wordStart, first, last) {
  const words = [];
  let previous = -1;
  for (let t = first; t <= last; t += 1) {
    const id = scores.bestToken[t], letters = vocabulary.tokenSkeleton[id];
    if (letters >= 0) {
      if (letters !== previous && (wordStart[id] || !words.length)) words.push({ word: '', sum: 0, count: 0, last: t });
      const item = words.at(-1);
      if (letters !== previous) item.word += skeletons[id];
      item.sum += scores.best[t]; item.count += 1; item.last = t;
    }
    previous = letters;
  }
  return words.map(({ word, sum, count, last: end }) => ({ word, sure: sum / count, last: end }));
}

// How many letters of `a` appear in `b` in the same order.
function sharedLetters(a, b) {
  let row = new Array(b.length + 1).fill(0);
  for (const letter of a) {
    const next = [0];
    for (let j = 1; j <= b.length; j += 1) next.push(letter === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]));
    row = next;
  }
  return row[b.length];
}

// One letter added, dropped or changed: close enough to be the model's own slip.
function withinOneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

/** `heard` is `form`, or the beginning or end of it, give or take a letter. */
export function soundsLike(heard, forms) {
  return forms.some((form) => form.startsWith(heard) || form.endsWith(heard) || (form.length >= 4 && (withinOneEdit(heard, form) || heard.startsWith(form))));
}

// Same letters-only reduction the reader applies to Quran words
// (normalizeArabic in @hifz/recitation-core); a test keeps the two equal.
const MARKS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const NOT_LETTERS = /[^ء-غف-يٮ-ٯٱ-ۓۺ-ۼ]/g;
export function bareLetters(text) {
  return text.replace(/ۧ/g, 'ي').replace(/ۨ/g, 'ن').normalize('NFKC')
    .replace(MARKS, '').replace(/ـ/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ی/g, 'ي').replace(/ک/g, 'ك')
    .replace(/ءا/g, 'ا').replace(NOT_LETTERS, '');
}

/** tokens.txt ("token<TAB or space>id" per line, blank last) -> skeleton vocabulary inputs. */
export function parseTokens(text) {
  const tokens = text.split(/\r?\n/).filter(Boolean).map((line) => line.replace(/[\t ]\d+$/, ''));
  const blank = tokens.length - 1;
  return {
    skeletons: tokens.map((token, id) => (id === blank ? '' : bareLetters(token.replace(/▁/g, '')))),
    wordStart: tokens.map((token) => token.startsWith('▁')),
  };
}

// Before these letters a noon keeps its own sound (hamza is written as alif here), or turns to meem.
// Said by a reciter around the verses without being part of them: the opening
// formulas, and ameen. Never reported as an added word.
const FORMULAS = ['بسم', 'الله', 'الرحمن', 'الرحيم', 'اعوذ', 'بالله', 'من', 'الشيطان', 'الشيطن', 'الرجيم', 'السميع', 'العليم', 'امين', 'اامين', 'صدق', 'العظيم'];

const CLEAR_NOON = new Set(['ا', 'ء', 'ه', 'ع', 'ح', 'غ', 'خ', 'ب']);

/**
 * Turns the follower's word-by-word findings into the partial/final
 * transcripts the reader already understands. A word the audio fits is
 * reported as the expected word; a word it does not fit is reported as what
 * the model actually heard there (possibly nothing, for a skipped word), so
 * the reader's existing rules decide whether to stop the reciter.
 */
export class FollowSession {
  constructor(follower, options = {}) {
    this.follower = follower;
    this.settleSeconds = options.settleSeconds ?? 1.2;   // a word is judged once this much audio follows it
    this.fitThreshold = options.fitThreshold ?? -2.2;    // below this the audio does not say the expected word
    // A word with nothing heard in its place is only called skipped on much
    // stronger evidence: thin audio (a stalled device, a very short word) also
    // leaves a word with no letters of its own.
    this.skipThreshold = options.skipThreshold ?? -6;
    // A different word is only reported when the model is sure of what it
    // heard instead; an unsure reading (fast or unclear speech) gets the
    // benefit of the doubt.
    this.sureThreshold = options.sureThreshold ?? -0.3;
    this.shortSureThreshold = options.shortSureThreshold ?? -0.2;
    // One wrong letter in a word that is otherwise heard well hides in the word's
    // average fit but not in its single worst letter-group. A word is flagged
    // when that, in the best light any audio window showed it, is below
    // worstThreshold (null = off). Short words are too easily misheard to judge this way.
    // Chosen on 72 replays (3 reciters, 12 passages, 61 near misses, 1,851 correct
    // words): near misses caught 6 -> 28 of 61 for 2 more wrongly flagged words.
    // Loosened from -8 / five letters / -0.8 after 90 professional replays (3
    // reciters, 4,135 correct words, 281 near misses): caught 93 -> 170 for 5
    // more wrong flags; on the user's 22 recordings 32 -> 44 of 64 for 7 more.
    // Alone the worst letter also flags words whose ending the model hears wrong
    // (33:35's long run of -at/-in endings), which the average fit being
    // good (above worstFit) rules out.
    // worstMinLetters, the two sure thresholds and settleSeconds: re-tuned 2026-12-23 for the
    // 20-reciter model on 21 of the user's recordings and 36 professional clips:
    // swapped words caught 367 -> 386 of 436, near misses 218 -> 227 of 348,
    // correct words wrongly flagged 27 -> 26.
    this.worstThreshold = options.worstThreshold === undefined ? -6 : options.worstThreshold;
    this.worstMinLetters = options.worstMinLetters ?? 3;
    this.worstSure = options.worstSure ?? -0.5;
    this.worstFit = options.worstFit ?? -0.4;
    // Letters or a word the reciter added (null = off): how far the text is from explaining them.
    this.extraThreshold = options.extraThreshold === undefined ? -3 : options.extraThreshold;
    this.addedThreshold = options.addedThreshold === undefined ? -4 : options.addedThreshold;
    this.addedLetters = options.addedLetters ?? 3;
    this.fitGood = options.fitGood ?? -0.5;
    this.faintEnding = options.faintEnding ?? -3;        // how far an unread -een/-oon before a pause may be from heard
    this.finalWords = options.finalWords ?? 5;
    this.pauseUpdates = options.pauseUpdates ?? 2;
    // A wrong last word is reported at a pause, or after this many updates.
    this.strayUpdates = options.strayUpdates ?? 4;
    this.strayMinSure = options.strayMinSure ?? -0.6;
    // The first word the reader wants to hear about. A reciter who starts again
    // from further back is followed through those words, but the reader does not
    // know them: a transcript that opens with them cannot be placed.
    this.floor = options.floor ?? -Infinity;
    this.utterance = 0;
    this.words = [];              // current utterance: { ordinal, time, fit, heard, settled }
    this.lastText = null;
    this.quiet = 0;
    this.freeText = '';
    this.nearly = null;           // the next word, heard but for its last letter
    this.full = null;             // the next word, read to its end by a quick look (lead.mjs)
    this.stray = null;            // a word said that is not the next one: { position, word, seen, reported }
    this.lastSaid = null;         // the last word already given out as final
    this.wrong = null;            // the word a mistake was reported at and has not been said right since: { ordinal, time }
    this.clearUntil = null;       // when the last clearly heard word ended
    this.joinSeconds = options.joinSeconds ?? 1.5;       // how soon after a word the next two must end to be said in one breath with it
  }

  /**
   * The follower only moves on words that fit, so a wrong word with nothing
   * after it would otherwise just leave it waiting. Read what was said after the
   * last word credited: once a word that is neither a repeat nor the next one
   * stays there, report it in the expected word's place.
   */
  checkStray(update, results, paused) {
    const { follower } = this;
    if (this.stray && this.stray.position !== follower.position) this.stray = null;
    if (update?.heardSince && follower.heardUntil !== null && !update.reached.length) {
      const forms = (ordinal) => follower.forms[ordinal - follower.base] ?? [];
      const said = [];
      for (let ordinal = follower.position - 10; ordinal <= follower.position; ordinal += 1) said.push(...forms(ordinal));
      const ahead = [1, 2, 3].flatMap((step) => forms(follower.position + step));
      const { words, sure } = update.heardSince(follower.heardUntil);
      const word = words.find((heard) => heard.length >= 3 && !soundsLike(heard, said));
      if (word && sure > this.strayMinSure && !soundsLike(word, ahead)) {
        this.stray = { position: follower.position, word, seen: (this.stray?.seen ?? 0) + 1, reported: this.stray?.reported ?? false };
      } else if (this.stray && !this.stray.reported) this.stray = null;
    }
    const stray = this.stray;
    if (!stray || stray.position + 1 < this.floor || stray.reported || stray.seen < 2 || !(paused || stray.seen >= this.strayUpdates)) return;
    for (const item of this.words) item.settled = true;
    this.emit(results, this.words, true); this.words = [];
    results.push({ text: stray.word, isFinal: true, wrongAt: stray.position + 1, utteranceId: this.utterance, words: [{ ordinal: stray.position + 1, fit: this.skipThreshold, sure: 0, worst: 0, heard: stray.word, flagged: true }] });
    this.utterance += 1; this.lastText = null;
    stray.reported = true;
  }

  /**
   * The end of a word before a pause is often too faint to be read ("السعي" for
   * السعير, 22:4; "الرازق" for الرازقين, 62:11), and with nothing said after it
   * the word would never count. Remember such a word while speech goes on...
   */
  noteNearly(update) {
    const { follower } = this;
    if (this.nearly && this.nearly.ordinal !== follower.position + 1) this.nearly = null;
    const ordinal = follower.position + 1;
    // In the pause the word may be read for the first time, but a blurred reading then undoes nothing.
    const reading = update.voiced ? update : update.unread;
    const item = reading?.inside !== ordinal ? null : update.voiced ? update.evidence?.(ordinal) : reading.item;
    const heard = item?.heard.length === 1 && item.fit > this.fitGood && item.sure > this.sureThreshold ? item.heard[0] : null;
    const missing = (count, ending) => heard !== null && (follower.forms[ordinal - follower.base] ?? []).some((form) => form.length >= 3 + count && ending.test(form) && heard === form.slice(0, -count));
    const plural = missing(2, /[يو]ن$/);
    if (!plural && !missing(1, /./)) { if (update.voiced) this.nearly = null; return; }
    // Two letters are more than a slip of the model: the audio must nearly have had them at some moment.
    const rest = Math.max(this.nearly?.rest ?? -Infinity, reading.insideRest ?? -Infinity);
    this.nearly = { ...item, rest, counts: !plural || rest > this.faintEnding };
  }
  /** ...and count it once the reciter has paused or stopped. */
  creditNearly() {
    const next = this.follower.position + 1;
    const item = this.full?.ordinal === next && this.full.sure > this.sureThreshold ? { ...this.full, counts: true } : this.nearly;
    this.nearly = null; this.full = null;
    if (!item?.counts || item.ordinal !== this.follower.position + 1 || item.ordinal < this.floor) return;
    this.follower.position = item.ordinal; this.follower.heardUntil = item.time;
    this.words.push({ ...item, settled: true });
  }

  /**
   * "huwa" run into the next word is heard as that word with a w ("والله" for
   * هو الله, see buildGraph): both were said, unless there was a pause before it.
   * After a pause the h is always heard, so that is another word.
   */
  joinHuwa() {
    this.words.forEach((word, i) => {
      const next = this.words[i + 1], before = this.words[i - 1] ?? this.lastSaid;
      if (word.joined || this.canonical(word.ordinal) !== 'هو' || next?.ordinal !== word.ordinal + 1 || word.heard.join('') === 'هو') return;
      const heard = [...word.heard, ...next.heard].join('');
      const form = (this.follower.forms[next.ordinal - this.follower.base] ?? []).find((own) => heard === `و${own}`);
      if (!form) return;
      const paused = before?.ordinal === word.ordinal - 1 && next.time - before.time > this.joinSeconds;
      Object.assign(word, paused ? { fit: UNHEARD, sure: next.sure, heard: [heard] } : { fit: 0, worst: 0, worstBest: 0, heard: ['هو'] }, { settled: true, joined: true });
      Object.assign(next, { fit: 0, worst: 0, worstBest: 0, heard: [form], settled: true });
    });
  }

  /** A word still being judged fits the audio worse than `fit`. */
  doubtful(fit) { return this.words.some((word) => !word.settled && word.fit < fit); }

  canonical(ordinal) { return this.follower.forms[ordinal - this.follower.base]?.[0] ?? ''; }
  /** A word said between the one before and this one that the text does not have, or null. */
  addedBefore(word) {
    if (this.addedThreshold === null || !word.settled || !((word.beforeBest ?? 0) < this.addedThreshold) || word.ordinal <= this.floor) return null;
    // Starting a word again, or going back over a few, is not adding one; nor is
    // running two of them together ("man dha" heard as "madha").
    const near = [...FORMULAS];
    for (let ordinal = word.ordinal - 10; ordinal <= word.ordinal + 3; ordinal += 1) near.push(...(this.follower.forms[ordinal - this.follower.base] ?? []), this.canonical(ordinal) + this.canonical(ordinal + 1));
    return word.added?.find((heard) => heard.length >= this.addedLetters && !soundsLike(heard, near)) ?? null;
  }
  /** The word was said with all its own letters and more ("mutasaddiqat" for "musaddiqat"), not swallowed by other speech. */
  addedLettersIn(word) {
    if (this.extraThreshold === null || !((word.extraBest ?? 0) < this.extraThreshold) || !((word.sure ?? 0) > this.worstSure) || word.heard.length !== 1) return false;
    const forms = this.follower.forms[word.ordinal - this.follower.base] ?? [];
    return (forms[0]?.length ?? 0) >= this.worstMinLetters && forms.some((form) => word.heard[0].length > form.length && sharedLetters(form, word.heard[0]) === form.length);
  }
  mistaken(word) {
    if (!word.settled) return false;
    if (!word.heard.length) return word.fit < this.skipThreshold;
    if (this.addedLettersIn(word)) return true;
    if (this.worstThreshold !== null && word.worstBest !== undefined && word.worstBest < this.worstThreshold && word.fit < this.worstFit
      && (this.follower.forms[word.ordinal - this.follower.base]?.[0]?.length ?? 0) >= this.worstMinLetters && (word.sure ?? 0) > this.worstSure) return true;
    // Part of the word heard (its start or its end), not a different word:
    // the rest fell outside the audio the model judged, which is not a mistake.
    const heard = word.heard.join('');
    const forms = this.follower.forms[word.ordinal - this.follower.base] ?? [];
    if (forms.some((form) => form !== heard && (form.startsWith(heard) || form.endsWith(heard)))) return false;
    // A closing noon melts into most following letters (ikhfa, idgham): "man dha" is
    // correctly said, and heard, as "madha" (2:255, by Sudais, 2026-12-23).
    const next = this.follower.forms[word.ordinal + 1 - this.follower.base]?.[0]?.[0];
    if (next && !CLEAR_NOON.has(next) && forms.some((form) => form.endsWith('ن') && heard === `${form.slice(0, -1)}ا`)) return false;
    // A mismatch too large to be unclear speech needs no second opinion.
    if (word.fit < this.skipThreshold) return true;
    // Short words are easily misheard: demand more certainty for them.
    const sure = (forms[0]?.length ?? 3) <= 2 ? this.shortSureThreshold : this.sureThreshold;
    return word.fit < this.fitThreshold && (word.sure ?? 0) > sure;
  }
  wordText(word) { return this.mistaken(word) ? word.heard.join(' ') : this.canonical(word.ordinal); }
  text(words) {
    return words.map((word, i) => {
      const added = this.addedBefore(word);
      if (!added) return this.wordText(word);
      // The reader places an added word by the one before it, which an earlier phrase may have ended with.
      return [i ? '' : this.canonical(word.ordinal - 1), added, this.wordText(word)].filter(Boolean).join(' ');
    }).filter(Boolean).join(' ');
  }

  emit(results, words, isFinal) {
    const text = this.text(words);
    if (isFinal) {
      if (!words.length) return;
      this.lastSaid = words.at(-1);
      // With more speech behind it the reader's own check may hold at a wrong word without saying so: name it.
      // Unless it is one of the last words again: a reciter starting a phrase over has made no mistake.
      const first = words.find((word) => word.heard.length && this.mistaken(word));
      const again = first ? Array.from({ length: 12 }, (_, i) => this.follower.forms[first.ordinal - 1 - i - this.follower.base] ?? []).flat() : [];
      const wrong = first && !first.heard.some((heard) => heard.length >= 3 && soundsLike(heard, again)) ? first : null;
      this.noteWrong(words);
      results.push({ text, isFinal: true, utteranceId: this.utterance, ...(wrong ? { wrongAt: wrong.ordinal, wrongText: wrong.heard.join(' ') } : {}), words: words.map((word) => ({ ordinal: word.ordinal, fit: Number(word.fit.toFixed(2)), sure: Number((word.sure ?? 0).toFixed(2)), worst: Number((word.worstBest ?? word.worst ?? 0).toFixed(2)), extra: Number((word.extraBest ?? 0).toFixed(2)), before: Number((word.beforeBest ?? 0).toFixed(2)), heard: word.heard.join(' '), ...(this.addedBefore(word) ? { added: this.addedBefore(word) } : {}), flagged: this.mistaken(word) })) });
      this.utterance += 1; this.lastText = null;
    } else if (text !== this.lastText) { results.push({ text, isFinal: false, utteranceId: this.utterance }); this.lastText = text; }
  }

  /** Remember the first mistake that has not been put right. */
  noteWrong(words) {
    if (this.wrong && words.some((word) => word.ordinal === this.wrong.ordinal && word.settled && !this.mistaken(word))) this.wrong = null;
    const missed = this.wrong ? null : words.find((word) => this.mistaken(word));
    if (missed) this.wrong = { ordinal: missed.ordinal, time: missed.time };
  }

  /**
   * The reader waits at a mistake until that word is said right, but the follower
   * has gone on past it, and a repeat of the last word or two is too short a step
   * back for it to notice. Listen for the word itself: heard clearly, all
   * of it after everything credited so far, it and what was said after it count.
   */
  takeCorrection(update, results, before) {
    const { wrong, follower } = this;
    if (!wrong || this.clearUntil === null || !update.evidence || update.wentBack || wrong.ordinal > before || update.finished < wrong.ordinal) return;
    const clear = (ordinal) => {
      const item = update.evidence(ordinal);
      return item && item.marks[0]?.[0] > Math.max(this.clearUntil, wrong.time) + 0.1 && item.fit > this.fitGood && item.worst > -2 && item.sure > this.sureThreshold && follower.clearlyHeard(item) ? item : null;
    };
    const again = [];
    for (let ordinal = wrong.ordinal; ordinal <= Math.min(before, update.finished); ordinal += 1) { const item = clear(ordinal); if (!item) break; again.push(item); }
    if (!again.length) return;
    this.wrong = null;
    // The first letters of the repeat may have been taken, badly, for the word after the last one.
    const said = this.words.filter((word) => word.time <= again[0].marks[0][0]);
    for (const word of said) word.settled = true;
    this.emit(results, said, true); this.words = [];
    // Words after it that were not said again yet are waited for again.
    if (again.at(-1).ordinal < before && !update.reached.length) { follower.position = again.at(-1).ordinal; follower.heardUntil = again.at(-1).time; }
    update.reached.unshift(...again);
  }

  /** One audio window. Returns transcripts to deliver, oldest first. */
  update(logProbs, frames, windowEnd) {
    const results = [];
    if (!this.follower.forms.length) return { results, update: null };
    const before = this.follower.position;
    const update = this.follower.update(logProbs, frames, windowEnd);
    this.takeCorrection(update, results, before);
    if (update.wentBack) this.clearUntil = null;
    for (const item of update.reached) if (!item.unheard && (item.fit > this.fitGood || this.clearUntil === null)) this.clearUntil = item.time;
    if (update.wentBack && this.words.length) {
      // A re-read starts a new phrase; what was heard so far stands.
      for (const word of this.words) word.settled = true;
      this.emit(results, this.words, true); this.words = [];
    }
    for (const item of update.reached) if (item.ordinal >= this.floor) this.words.push({ ...item, settled: false, worstBest: item.worst, extraBest: item.extra, beforeBest: item.before, added: item.added });
    // Re-judge words that are still inside the window with the newest alignment.
    for (const word of this.words) {
      if (word.settled) continue;
      let fresh = update.evidence?.(word.ordinal);
      // Another word was noted in its place: only hearing the word itself takes that back.
      if (fresh && word.instead && fresh.fit <= this.fitGood) fresh = null;
      if (fresh) { word.fit = fresh.fit; word.sure = fresh.sure; word.worst = fresh.worst; word.worstBest = Math.max(word.worstBest ?? -Infinity, fresh.worst ?? 0); if (fresh.before !== undefined) { word.extraBest = Math.max(word.extraBest ?? -Infinity, fresh.extra); word.beforeBest = Math.max(word.beforeBest ?? -Infinity, fresh.before); word.added = fresh.added; } word.heard = fresh.heard; word.time = fresh.time; }
      if (windowEnd - word.time >= this.settleSeconds || !fresh) word.settled = true;
    }
    this.joinHuwa();
    this.quiet = update.voiced ? 0 : this.quiet + 1;
    const paused = this.quiet >= this.pauseUpdates;
    this.noteNearly(update);
    if (paused) this.creditNearly();
    if (paused) for (const word of this.words) word.settled = true;
    this.noteWrong(this.words);
    const settled = this.words.findIndex((word) => !word.settled);
    const ready = settled < 0 ? this.words.length : settled;
    if (ready && (paused || ready >= this.finalWords)) {
      this.emit(results, this.words.slice(0, ready), true);
      this.words = this.words.slice(ready);
    }
    // A word that fits badly is not shown before it is judged: it may be one nobody said.
    const doubtful = this.words.findIndex((word) => !word.settled && word.fit < this.fitThreshold);
    const shown = doubtful < 0 ? this.words : this.words.slice(0, doubtful);
    if (shown.length) this.emit(results, shown, false);
    this.checkStray(update, results, paused);
    return { results, update };
  }

  /** A stretch with no speech: after a short pause the open phrase is final. */
  silence() {
    const results = [];
    this.quiet += 1;
    if (this.quiet >= this.pauseUpdates) this.creditNearly();
    if (this.quiet >= this.pauseUpdates && this.words.length) {
      for (const word of this.words) word.settled = true;
      this.emit(results, this.words, true); this.words = [];
    }
    this.checkStray(null, results, true);
    return results;
  }

  /** Recitation stopped: everything heard so far is final. */
  finish() {
    const results = [];
    this.creditNearly();
    for (const word of this.words) word.settled = true;
    this.emit(results, this.words, true); this.words = [];
    this.checkStray(null, results, true);
    return results;
  }
}
