class AudioLevelProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(128);
    this.bufferIndex = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (input.length > 0) {
      const channel = input[0];
      let sum = 0;
      for (let i = 0; i < channel.length; i++) {
        const sample = channel[i];
        sum += sample * sample;
        this.buffer[this.bufferIndex++] = sample;
        if (this.bufferIndex >= this.buffer.length) this.bufferIndex = 0;
      }
      const rms = Math.sqrt(sum / channel.length);
      const level = Math.min(rms * 10, 1); // Scale for visibility
      this.port.postMessage({ type: 'level', level });
    }
    return true;
  }
}

registerProcessor('audio-level-processor', AudioLevelProcessor);