// Streaming mono conversion. A bounded, phase-indexed windowed-sinc filter
// removes frequencies above the recognition band before downsampling. At 16 kHz
// the PCM passes through unchanged. Higher rates add about 1.5 ms of lookahead;
// flush drains that tail without inventing duration or dropping final samples.
export class PcmResampler {
  constructor(inputRate, outputRate = 16000, chunkSize = 1600) {
    if (!Number.isSafeInteger(inputRate) || !Number.isSafeInteger(outputRate) || outputRate <= 0 || inputRate < outputRate || inputRate > 384000 || !Number.isSafeInteger(chunkSize) || chunkSize < 1) throw new Error('Unsupported audio sample rate or chunk size');
    this.inputRate = inputRate;
    this.outputRate = outputRate;
    this.ratio = inputRate / outputRate;
    this.buffer = new Float32Array(chunkSize);
    this.offset = 0;
    this.received = 0;
    this.produced = 0;
    this.first = 0;
    this.last = 0;
    this.finished = false;
    this.radius = this.ratio === 1 ? 0 : Math.ceil(24 * this.ratio);
    this.history = new Float32Array(this.radius * 2 + Math.ceil(this.ratio) + 4);
    let a = inputRate, b = outputRate;
    while (b) { const remainder = a % b; a = b; b = remainder; }
    // Standard hardware rates use only 1 (48/96 kHz) or 160 (44.1 kHz)
    // exact phases. Unusual rates stay bounded, with interpolated kernels.
    this.phaseCount = Math.min(512, outputRate / a);
    this.kernels = [];
    if (this.radius) {
      const cutoff = 0.425 / this.ratio;
      for (let phase = 0; phase <= this.phaseCount; phase++) {
        const fraction = phase / this.phaseCount;
        const kernel = new Float64Array(this.radius * 2 + 1);
        let sum = 0;
        for (let tap = -this.radius; tap <= this.radius; tap++) {
          const distance = tap - fraction;
          const windowPosition = distance / this.radius;
          const window = Math.abs(windowPosition) <= 1 ? 0.42 + 0.5 * Math.cos(Math.PI * windowPosition) + 0.08 * Math.cos(2 * Math.PI * windowPosition) : 0;
          const sinc = distance === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * distance) / (Math.PI * distance);
          const value = window * sinc;
          kernel[tap + this.radius] = value; sum += value;
        }
        for (let tap = 0; tap < kernel.length; tap++) kernel[tap] /= sum;
        this.kernels.push(kernel);
      }
    }
  }
  send(value, emit) {
    this.buffer[this.offset++] = value;
    this.produced++;
    if (this.offset === this.buffer.length) {
      const completed = this.buffer;
      // The consumer transfers this buffer to the recognition worker.
      this.buffer = new Float32Array(completed.length); this.offset = 0;
      emit(completed);
    }
  }
  filtered(position) {
    const center = Math.floor(position);
    const phase = (position - center) * this.phaseCount;
    const index = Math.min(this.phaseCount - 1, Math.floor(phase));
    const blend = phase - index;
    const left = this.kernels[index], right = this.kernels[index + 1];
    let value = 0;
    for (let tap = -this.radius; tap <= this.radius; tap++) {
      const sampleIndex = center + tap;
      const sample = sampleIndex < 0 ? this.first : sampleIndex >= this.received ? this.last : this.history[sampleIndex % this.history.length];
      const at = tap + this.radius;
      value += sample * (left[at] + (right[at] - left[at]) * blend);
    }
    return value;
  }
  push(samples, emit) {
    if (this.finished) throw new Error('Audio conversion has already been flushed');
    for (const input of samples) {
      const value = Number.isFinite(input) ? input : 0;
      if (!this.received) this.first = value;
      this.last = value;
      this.history[this.received % this.history.length] = value;
      this.received++;
      if (!this.radius) { this.send(value, emit); continue; }
      while (this.produced * this.ratio + this.radius <= this.received - 1) {
        this.send(this.filtered(this.produced * this.ratio), emit);
      }
    }
  }
  flush(emit) {
    if (this.finished) return;
    this.finished = true;
    const total = Math.floor(this.received * this.outputRate / this.inputRate);
    while (this.produced < total) this.send(this.filtered(this.produced * this.ratio), emit);
    if (this.offset) emit(this.buffer.slice(0, this.offset));
    this.offset = 0;
  }
}
