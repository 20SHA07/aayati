// The follow engine as the voice worker runs it: microphone PCM in,
// partial/final transcripts out, in the same message shapes as the classic
// phrase recognizer. See ctc-align.mjs for the idea.
import { encoderInput, leadingQuiet, SAMPLE_RATE } from './features.mjs';
import { createVocabulary, frameScores, greedyWords } from './ctc-align.mjs';
import { Follower, FollowSession, parseTokens, soundsLike, FRAME_SECONDS } from './follow-tracker.mjs';
import { StartFinder } from './start-finder.mjs';
import { cursorAt, pace } from './cursor.mjs';
import { Lead } from './lead.mjs';
import { shortenEncoder } from './short-encoder.mjs';
import { buildHeadModel } from './head-model.mjs';

// lettersMinFit: how well the audio must fit the unfinished word before its
// letters are reported (0 = exactly what the model heard; a different word
// fits far worse), so a wrong word never reveals letters it does not have.
// padSeconds / padNoise: a tail of faint noise after the newest audio. The
// model waits for what comes after a word before committing it; with a tail
// that looks like "the word ended" it commits the newest word sooner (measured
// against published word timings; see follow-replay.mjs --pad).
// leadWindowSeconds: the newest audio read between full updates, only to show
// the word being said (lead.mjs). With less than 3 s the model loses a stretched
// word and reads nonsense; more only costs time. A device that needs longer than
// slowLookSeconds three times running goes down to shortLeadSeconds. fullShare: how much of the time full updates
// may take; the rest goes to those quick looks. No word can appear while a full
// update runs, so as long as the quick looks keep finding the next letters they
// read only shortLeadSeconds and full updates take followingShare of the time.
// After patientSeconds with nothing new (a stretched word, a pause, a
// mistake), or while a word that fits worse than doubtFit is still being judged
// (each full update is another chance to hear that it was wrong), both go back
// to the longer window and the closer checking.
// A slow device keeps to the closer checking throughout: measured, it gains nothing from fewer.
// openingSeconds: until the first word is found, everything said so far (up to
// this much) is read, not just the newest window. Otherwise an opening word that
// was missed once, as when the engine was still loading as the reciter began,
// slides out of the window and nothing after it is ever shown.
export const FOLLOW_TUNING = Object.freeze({ windowSeconds: 6, minWindowSeconds: 3, slowUpdateSeconds: 0.6, fastUpdateSeconds: 0.3, minHopSeconds: 0.3, maxHopSeconds: 1.5, hopHeadroom: 1.15, silenceShare: 0.06, silenceFloor: 0.0004, lettersMinFit: -1.5, padSeconds: 0.5, padNoise: 0, relocateAfter: 2, relocateSeconds: 1.6, relocateTries: 6, leadWindowSeconds: 3, shortLeadSeconds: 2, slowLookSeconds: 0.3, leadHopSeconds: 0.1, fullShare: 0.5, followingShare: 0.3, patientSeconds: 0.9, doubtFit: -0.3, minFullHopSeconds: 0.6, openingSeconds: 10 });

/**
 * @param {object} deps
 * @param {*} deps.ort onnxruntime-web module
 * @param {Uint8Array} deps.encoder the voice pack's encoder.onnx bytes (edited in place, see short-encoder.mjs)
 * @param {string} deps.tokensText the pack's tokens.txt
 * @param {Float32Array} deps.head CTC head: [vocab * dim] weights then [vocab] bias
 * @param {(message: object) => void} deps.post result messages
 * @param {(event: string, data: object) => void} deps.diag
 * @param {(features: Float32Array) => Promise<Float32Array>} [deps.nativeModel] runs encoder and head outside the browser
 *   (the iPhone app): [80 * frames] features in, [frames * vocab] log-probabilities out. `ort`, `encoder` and `head` are then unused.
 * @param {typeof FOLLOW_TUNING} [deps.tuning] other settings, for measuring (follow-lag.mjs)
 * @param {() => Promise<string[]>} [deps.loadReference] the whole Quran word list, for finding where a recitation starts
 */
export async function createFollowEngine({ ort, encoder, tokensText, head, nativeModel, post, diag, loadReference, tuning = FOLLOW_TUNING }) {
  const { skeletons, wordStart } = parseTokens(tokensText);
  const vocabulary = createVocabulary(skeletons);
  const V = skeletons.length;
  const D = nativeModel ? 0 : (head.length - V) / V;
  if (!nativeModel) {
    if (!Number.isInteger(D) || D < 1) throw new Error('The follow engine add-on does not match this voice pack.');
    diag('follow-encoder', { shortened: shortenEncoder(encoder) });
  }
  // Started before the audio model loads and built beside it (about 2 s): until it is ready the reader finds
  // the start from the plain reading, as the standard engine does.
  let finder = null;
  if (loadReference) {
    void loadReference().then((words) => { finder = new StartFinder(vocabulary, skeletons, wordStart, words); diag('follow-finder-ready', {}); })
      .catch((error) => diag('follow-finder-unavailable', { message: String((error && error.message) || error) }));
  }

  const session = nativeModel ? null : await ort.InferenceSession.create(encoder, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  // The head runs in the runtime too (several threads); the plain sums below are the fallback.
  let headSession = null;
  if (!nativeModel) try { headSession = await ort.InferenceSession.create(buildHeadModel(head, V, D), { executionProviders: ['wasm'] }); }
  catch (error) { diag('follow-head-fallback', { message: String((error && error.message) || error) }); }

  const capacity = tuning.windowSeconds * SAMPLE_RATE;
  const buffer = new Float32Array(capacity);
  // While the start is not known yet, everything heard (up to 20 s) is kept so
  // the first word actually said can be found once the passage is locked.
  const startCapacity = 20 * SAMPLE_RATE;
  const startBuffer = new Float32Array(startCapacity);
  let startLength = 0;
  let length = 0;                 // valid samples at the head of buffer
  let total = 0;                  // samples heard this session
  let lastRun = 0;                // `total` at the last full update
  let lastLook = 0;               // `total` at the last update of either kind
  const lead = new Lead(vocabulary, skeletons, wordStart);
  let leadSeconds = tuning.leadWindowSeconds;
  let slowLooks = 0;              // slow quick looks in a row
  let hop = tuning.minHopSeconds * SAMPLE_RATE;
  let easyHop = hop;              // the same while the quick looks are finding every word
  let newsAt = -Infinity;         // `total` when a quick look last heard something new
  let newest = '';                // the last letters a quick look heard
  let opened = false;             // a word has been heard at the reader's place
  let busy = false;
  let generation = 0;
  let sessionId = null;
  let follower = null;
  let follow = null;
  let utteranceBase = 0;          // free-mode phrases come before followed ones
  let freeText = '';
  let freeQuiet = 0;
  let lastLocated = '';
  let peakRms = 0;
  let idle = null;                // resolves when the current update ends
  let windowSeconds = tuning.windowSeconds;   // shrinks on a slow device so updates stay frequent

  async function logProbs(samples) {
    const { data, frames } = encoderInput(samples);
    if (nativeModel) {
      const lp = await nativeModel(data);
      if (!lp.length || lp.length % V) throw new Error('The voice engine returned an unreadable answer. Please restart recitation.');
      return { lp, frames: lp.length / V };
    }
    const out = await session.run({ audio_signal: new ort.Tensor('float32', data, [1, 80, frames]), length: new ort.Tensor('int64', BigInt64Array.from([BigInt(frames)]), [1]) });
    const tensor = out.outputs ?? Object.values(out)[0];
    const T = tensor.dims[2];
    if (headSession) return { lp: (await headSession.run({ encoded: tensor })).logProbs.data, frames: T };
    const enc = tensor.data;
    const lp = new Float32Array(T * V);
    const column = new Float32Array(D);
    for (let t = 0; t < T; t += 1) {
      for (let d = 0; d < D; d += 1) column[d] = enc[d * T + t];
      let max = -Infinity;
      for (let v = 0; v < V; v += 1) {
        let sum = head[V * D + v]; const row = v * D;
        for (let d = 0; d < D; d += 1) sum += head[row + d] * column[d];
        lp[t * V + v] = sum; if (sum > max) max = sum;
      }
      let sumExp = 0; for (let v = 0; v < V; v += 1) sumExp += Math.exp(lp[t * V + v] - max);
      const norm = max + Math.log(sumExp);
      for (let v = 0; v < V; v += 1) lp[t * V + v] -= norm;
    }
    return { lp, frames: T };
  }

  const deliver = (results) => {
    for (const result of results) post({ type: 'result', sessionId, utteranceId: utteranceBase + result.utteranceId, text: result.text, isFinal: result.isFinal, wrongAt: result.wrongAt, wrongText: result.wrongText });
  };
  const closeFree = () => {
    if (freeText) { post({ type: 'result', sessionId, utteranceId: utteranceBase, text: freeText, isFinal: true }); utteranceBase += 1; freeText = ''; }
  };
  // The reader now knows the place: the rough reading so far is dropped, not
  // finalised — the follower re-reports those words from the audio, and a
  // rough final would only be judged as a mistake.
  const dropFree = () => { if (freeText) { utteranceBase += 1; freeText = ''; } };

  // When each part of a word was said, so the reader can show its letters as
  // the reciter says them. Reported for the words just completed and for the
  // one under way, and only for words that fit the audio (a different word
  // must not reveal letters it does not have). Times are audio seconds.
  let lettersSent = '';
  const saidAt = new Map();       // ordinal -> audio seconds, words actually heard
  let cursorSent = '';
  const letters = (ordinal) => Math.max(2, follower.forms[ordinal - follower.base]?.[0]?.length ?? 4);
  // Words heard by the quick looks but not credited yet, with the time each ended.
  const leading = () => {
    const ahead = follow?.stray ? [] : lead.said(follower.position);
    const done = new Map(saidAt);
    for (const word of ahead) done.set(word.ordinal - 1, word.marks[0][0]);
    return { ahead, done, position: ahead.length ? ahead.at(-1).ordinal - 1 : follower.position };
  };
  const sendCursor = (end, quiet, delay, supported = false) => {
    const { ahead, done, position } = leading();
    // Past the next word only when the audio shows the reciter is on it.
    const cursor = supported || ahead.length ? cursorAt({ done, position, letters, now: end, quiet, delay }) : { ordinal: follower.position + 1, dueIn: null };
    // A wrong word was heard: take back anything shown further on.
    const hold = !!follow?.stray;
    const signature = `${cursor.ordinal}:${cursor.dueIn === null}:${hold}`;
    if (cursor.dueIn === null && signature === cursorSent) return;
    cursorSent = signature;
    post({ type: 'cursor', sessionId, hold, ordinal: cursor.ordinal, dueIn: cursor.dueIn === null ? null : Math.round(cursor.dueIn * 100) / 100 });
  };
  const nextSupported = (update) => {
    if (!update?.voiced || follow?.stray || !update.evidence) return false;
    const heard = update.evidence(follower.position + 1)?.heard?.join('') ?? '';
    return heard.length >= 2 && soundsLike(heard, follower.forms[follower.position + 1 - follower.base] ?? []);
  };
  const lettersOf = (update) => {
    if (!update) return [];
    const words = [];
    const add = (item, done) => {
      if (!item || item.unheard || !item.marks?.length || item.fit < tuning.lettersMinFit) return;
      words.push({ ordinal: item.ordinal, done, marks: roundMarks(item.marks) });
    };
    for (const item of update.reached) add(item, true);
    // The word under way: only the next one, and only while what was heard of it
    // really is that word, so nothing further on is ever shown.
    if (nextSupported(update)) add(update.evidence(follower.position + 1), false);
    return words;
  };
  const roundMarks = (marks) => marks.map(([time, share]) => [Math.round(time * 1000) / 1000, Math.round(share * 1000) / 1000]);
  // What the quick looks heard past the words in `words`.
  const withLead = (words) => {
    const out = new Map(words.map((word) => [word.ordinal, word]));
    for (const { ordinal, marks } of leading().ahead) {
      const known = out.get(ordinal);
      if (!known || (!known.done && known.marks.at(-1)[1] < marks.at(-1)[1])) out.set(ordinal, { ordinal, done: false, marks: roundMarks(marks) });
    }
    return [...out.values()].sort((a, b) => a.ordinal - b.ordinal);
  };
  const sendLetters = (words, end, delay) => {
    const signature = JSON.stringify(words);
    if (signature === lettersSent) return;
    lettersSent = signature;
    if (words.length) {
      // `now`: where the voice is by the time this arrives; `pace`: seconds per letter lately.
      const { done, position } = leading();
      post({ type: 'letters', sessionId, end: Math.round(end * 1000) / 1000, now: Math.round((end + delay) * 1000) / 1000, pace: Math.round(pace(done, position, letters) * 1000) / 1000, words: words.map((word) => ({ ...word, letters: letters(word.ordinal) })) });
      // For measuring the delay on real recordings: when each word's first
      // letter-group was heard against the audio time this report was made.
      diag('follow-letters', { end: Math.round(end * 100) / 100, words: words.map((word) => [word.ordinal, word.done ? 1 : 0, Math.round(word.marks[0][0] * 100) / 100, Math.round(word.marks.at(-1)[0] * 100) / 100]) });
    }
  };

  // Before the reader knows where the reciter is, report plainly what was
  // heard so it can find the place.
  async function freeUpdate(lp, frames) {
    freeQuiet = 0;
    if (finder) {
      const found = finder.find(lp, frames);
      if (found && !found.listening) {
        // The lock comes from the newest seconds; look back over everything
        // heard so far for the first word of this passage that was said.
        if (startLength > length) {
          const all = startBuffer.slice(0, startLength);
          let peak = 0; for (const v of all) peak = Math.max(peak, Math.abs(v));
          const gain = peak > 0 ? Math.min(32, 0.5 / peak) : 1;
          for (let i = 0; i < all.length; i += 1) all[i] *= gain;
          const whole = await logProbs(all.subarray(leadingQuiet(all)));
          found.start = finder.firstSpoken(whole.lp, whole.frames, found);
        }
        // Hand the reader the passage the audio matched, in its own words: a
        // final it can look up exactly and credit.
        const text = finder.forms.slice(found.start, found.completed + 1).map((forms) => forms[0]).join(' ');
        if (text && text !== lastLocated) {
          post({ type: 'result', sessionId, utteranceId: utteranceBase, text, isFinal: true }); utteranceBase += 1; freeText = '';
          lastLocated = text;
          diag('follow-located', { start: found.start, completed: found.completed, words: found.best.words, lead: found.lead });
        }
        return;
      }
      diag('follow-finding', { heard: found?.heard?.join(' ') ?? '', best: found?.best ? { start: found.best.start, words: found.best.words } : null, lead: found?.lead ?? null });
    }
    const scores = frameScores(vocabulary, lp, frames);
    const text = greedyWords(vocabulary, scores, skeletons, wordStart, 0, frames - 1).join(' ');
    if (text && text !== freeText) { freeText = text; post({ type: 'result', sessionId, utteranceId: utteranceBase, text, isFinal: false }); }
  }

  // The follower only looks a few words around the reader's place. When speech
  // keeps failing to match there, look everywhere: if the audio clearly belongs
  // to a passage outside that range, tell the reader which words were said, as
  // when the start was found, so it can report the skipped words and hold.
  let stalled = 0; let searches = 0;
  let lastJump = null;
  /** @returns {Promise<boolean>} whether there was enough speech to search with */
  async function relocate() {
    // Everything since the last word that was actually heard is unexplained
    // speech: look at all of it (up to 14 s), not just the newest window.
    const bufferStart = (total - startLength) / SAMPLE_RATE;
    const from = Math.max(bufferStart, (follower.heardUntil ?? bufferStart) - 0.4, total / SAMPLE_RATE - 14);
    const skip = Math.round((from - bufferStart) * SAMPLE_RATE);
    const slice = startBuffer.slice(skip, startLength);
    if (slice.length < SAMPLE_RATE * tuning.relocateSeconds) return false;
    let peak = 0; for (const v of slice) peak = Math.max(peak, Math.abs(v));
    const gain = peak > 0 ? Math.min(32, 0.5 / peak) : 1;
    for (let i = 0; i < slice.length; i += 1) slice[i] *= gain;
    const mine = generation;
    const { lp, frames } = await logProbs(slice);
    if (mine !== generation) return true;
    const found = finder.find(lp, frames, { short: true });
    diag('follow-relocate-try', { seconds: Number((slice.length / SAMPLE_RATE).toFixed(1)), heard: found?.heard?.join(' ') ?? '', listening: found?.listening === true, words: found?.best?.words ?? 0, lead: found?.lead ?? null, start: found?.best?.start ?? null });
    if (!found || found.listening || !found.best) return true;
    const here = follower.position + 1;
    const outside = found.start > here + follower.ahead || found.completed < here - follower.back;
    if (!outside) return true;
    // The same place again is not news, unless the reciter has gone on a few words.
    if (lastJump && Math.abs(found.start - lastJump.start) <= 3 && found.completed < lastJump.completed + 3) return true;
    lastJump = { start: found.start, completed: found.completed };
    // Not a transcript: the reader's aligner ignores text far from its place.
    // The reader is told where the audio is, to offer moving there.
    post({ type: 'jump', sessionId, here, start: found.start, completed: found.completed });
    diag('follow-relocated', { here, start: found.start, completed: found.completed, words: found.best.words, lead: found.lead });
    searches = tuning.relocateTries;   // told: no hurry to search again
    return true;
  }

  /** The quick looks are finding what is being said, so nothing needs a closer look yet. */
  const following = () => leadSeconds > tuning.shortLeadSeconds && total - newsAt < tuning.patientSeconds * SAMPLE_RATE && !stalled && !follow?.stray && !follow?.doubtful(tuning.doubtFit);
  // A quick look at the newest audio, to show the word being said.
  async function look() {
    const mine = generation;
    const end = total / SAMPLE_RATE;
    const used = Math.min(length, Math.round((following() ? tuning.shortLeadSeconds : leadSeconds) * SAMPLE_RATE));
    lastLook = total;
    const fed = new Float32Array(used + Math.round(tuning.padSeconds * SAMPLE_RATE));
    fed.set(buffer.subarray(length - used, length));
    let recent = 0, latest = 0, peak = 0;
    const tail = Math.min(used, SAMPLE_RATE);
    for (let i = used - tail; i < used; i += 1) recent += fed[i] * fed[i];
    for (let i = Math.max(0, used - 4800); i < used; i += 1) latest += fed[i] * fed[i];
    if (Math.sqrt(recent / Math.max(1, tail)) < Math.max(tuning.silenceFloor, peakRms * tuning.silenceShare)) return;
    for (let i = 0; i < used; i += 1) peak = Math.max(peak, Math.abs(fed[i]));
    const gain = peak > 0 ? Math.min(32, 0.5 / peak) : 1;
    for (let i = 0; i < used; i += 1) fed[i] *= gain;
    const began = performance.now();
    const { lp, frames } = await logProbs(fed.subarray(leadingQuiet(fed.subarray(0, used))));
    if (mine !== generation || !follow || follow.stray) return;
    const ahead = lead.update(follower, lp, frames, end + tuning.padSeconds);
    follow.full = lead.full;                 // counts only if the reciter stops here
    const delay = (performance.now() - began) / 1000;
    slowLooks = delay > tuning.slowLookSeconds ? slowLooks + 1 : 0;
    if (slowLooks >= 3) leadSeconds = tuning.shortLeadSeconds;
    const heard = ahead.length ? `${ahead.at(-1).ordinal}:${ahead.at(-1).marks.at(-1)[1]}` : '';
    if (heard && heard !== newest) { newest = heard; newsAt = total; }
    if (ahead.length) { sendLetters(withLead([]), end, delay); sendCursor(end, Math.sqrt(latest / Math.min(used, 4800)) * gain < 0.03, delay); }
    diag('follow-look', { seconds: Number(end.toFixed(2)), ms: Math.round(delay * 1000), front: lead.front(follower.position) });
  }

  async function update() {
    const mine = generation;
    const end = total / SAMPLE_RATE;
    const windowed = Math.min(length, Math.round(windowSeconds * SAMPLE_RATE));
    const opening = follow && !opened ? Math.min(startLength, tuning.openingSeconds * SAMPLE_RATE) : 0;
    const used = Math.max(windowed, opening);
    const samples = opening > windowed ? startBuffer.slice(startLength - used, startLength) : buffer.slice(length - used, length);
    lastRun = total; lastLook = total;
    // Loudness of the newest second against the loudest speech so far.
    const tail = Math.min(used, SAMPLE_RATE);
    let recent = 0;
    for (let i = used - tail; i < used; i += 1) recent += samples[i] * samples[i];
    recent = Math.sqrt(recent / Math.max(1, tail));
    if (recent > peakRms) peakRms = recent;
    const began = performance.now();
    let searchMs = 0;
    if (recent < Math.max(tuning.silenceFloor, peakRms * tuning.silenceShare)) {
      if (follow) { deliver(follow.silence()); sendCursor(end, true, 0); }
      else { freeQuiet += 1; if (freeQuiet >= 2) closeFree(); }
      diag('follow-silence', { seconds: Number(end.toFixed(2)) });
      return;
    }
    let peak = 0;
    for (let i = 0; i < used; i += 1) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
    const gain = peak > 0 ? Math.min(32, 0.5 / peak) : 1;
    if (gain !== 1) for (let i = 0; i < used; i += 1) samples[i] *= gain;
    const padCount = Math.round(tuning.padSeconds * SAMPLE_RATE);
    let fed = samples;
    if (padCount > 0) {
      fed = new Float32Array(used + padCount);
      fed.set(samples);
      for (let i = used; i < fed.length; i += 1) fed[i] = (Math.random() * 2 - 1) * tuning.padNoise;
    }
    const { lp, frames } = await logProbs(fed.subarray(leadingQuiet(fed.subarray(0, used))));
    if (mine !== generation) return;
    const encodeMs = performance.now() - began;
    if (follow) {
      // The tail is silence after `end`: times in the window run to end + padSeconds.
      const step = follow.update(lp, frames, end + padCount / SAMPLE_RATE);
      // Letters first: the reader holds a word back while its letters play,
      // so that must be known before the transcript that completes the word.
      if (step.update?.wentBack) lead.reset();
      sendLetters(withLead(lettersOf(step.update)), end, encodeMs / 1000);
      deliver(step.results);
      // Speech that matches nothing near the reader's place for a few updates:
      // the reciter may have jumped (skipped a verse or more, or gone elsewhere).
      const u = step.update;
      if (u?.wentBack) for (const ordinal of saidAt.keys()) if (ordinal > follower.position) saidAt.delete(ordinal);
      for (const item of u?.reached ?? []) if (!item.unheard) saidAt.set(item.ordinal, item.time);
      if (u?.reached.some((item) => !item.unheard)) opened = true;
      if (u?.voiced) {
        // Loudness of the last 0.3 s (the window is scaled to a 0.5 peak).
        let energy = 0;
        for (let i = Math.max(0, used - 4800); i < used; i += 1) energy += samples[i] * samples[i];
        sendCursor(end, Math.sqrt(energy / Math.min(used, 4800)) < 0.03, encodeMs / 1000, nextSupported(u));
      }
      // Progress counts only for words that were actually heard: the follower
      // also steps over words with no audio of their own, which is exactly what
      // happens when the reciter has gone somewhere else.
      const heardProgress = !!u && u.reached.some((item) => !item.unheard && item.heard && item.heard.length > 0);
      // A quiet update (a held vowel) neither counts nor clears: slow recitation alternates.
      stalled = !u || !u.voiced ? stalled : !heardProgress && !u.wentBack ? stalled + 1 : 0;
      if (!stalled) searches = 0;
      if (u?.voiced && stalled >= tuning.relocateAfter && finder) {
        const searchBegan = performance.now();
        // Once lost, search on every update until the place is found; after a few tries, every second one.
        if (await relocate()) { searches += 1; if (searches >= tuning.relocateTries) stalled = 0; }
        searchMs = performance.now() - searchBegan;
      }
      diag('follow-update', {
        seconds: Number(end.toFixed(2)), windowSeconds, encodeMs: Math.round(encodeMs), totalMs: Math.round(performance.now() - began), position: follower.position,
        reached: step.update?.reached.map((item) => ({ ordinal: item.ordinal, fit: Number(item.fit.toFixed(2)), lag: Number((end - item.time).toFixed(2)) })) ?? [],
        wentBack: step.update?.wentBack === true, voiced: step.update?.voiced === true,
      });
    } else {
      await freeUpdate(lp, frames);
      diag('follow-free', { seconds: Number(end.toFixed(2)), encodeMs: Math.round(encodeMs) });
    }
    // Never start updates faster than this device finishes them.
    // An occasional search for a new place is not the cost of following: leave it out.
    const cost = (performance.now() - began - searchMs) / 1000;
    if (used === windowed && used >= windowSeconds * SAMPLE_RATE - 1) {
      if (cost > tuning.slowUpdateSeconds && windowSeconds > tuning.minWindowSeconds) windowSeconds -= 1;
      else if (cost < tuning.fastUpdateSeconds && windowSeconds < tuning.windowSeconds) windowSeconds += 1;
    }
    const share = (part) => Math.min(2 * tuning.maxHopSeconds, Math.max(tuning.minFullHopSeconds, cost / part));
    hop = SAMPLE_RATE * (follow ? share(tuning.fullShare) : Math.min(tuning.maxHopSeconds, Math.max(tuning.minHopSeconds, cost * tuning.hopHeadroom)));
    easyHop = follow ? SAMPLE_RATE * share(tuning.followingShare) : hop;
  }

  const fullDue = () => total - lastRun >= (following() ? easyHop : hop);
  function schedule() {
    if (busy || !sessionId || length < SAMPLE_RATE * 0.4) return;
    if (!fullDue() && !(follow && total - lastLook >= tuning.leadHopSeconds * SAMPLE_RATE)) return;
    busy = true;
    const mine = generation;
    // Take in all the audio already waiting before listening to it. After a
    // stall the messages are queued up, and starting straight away would let
    // only one hop in per update, leaving the display seconds behind.
    idle = new Promise((resolve) => setTimeout(resolve, 0))
      .then(() => (mine !== generation ? undefined : fullDue() ? update() : look()))
      .catch((error) => { post({ type: 'error', message: (error && error.message) || 'The follow engine stopped. Please restart recitation.' }); })
      .finally(() => { busy = false; idle = null; schedule(); });
  }

  return {
    begin(id) {
      generation += 1; sessionId = id; length = 0; total = 0; startLength = 0; lastRun = 0; lastLook = 0; opened = false; peakRms = 0; lead.reset();
      hop = tuning.minHopSeconds * SAMPLE_RATE; easyHop = hop; newsAt = -Infinity; newest = '';
      follower = new Follower(vocabulary, skeletons, wordStart); follow = null;
      utteranceBase = 0; freeText = ''; freeQuiet = 0; lastLocated = ''; windowSeconds = tuning.windowSeconds; leadSeconds = tuning.leadWindowSeconds; slowLooks = 0;
      lettersSent = ''; stalled = 0; searches = 0; lastJump = null;
      saidAt.clear(); cursorSent = '';
    },
    /**
     * @param {{ base: number, forms: string[][], next: number }} expected accepted
     *   spellings for the words from absolute index `base`; the reader expects
     *   word `next` to be recited next.
     */
    expect(expected) {
      if (!follower || !sessionId) return;
      if (expected.base !== follower.base || expected.forms.length !== follower.forms.length) follower.setWords(expected.base, expected.forms);
      const drift = expected.next - 1 - follower.position;
      // The reader's place wins when the two disagree by more than a re-read
      // or a few words the reader has not credited yet.
      if (!follow || drift > 14 || drift < -40) { follower.setPosition(expected.next - 1); lead.reset(); }
      if (!follow) { dropFree(); follow = new FollowSession(follower, { floor: expected.next }); startLength = 0; }
      else {
        follow.floor = Math.min(follow.floor, expected.next);
        // The reader does not wait at that mistake (any more).
        if (follow.wrong && expected.next > follow.wrong.ordinal) follow.wrong = null;
      }
    },
    accept(samples) {
      if (!sessionId) return;
      const n = samples.length;
      if (n >= capacity) { buffer.set(samples.subarray(n - capacity)); length = capacity; }
      else {
        const overflow = Math.max(0, length + n - capacity);
        if (overflow) { buffer.copyWithin(0, overflow, length); length -= overflow; }
        buffer.set(samples, length); length += n;
      }
      total += n;
      {
        // The last 20 s, always: the start is found from it, and so is a new place after a jump.
        const overflow = Math.max(0, startLength + n - startCapacity);
        if (n >= startCapacity) { startBuffer.set(samples.subarray(n - startCapacity)); startLength = startCapacity; }
        else { if (overflow) { startBuffer.copyWithin(0, overflow, startLength); startLength -= overflow; } startBuffer.set(samples, startLength); startLength += n; }
      }
      schedule();
    },
    /** Stop: judge what is still open, then go quiet. */
    async finish() {
      if (idle) await idle;
      if (sessionId && length >= SAMPLE_RATE * 0.4 && total > lastRun) { busy = true; try { await update(); } finally { busy = false; } }
      if (follow) deliver(follow.finish()); else closeFree();
      generation += 1; sessionId = null; follow = null;
    },
    cancel() { generation += 1; sessionId = null; follow = null; },
    frameSeconds: FRAME_SECONDS,
    busy: () => busy,
  };
}
