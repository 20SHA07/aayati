// Streaming, channel-independent sample-rate conversion. Fractional samples are
// carried between render quanta, so 44.1 kHz input does not drift over a session.
export class PcmResampler {
  constructor(inputRate, outputRate = 16000, chunkSize = 1600) {
    if (!Number.isFinite(inputRate) || !Number.isFinite(outputRate) || outputRate <= 0 || inputRate < outputRate || !Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error('Unsupported audio sample rate or chunk size');
    this.ratio = inputRate / outputRate;
    this.remaining = this.ratio;
    this.sum = 0;
    this.buffer = new Float32Array(chunkSize);
    this.offset = 0;
  }
  push(samples, emit) {
    for (const value of samples) {
      let available = 1;
      while (available > 1e-9) {
        const weight = Math.min(available, this.remaining);
        this.sum += (Number.isFinite(value) ? value : 0) * weight;
        this.remaining -= weight;
        available -= weight;
        if (this.remaining < 1e-9) {
          this.buffer[this.offset++] = this.sum / this.ratio;
          this.sum = 0;
          this.remaining = this.ratio;
          if (this.offset === this.buffer.length) {
            const completed = this.buffer;
            // The consumer transfers ownership to another thread. Allocate
            // before emit: the old buffer may be detached inside the callback.
            this.buffer = new Float32Array(completed.length);
            this.offset = 0;
            emit(completed);
          }
        }
      }
    }
  }
  flush(emit) {
    if (this.offset) emit(this.buffer.slice(0, this.offset));
    this.offset = 0;
  }
}
