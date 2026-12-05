class TtsPlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(1024);
    this.bufferIndex = 0;
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (output.length > 0) {
      const channel = output[0];
      // Pass through - actual audio comes from AudioBufferSourceNode
      // This worklet can be used for level monitoring
      if (inputs[0] && inputs[0].length > 0) {
        const input = inputs[0][0];
        let sum = 0;
        for (let i = 0; i < input.length; i++) {
          sum += input[i] * input[i];
        }
        const rms = Math.sqrt(sum / input.length);
        this.port.postMessage({ type: 'level', level: Math.min(rms * 10, 1) });
      }
    }
    return true;
  }
}

registerProcessor('tts-player-processor', TtsPlayerProcessor);