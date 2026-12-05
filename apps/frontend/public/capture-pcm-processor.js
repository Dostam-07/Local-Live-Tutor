/**
 * AudioWorklet processor that captures continuous mono PCM frames at the
 * AudioContext sample rate and posts 512-sample Float32 chunks to the main thread.
 */
class CapturePcmProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.frameSize = options?.processorOptions?.frameSize || 512;
    this.buffer = new Float32Array(this.frameSize);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      this.buffer[this.offset++] = channel[i];
      if (this.offset >= this.frameSize) {
        const frame = new Float32Array(this.buffer);
        this.port.postMessage({ type: "pcm", frame }, [frame.buffer]);
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor("capture-pcm-processor", CapturePcmProcessor);
