// Follow a KNOWN text through the speech model's per-frame (CTC) output.
//
// The model emits, every 80 ms, a probability for each of its sub-word tokens
// or "blank". Instead of asking it what was said and matching that text
// afterwards, the expected words are aligned to those probabilities directly
// (Viterbi). The alignment works on letters without vowel marks: every token
// is reduced to its bare-letter "skeleton", and each expected word supplies
// one or more accepted spellings, so Uthmani/modern spelling and a dropped
// final vowel at a pause do not matter.
//
// Pure functions, no DOM: used by the follow worker and by Node tests.

const NEG = -1e30;

/**
 * @param {string[]} skeletons bare-letter form of every token id ('' for
 *   tokens that are only marks); the last id is the CTC blank.
 */
export function createVocabulary(skeletons) {
  const blank = skeletons.length - 1;
  const index = new Map();
  const tokenSkeleton = new Int32Array(skeletons.length).fill(-1);
  let longest = 1;
  skeletons.forEach((text, id) => {
    if (id === blank || !text) return;            // marks-only tokens behave like blank
    if (!index.has(text)) index.set(text, index.size);
    tokenSkeleton[id] = index.get(text);
    longest = Math.max(longest, text.length);
  });
  return { blank, index, tokenSkeleton, count: index.size, longest, texts: [...index.keys()], size: skeletons.length };
}

/**
 * Per-frame best log-probability of each skeleton, of "nothing" (blank or a
 * marks-only token), and of anything at all.
 */
export function frameScores(vocabulary, logProbs, frames) {
  const { size, blank, tokenSkeleton, count } = vocabulary;
  const skeleton = new Float32Array(frames * count).fill(NEG);
  const silent = new Float32Array(frames).fill(NEG);
  const best = new Float32Array(frames).fill(NEG);
  const bestToken = new Int32Array(frames);
  for (let t = 0; t < frames; t += 1) {
    const row = t * size;
    for (let id = 0; id < size; id += 1) {
      const value = logProbs[row + id];
      if (value > best[t]) { best[t] = value; bestToken[t] = id; }
      const s = tokenSkeleton[id];
      if (s < 0) { if (value > silent[t]) silent[t] = value; } else if (value > skeleton[t * count + s]) skeleton[t * count + s] = value;
    }
    // A frame is never worse than its blank.
    if (logProbs[row + blank] > silent[t]) silent[t] = logProbs[row + blank];
  }
  return { skeleton, silent, best, bestToken, frames };
}

/**
 * The alignment graph for a run of expected words. Nodes are positions
 * inside one accepted spelling of one word; boundary nodes sit between words.
 * @param {string[][]} words accepted bare-letter spellings per word
 */
export function buildGraph(vocabulary, words) {
  const nodeWord = [];          // word index the node belongs to (boundary i = before word i)
  const nodeInside = [];        // 0 for a boundary, else letters consumed
  const nodeLength = [];
  const edges = [];             // [from, to, skeleton]
  const boundary = [];
  for (let w = 0; w <= words.length; w += 1) { boundary.push(nodeWord.length); nodeWord.push(w); nodeInside.push(0); nodeLength.push(0); }
  // Spell `form` from the boundary before word `from` to the one after word `w`.
  const spell = (form, w, from = w) => {
    const at = new Array(form.length + 1).fill(-1);
    at[0] = boundary[from]; at[form.length] = boundary[w + 1];
    // Only keep offsets that some token sequence can actually reach.
    const reachable = new Array(form.length + 1).fill(false); reachable[0] = true;
    const steps = [];
    for (let c = 0; c < form.length; c += 1) {
      if (!reachable[c]) continue;
      for (let k = 1; k <= vocabulary.longest && c + k <= form.length; k += 1) {
        const s = vocabulary.index.get(form.slice(c, c + k));
        if (s === undefined) continue;
        reachable[c + k] = true; steps.push([c, c + k, s]);
      }
    }
    if (!reachable[form.length]) return;          // this spelling cannot be produced
    // ...and from which the end is reachable.
    const useful = new Array(form.length + 1).fill(false); useful[form.length] = true;
    for (let i = steps.length - 1; i >= 0; i -= 1) if (useful[steps[i][1]]) useful[steps[i][0]] = true;
    for (const [a, b, s] of steps) {
      if (!useful[b]) continue;
      for (const c of [a, b]) if (at[c] < 0) { at[c] = nodeWord.length; nodeWord.push(w); nodeInside.push(c); nodeLength.push(form.length); }
      edges.push([at[a], at[b], s]);
    }
  };
  words.forEach((forms, w) => {
    for (const form of new Set(forms)) if (form) spell(form, w);
    // "huwa" in one breath with the words around it loses its h: "ar-raheemu huwallahu" is heard as
    // "الرحيم والله". The w and the next word are both there (the follower checks there was no pause).
    if (w && words[w - 1].includes('هو')) for (const form of new Set(forms)) if (form) spell(`و${form}`, w, w - 1);
  });
  const count = nodeWord.length;
  const incoming = Array.from({ length: count }, () => []);
  for (const [from, to, s] of edges) incoming[to].push([from, s]);
  // While a token is held over several frames the node stays put: its own
  // last token repeating is as good as blank.
  const held = incoming.map((list) => [...new Set(list.map(([, s]) => s))]);
  return { count, nodeWord, nodeInside, nodeLength, incoming, held, boundary, words: words.length };
}

/**
 * Align the graph to the frames with a free start and a free end.
 * @returns the furthest word the audio completes (index into `words`, -1 for
 *   none), the word it is inside if any, and per-word evidence.
 */
export function align(vocabulary, graph, scores, options = {}) {
  const { count, incoming, held, nodeWord, nodeInside, nodeLength, boundary } = graph;
  const { frames, skeleton, silent, best, bestToken } = scores;
  const V = vocabulary.count;
  const lastFrame = options.lastFrame ?? frames;
  let previous = new Float64Array(count);          // free start: every node costs nothing
  let current = new Float64Array(count);
  const back = new Int32Array(lastFrame * count);
  for (let t = 0; t < lastFrame; t += 1) {
    const row = t * V;
    for (let n = 0; n < count; n += 1) {
      let stay = silent[t];
      for (const s of held[n]) if (skeleton[row + s] > stay) stay = skeleton[row + s];
      let value = previous[n] + stay, from = n;
      for (const [source, s] of incoming[n]) {
        const candidate = previous[source] + skeleton[row + s];
        // On a tie prefer the step: a window that opens exactly on a word
        // then counts that word as heard rather than as already under way.
        if (candidate >= value) { value = candidate; from = source; }
      }
      current[n] = value; back[t * count + n] = from;
    }
    [previous, current] = [current, previous];
  }
  // Free end. A small pull towards `prefer` breaks ties between repeated
  // passages without overriding real evidence.
  let end = 0, endValue = NEG;
  for (let n = 0; n < count; n += 1) {
    const word = nodeInside[n] ? nodeWord[n] : nodeWord[n] - 1;
    const value = previous[n] - (options.prefer == null ? 0 : Math.abs(word - options.prefer) * (options.pull ?? 0.02));
    if (value > endValue) { endValue = value; end = n; }
  }
  // Trace back: frames each word occupies and how well they fit.
  const path = new Int32Array(lastFrame);
  for (let t = lastFrame - 1, n = end; t >= 0; t -= 1) { path[t] = n; n = back[t * count + n]; }
  const evidence = new Map();
  let entered = lastFrame ? back[path[0]] : end;   // node before the first frame
  // Speech between two words that neither of them has: how badly the text explains it, and where it is.
  let between = 0, betweenFrom = -1;
  for (let t = 0; t < lastFrame; t += 1) {
    const n = path[t];
    const moved = n !== entered;
    // The word a frame belongs to: the word being spelled, or for a boundary
    // reached by a token, the word that token finished.
    const word = nodeInside[n] ? nodeWord[n] : moved ? nodeWord[n] - 1 : -1;
    if (word >= 0) {
      const item = evidence.get(word) ?? { first: t, last: t, emitted: 0, fit: 0, bestFit: 0, marks: [], worst: 0, extra: 0, before: between, beforeFrom: betweenFrom };
      between = 0; betweenFrom = -1;
      const row = t * V;
      let step = NEG;
      if (moved) for (const [source, s] of incoming[n]) if (source === entered && skeleton[row + s] > step) step = skeleton[row + s];
      if (!moved) { step = silent[t]; for (const s of held[n]) if (skeleton[row + s] > step) step = skeleton[row + s]; }
      item.last = t; item.fit += step; item.bestFit += best[t];
      if (moved) {
        item.emitted += 1;
        // How far the model's own best token beat the expected one at this
        // letter-group: near 0 when the word was said right, deeply negative
        // for one letter said wrong, which the average over the word hides.
        if (step > NEG / 2) item.worst = Math.min(item.worst, step - best[t]);
        // Frame t is where the model committed to a token: that share of the
        // word's letters had been said (a boundary reached by a token = all).
        item.marks.push([t, nodeInside[n] ? nodeInside[n] / nodeLength[n] : 1]);
      }
      // Letters the word does not have, said inside it: held over by the alignment, so no step shows them.
      else if (bestToken && vocabulary.tokenSkeleton[bestToken[t]] >= 0) item.extra = Math.min(item.extra, step - best[t]);
      evidence.set(word, item);
    } else if (bestToken && vocabulary.tokenSkeleton[bestToken[t]] >= 0) {
      let stay = silent[t]; for (const s of held[n]) if (skeleton[t * V + s] > stay) stay = skeleton[t * V + s];
      if (stay - best[t] < -1 && betweenFrom < 0) betweenFrom = t;
      between = Math.min(between, stay - best[t]);
    }
    entered = n;
  }
  const insideWord = nodeInside[end] ? nodeWord[end] : null;
  const completed = nodeInside[end] ? nodeWord[end] - 1 : nodeWord[end] - 1;
  return {
    completed, insideWord,
    insideFraction: insideWord == null ? 0 : nodeInside[end] / nodeLength[end],
    // How much worse the audio fits if that word was finished after all (0 = just as well).
    insideRest: insideWord == null ? NEG : previous[boundary[insideWord + 1]] - previous[end],
    score: lastFrame ? previous[end] / lastFrame : 0,
    evidence,
    boundaryReached: boundary.includes(end),
  };
}

/**
 * Greedy reading of a frame span as bare-letter words: what the model itself
 * heard there. `wordStart[id]` marks tokens that begin a word.
 */
export function greedyWords(vocabulary, scores, skeletons, wordStart, first, last) {
  const words = [];
  // Collapse repeats by letters, not token id: the same letters with a
  // different vowel mark on the next frame are still one sound.
  let previous = -1;
  for (let t = first; t <= last; t += 1) {
    const id = scores.bestToken[t];
    const letters = vocabulary.tokenSkeleton[id];
    if (letters >= 0 && letters !== previous) {
      if (wordStart[id] || !words.length) words.push(skeletons[id]); else words[words.length - 1] += skeletons[id];
    }
    previous = letters;
  }
  return words;
}
