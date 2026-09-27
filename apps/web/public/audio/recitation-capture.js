/* global AudioWorkletProcessor, registerProcessor, sampleRate */
import { PcmResampler } from './pcm-resampler.js';

class RecitationCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.resampler = new PcmResampler(sampleRate);
    this.running = true;
    this.port.onmessage = ({ data }) => {
      if (data.type === 'flush') {
        this.running = false;
        this.resampler.flush((samples) => this.send(samples));
        this.port.postMessage({ type: 'flushed' });
      }
    };
  }
  send(samples) {
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    this.port.postMessage({ type: 'audio', samples, level: Math.min(1, Math.sqrt(energy / samples.length) * 8) }, [samples.buffer]);
  }
  process(inputs) {
    const channels = inputs[0];
    if (this.running && channels?.length) {
      const mono = new Float32Array(channels[0].length);
      for (const channel of channels) for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length;
      this.resampler.push(mono, (samples) => this.send(samples));
    }
    // The output is left silent: microphone audio is never played back.
    return true;
  }
}
registerProcessor('recitation-capture', RecitationCapture);
