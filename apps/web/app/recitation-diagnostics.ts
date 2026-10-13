/** Opt-in in-memory diagnostic capture for one recitation session.
 * Nothing here touches storage or the network; files are produced only by an
 * explicit export so the user can hand over a failing session for offline
 * replay through scripts/benchmark-recitation-worker.cjs. */

export type DiagnosticEvent = { t: number; kind: string; [key: string]: unknown };
export type DiagnosticMeta = Record<string, unknown>;
export const DIAGNOSTIC_MAX_SECONDS = 600;
const MAX_SAMPLES = DIAGNOSTIC_MAX_SECONDS * 16000;

export class RecitationDiagnosticsRecorder {
  private startNow = 0;
  private running = false;
  private finished = false;
  private meta: DiagnosticMeta = {};
  private chunks: Int16Array[] = [];
  private length = 0;
  private dropped = 0;
  private events: DiagnosticEvent[] = [];
  private endedAt = 0;

  begin(meta: DiagnosticMeta, now = performance.now()): void {
    this.startNow = now;
    this.running = true;
    this.finished = false;
    this.meta = { ...meta };
    this.chunks = [];
    this.length = 0;
    this.dropped = 0;
    this.events = [];
    this.endedAt = now;
  }

  setMeta(partial: DiagnosticMeta): void { if (this.running) Object.assign(this.meta, partial); }

  addPcm(samples: Float32Array, now = performance.now()): void {
    if (!this.running || this.finished) return;
    this.endedAt = now;
    const remaining = MAX_SAMPLES - this.length;
    if (remaining <= 0) { this.dropped += samples.length; return; }
    const kept = samples.subarray(0, remaining);
    this.dropped += samples.length - kept.length;
    const chunk = new Int16Array(kept.length);
    for (let index = 0; index < kept.length; index++) {
      const value = kept[index];
      chunk[index] = value >= 1 ? 32767 : value <= -1 ? -32768 : Math.round(value * 32768);
    }
    this.chunks.push(chunk);
    this.length += chunk.length;
  }

  event(kind: string, data?: Record<string, unknown>, now = performance.now()): void {
    if (!this.running) return;
    this.events.push({ t: Math.round((now - this.startNow) * 10) / 10, kind, ...data });
  }

  get active(): boolean { return this.running && !this.finished; }
  get hasData(): boolean { return this.running && (this.length > 0 || this.events.length > 0); }
  get startedAt(): string | null { return typeof this.meta.startedAt === 'string' ? this.meta.startedAt : null; }
  get seconds(): number { return this.length / 16000; }
  get eventCount(): number { return this.events.length; }

  finish(now = performance.now()): void {
    if (!this.running || this.finished) return;
    this.finished = true;
    this.endedAt = now;
  }

  private pcm(): Int16Array {
    const pcm = new Int16Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) { pcm.set(chunk, offset); offset += chunk.length; }
    return pcm;
  }

  exportJson(): string {
    const wavFileName = `${this.meta.baseName ?? 'diagnostic'}.wav`;
    return JSON.stringify({
      version: 1,
      meta: { ...this.meta, recordedMs: Math.round(this.endedAt - this.startNow) },
      audio: { sampleRate: 16000, samples: this.length, seconds: this.seconds, droppedSamples: this.dropped, wavFileName },
      events: this.events,
    });
  }

  exportWav(): Uint8Array | null {
    if (!this.length) return null;
    return encodeWav(this.pcm(), 16000);
  }
}

export function encodeWav(pcm: Int16Array, sampleRate: number): Uint8Array {
  const dataBytes = pcm.length * 2;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);
  const ascii = (offset: number, text: string) => { for (let index = 0; index < text.length; index++) wav[offset + index] = text.charCodeAt(index); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + dataBytes, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, dataBytes, true);
  for (let index = 0; index < pcm.length; index++) view.setInt16(44 + index * 2, pcm[index], true);
  return wav;
}
