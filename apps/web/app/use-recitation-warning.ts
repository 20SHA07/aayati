'use client';

import { useCallback, useLayoutEffect, useRef } from 'react';

export type RecitationWarningEffect = 'Bounce' | 'Chime' | 'Soft';
type WarningVoice = { oscillator: OscillatorNode; gain: GainNode };
type ContextFactory = () => AudioContext | null;

function createWarningContext() {
  if (typeof window === 'undefined' || !window.AudioContext) return null;
  return new AudioContext({ latencyHint: 'interactive' });
}

function selectedEffect(): RecitationWarningEffect {
  try { return warningEffect(localStorage.getItem('hifz-mistake-effect')); }
  catch { return 'Bounce'; }
}

function warningEffect(value: unknown): RecitationWarningEffect {
  return value === 'Chime' || value === 'Soft' ? value : 'Bounce';
}

function disconnect(voice: WarningVoice) {
  voice.oscillator.onended = null;
  try { voice.oscillator.disconnect(); } catch { /* Already disconnected. */ }
  try { voice.gain.disconnect(); } catch { /* Already disconnected. */ }
}

/** Original, quiet two-note cue; nothing is connected to microphone capture. */
function scheduleWarning(context: AudioContext, effect: RecitationWarningEffect, onEnded: (voice: WarningVoice) => void) {
  const frequencies = effect === 'Chime' ? [784, 1046] : effect === 'Soft' ? [440, 349] : [660, 510];
  const volume = effect === 'Chime' ? 0.03 : effect === 'Soft' ? 0.025 : 0.035;
  const start = context.currentTime + 0.005;
  const voices: WarningVoice[] = [];
  try {
    frequencies.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const voice = { oscillator, gain };
      voices.push(voice);
      const onset = start + index * 0.12;
      const end = onset + (index === 0 ? 0.09 : 0.13);
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, onset);
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.exponentialRampToValueAtTime(volume, onset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.onended = () => { disconnect(voice); onEnded(voice); };
      oscillator.start(onset);
      oscillator.stop(end + 0.005);
    });
    return voices;
  } catch (error) {
    voices.forEach((voice) => { try { voice.oscillator.stop(); } catch { /* Not started. */ } disconnect(voice); });
    throw error;
  }
}

/** Independently testable owner of playback and asynchronous autoplay races. */
export class RecitationWarningPlayer {
  private context: AudioContext | null = null;
  private ready: Promise<void> | null = null;
  private voices = new Set<WarningVoice>();
  private generation = 0;
  private unresolvedKey: string | null = null;
  private prepared = false;
  private enabled = true;
  private active = true;
  private effect: RecitationWarningEffect = 'Bounce';
  private finishing = false;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly makeContext: ContextFactory;
  private readonly readEffect: () => RecitationWarningEffect;

  constructor(makeContext: ContextFactory = createWarningContext, readEffect: () => RecitationWarningEffect = selectedEffect) {
    this.makeContext = makeContext;
    this.readEffect = readEffect;
  }

  configure(enabled: boolean, active: boolean) {
    this.enabled = enabled;
    this.active = active;
    if (!active) this.stop();
    else if (!enabled) this.clear();
  }

  /** Must be called directly from the start button, before its first await. */
  prepare() {
    this.stop();
    if (!this.enabled || !this.active) return;
    this.prepared = true;
    try {
      this.effect = warningEffect(this.readEffect());
      if (!this.context || this.context.state === 'closed') this.context = this.makeContext();
      const context = this.context;
      if (!context) return;
      // Calling resume here preserves user activation. notify only waits for it;
      // recognition results never try to unlock audio outside the start gesture.
      this.ready = context.state === 'running' ? Promise.resolve() : context.resume();
      void this.ready.catch(() => undefined);
    } catch { this.ready = null; }
  }

  /** Only pass a stable missed-word key after a final recognition result. */
  notify(key: string) {
    const context = this.context;
    const ready = this.ready;
    if (!key || !this.prepared || !this.enabled || !this.active || !context || !ready || this.unresolvedKey === key) return;
    this.clear();
    this.unresolvedKey = key;
    const generation = this.generation;
    void ready.then(() => {
      if (generation !== this.generation || context !== this.context || !this.prepared || !this.enabled || !this.active || context.state !== 'running') return;
      try {
        const voices = scheduleWarning(context, this.effect, (voice) => { this.voices.delete(voice); if (this.finishing && !this.voices.size) this.stop(); });
        voices.forEach((voice) => this.voices.add(voice));
      } catch { /* Audio feedback must never interrupt recitation. */ }
    }).catch(() => undefined);
  }

  /** Correcting the word cancels any queued cue and allows a future warning. */
  clear() {
    this.generation++;
    this.unresolvedKey = null;
    const now = this.context?.currentTime ?? 0;
    this.voices.forEach((voice) => {
      try {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(0, now);
        voice.oscillator.stop();
      } catch { /* The short tone may already have ended. */ }
      disconnect(voice);
    });
    this.voices.clear();
  }

  /** A deliberate mistake pause may finish its one cue after input stops.
   * Ordinary stop, navigation, disabling sound, and cleanup still cancel it. */
  finishCue() {
    this.finishing = true;
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => this.stop(), 1500);
  }

  stop() {
    this.finishing = false;
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    this.prepared = false;
    this.clear();
    const context = this.context;
    this.context = null;
    this.ready = null;
    if (context && context.state !== 'closed') {
      try { void context.close().catch(() => undefined); } catch { /* Browser audio is already gone. */ }
    }
  }

  close() { this.stop(); }
}

/** active refers to the reader lifetime; stop explicitly when recitation ends. */
export function useRecitationWarning(enabled: boolean, active = true) {
  const player = useRef(new RecitationWarningPlayer());
  useLayoutEffect(() => { player.current.configure(enabled, active); }, [enabled, active]);
  useLayoutEffect(() => {
    const current = player.current;
    return () => current.close();
  }, []);
  const prepare = useCallback(() => player.current.prepare(), []);
  const notify = useCallback((key: string) => player.current.notify(key), []);
  const clear = useCallback(() => player.current.clear(), []);
  const stop = useCallback(() => player.current.stop(), []);
  const finishCue = useCallback(() => player.current.finishCue(), []);
  return { prepare, notify, clear, stop, finishCue };
}

/** The settings preview uses the very same cue as live missed-word warnings. */
export function previewRecitationWarning(effect: string) {
  let context: AudioContext | null = null;
  const close = () => {
    if (context && context.state !== 'closed') {
      try { void context.close().catch(() => undefined); } catch { /* Preview is optional. */ }
    }
  };
  try {
    context = createWarningContext();
    if (!context) return;
    const audio = context;
    void audio.resume().then(() => {
      if (audio.state !== 'running') { close(); return; }
      let remaining = 2;
      scheduleWarning(audio, warningEffect(effect), () => { if (--remaining === 0) close(); });
    }).catch(close);
  } catch { close(); }
}
