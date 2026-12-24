// What the reciter's voice is doing right now, for the wave in the mic bar:
// how loud it is and whether it has risen or fallen against their own usual
// pitch. Pauses show as gaps, so the pace shows as the wave moves along.
// Nothing here is stored or scored; it is read from audio already in memory.
import { pitchTrack } from './melody.ts';

export type VoiceBeat = {
  /** 0 for silence, 1 for the loudest this voice has recently been. */
  loud: number;
  /** -1 (well below their usual pitch) to 1 (well above). */
  tone: number;
};

export const BEAT_SECONDS = 0.09;
const RATE = 16000;
/** One pitch frame and the longest period looked for. */
const PITCH_WINDOW = 880;
const QUIET = 0.008;
const SEMITONES_SHOWN = 5;

export function createVoiceMeter() {
  const listeners = new Set<(beat: VoiceBeat | null) => void>();
  const tail = new Float32Array(PITCH_WINDOW);
  let squares = 0; let count = 0; let peak = 0.05; let usual: number | null = null; let tone = 0;
  const emit = (beat: VoiceBeat | null) => { for (const listener of listeners) listener(beat); };
  return {
    push(samples: Float32Array) {
      if (!listeners.size) return;
      const kept = Math.min(samples.length, PITCH_WINDOW);
      tail.copyWithin(0, kept);
      tail.set(samples.subarray(samples.length - kept), PITCH_WINDOW - kept);
      for (const sample of samples) squares += sample * sample;
      count += samples.length;
      if (count < RATE * BEAT_SECONDS) return;
      const level = Math.sqrt(squares / count);
      squares = 0; count = 0;
      if (level < QUIET) { emit({ loud: 0, tone: 0 }); return; }
      peak = Math.max(level, peak * 0.995);
      const hz = pitchTrack(tail, RATE).at(-1);
      if (hz) {
        const pitch = 12 * Math.log2(hz);
        // Their own pitch is the middle line, and it follows them slowly.
        usual = usual === null ? pitch : usual + (pitch - usual) * 0.04;
        tone = Math.max(-1, Math.min(1, (pitch - usual) / SEMITONES_SHOWN));
      }
      emit({ loud: Math.min(1, Math.sqrt(level / peak)), tone });
    },
    /** The microphone has closed. */
    reset() { squares = 0; count = 0; peak = 0.05; usual = null; tone = 0; tail.fill(0); emit(null); },
    listen(listener: (beat: VoiceBeat | null) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

export const voiceMeter = createVoiceMeter();
