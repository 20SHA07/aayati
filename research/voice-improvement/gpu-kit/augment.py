"""Mistake augmentation: cut real words out of recitations and splice them into
other recitations, so the model hears text that differs from the canonical
verse and learns to write what was SAID. Pure numpy; no torch or NeMo."""
import random
import re
import unicodedata

import numpy as np

SR = 16000
FRAME = 0.08  # seconds per CTC output frame (FastConformer, 8x subsampling)
MARKS = re.compile(r"[\u064b-\u0655]")  # tanween, harakat, shadda, sukun, madda, hamza
NOT_LETTER = re.compile(r"[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]")


def skeleton(word):
    """Letters only, with alef forms folded."""
    bare = NOT_LETTER.sub("", unicodedata.normalize("NFC", word))
    return re.sub("[أإآٱ]", "ا", bare).replace("ى", "ي")


def marks(word):
    """[(letter, frozenset of vowel marks)] for every letter of the word."""
    out = []
    for char in unicodedata.normalize("NFC", word):
        if MARKS.match(char):
            if out:
                out[-1][1].add(char)
        elif not NOT_LETTER.match(char):
            out.append((re.sub("[أإآٱ]", "ا", char).replace("ى", "ي"), set()))
    return [(letter, frozenset(found)) for letter, found in out]


def vowel_conflict(expected, heard):
    """True when the heard word carries a vowel that disagrees with the expected
    one. Unmarked letters are no evidence (same rule as tashkeel.ts)."""
    a, b = marks(expected), marks(heard)
    if [x for x, _ in a] != [x for x, _ in b]:
        return False
    return any(found and wanted and found != wanted for (_, wanted), (_, found) in zip(a, b))


def ctc_align(logp, tokens, blank):
    """Viterbi forced alignment. logp [T, V]; returns [(first, last)] frames per
    token, or None when the audio is too short for the text."""
    T, N = logp.shape[0], len(tokens)
    S = 2 * N + 1
    emit = np.array([blank if s % 2 == 0 else tokens[s // 2] for s in range(S)])
    if N == 0 or T < N:
        return None
    score = np.full(S, -np.inf)
    score[0], score[1] = logp[0, blank], logp[0, emit[1]]
    back = np.zeros((T, S), dtype=np.int8)  # how many states back we came from
    # A blank between two different tokens may be skipped; between equal ones it may not.
    can_skip = np.array([s % 2 == 1 and s >= 3 and emit[s] != emit[s - 2] for s in range(S)])
    for t in range(1, T):
        one = np.concatenate(([-np.inf], score[:-1]))
        two = np.where(can_skip, np.concatenate(([-np.inf, -np.inf], score[:-2])), -np.inf)
        stacked = np.stack([score, one, two])
        choice = stacked.argmax(0)
        back[t] = choice
        score = stacked[choice, np.arange(S)] + logp[t, emit]
    state = S - 1 if score[S - 1] >= score[S - 2] else S - 2
    if not np.isfinite(score[state]):
        return None
    spans = [[None, None] for _ in range(N)]
    for t in range(T - 1, -1, -1):
        if state % 2 == 1:
            span = spans[state // 2]
            span[0] = t
            if span[1] is None:
                span[1] = t
        state -= int(back[t, state])
    return [tuple(span) for span in spans] if all(s[0] is not None for s in spans) else None


def word_spans(spans, lengths, total_seconds):
    """Turns per-token frame spans into per-word (start, end) seconds. A word
    runs from the middle of the gap before it to the middle of the gap after."""
    bounds, at = [], 0
    for length in lengths:
        bounds.append((spans[at][0] * FRAME, (spans[at + length - 1][1] + 1) * FRAME))
        at += length
    out = []
    for i, (start, end) in enumerate(bounds):
        left = 0.0 if i == 0 else (bounds[i - 1][1] + start) / 2
        right = total_seconds if i == len(bounds) - 1 else (end + bounds[i + 1][0]) / 2
        out.append((left, min(right, total_seconds)))
    return out


def splice(audio, span, insert, fade=160):
    """Replaces audio[span] (seconds) with `insert`, cross-fading both joins."""
    head = audio[: int(span[0] * SR)].copy()
    tail = audio[int(span[1] * SR):].copy()
    mid = insert.copy()
    ramp = np.linspace(0, 1, fade, dtype=np.float32)
    n = min(fade, len(head), len(mid))
    if n:
        mid[:n] = mid[:n] * ramp[:n] + head[-n:] * (1 - ramp[:n])
        head = head[:-n]
    n = min(fade, len(tail), len(mid))
    if n:
        tail[:n] = tail[:n] * ramp[:n] + mid[-n:] * (1 - ramp[:n])
        mid = mid[:-n]
    return np.concatenate([head, mid, tail]).astype(np.float32)


def roughen(audio, rng):
    """Makes clean studio audio sound more like a learner's laptop or phone:
    a little room echo, a duller microphone, background noise, a quieter level."""
    gen = np.random.default_rng(rng.getrandbits(32))
    out = audio.astype(np.float32)
    if rng.random() < 0.5:  # short decaying echo
        tail = int(SR * rng.uniform(0.05, 0.25))
        room = gen.standard_normal(tail).astype(np.float32) * np.exp(-6.0 * np.arange(tail) / tail).astype(np.float32)
        room *= rng.uniform(0.15, 0.5) / max(float(np.sqrt((room ** 2).sum())), 1e-6)
        room[0] = 1.0
        size = len(out) + tail - 1
        out = np.fft.irfft(np.fft.rfft(out, size) * np.fft.rfft(room, size), size)[: len(audio)].astype(np.float32)
    if rng.random() < 0.4:  # weak high frequencies
        width = rng.choice([2, 3, 4])
        out = np.convolve(out, np.full(width, 1.0 / width, dtype=np.float32), mode="same")
    noise = gen.standard_normal(len(out)).astype(np.float32)
    if rng.random() < 0.6:  # rumble rather than hiss
        noise = np.convolve(noise, np.full(8, 1.0 / 8, dtype=np.float32), mode="same")
    power = float(np.sqrt(np.mean(out ** 2))) if len(out) else 0.0
    noise *= power / max(float(np.sqrt(np.mean(noise ** 2))), 1e-6) / 10 ** (rng.uniform(12, 35) / 20)
    out = (out + noise) * rng.uniform(0.3, 1.0)
    return np.clip(out, -1.0, 1.0).astype(np.float32)


def make_mistake(audio, words, spans, bank, load, rng=random, kinds=("vowel", "word", "skip"), weights=(0.6, 0.25, 0.15)):
    """One mistaken rendering of a verse.

    bank: skeleton -> [(word, clip_id, start, end)]; load(clip_id) -> samples.
    Returns dict(audio, text, index, kind, canonical, said) or None."""
    if len(words) < 3:
        return None
    kind = rng.choices(kinds, weights)[0]
    order = list(range(len(words)))
    rng.shuffle(order)
    for i in order:
        start, end = spans[i]
        if not 0.2 <= end - start <= 3.0:
            continue
        if kind == "skip":
            said = ""
            piece = np.zeros(0, dtype=np.float32)
        else:
            if kind == "vowel":
                donors = [d for d in bank.get(skeleton(words[i]), []) if vowel_conflict(words[i], d[0])]
            else:
                keys = [k for k in rng.sample(list(bank), min(40, len(bank))) if k != skeleton(words[i])]
                donors = [d for k in keys for d in bank[k][:1]]
            if not donors:
                continue
            said, clip, a, b = rng.choice(donors)
            piece = load(clip)[int(a * SR): int(b * SR)]
        spoken = words[:i] + ([said] if said else []) + words[i + 1:]
        return {"audio": splice(audio, (start, end), piece), "text": " ".join(spoken),
                "index": i, "kind": kind, "canonical": words[i], "said": said}
    return None
