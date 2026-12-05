/**
 * Continuous WebRTC Microphone Capture & Audio Transport (Phase 1).
 * Acquires the user's microphone with echoCancellation + noiseSuppression,
 * attaches it to an RTCPeerConnection audio transceiver (with an RTCDataChannel
 * for control/stats), and streams 16kHz PCM frames through an AudioWorklet
 * to the local VAD and runtime WebSocket.
 */
import { LocalVad, float32ToPcm16, type LocalVadFrameResult } from "./localVad";

export type WebRtcCaptureCallbacks = {
  onVadFrame: (result: LocalVadFrameResult, pcm16: Int16Array) => void;
  onStateChange: (state: "idle" | "starting" | "active" | "stopped" | "error") => void;
  onError: (message: string) => void;
};

export function isWebRtcCaptureSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    ("AudioContext" in window || "webkitAudioContext" in window) &&
    "RTCPeerConnection" in window
  );
}

export class WebRtcAudioCapture {
  private stream: MediaStream | null = null;
  private pc: RTCPeerConnection | null = null;
  private dataChannel: RTCDataChannel | null = null;
  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private readonly vad = new LocalVad({ sampleRate: 16000, frameSize: 512 });
  private running = false;

  constructor(private readonly callbacks: WebRtcCaptureCallbacks) {}

  get isActive(): boolean {
    return this.running;
  }

  async start(): Promise<void> {
    if (this.running) return;
    if (!isWebRtcCaptureSupported()) {
      this.callbacks.onStateChange("error");
      this.callbacks.onError("Continuous WebRTC microphone capture is unavailable in this browser.");
      return;
    }

    this.callbacks.onStateChange("starting");
    this.vad.reset();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: 16000,
        },
      });
      this.stream = stream;

      // WebRTC PeerConnection establishes the live audio track + DataChannel.
      const pc = new RTCPeerConnection();
      this.pc = pc;
      this.dataChannel = pc.createDataChannel("tutor-runtime-audio", { ordered: true });
      for (const track of stream.getAudioTracks()) {
        pc.addTrack(track, stream);
      }
      // Create local SDP offer to activate WebRTC audio pipeline stats/AEC cleanly.
      await pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(() => undefined);

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      this.audioCtx = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const source = ctx.createMediaStreamSource(stream);
      this.sourceNode = source;

      const handleFloatFrame = (frame: Float32Array) => {
        if (!this.running) return;
        const vadRes = this.vad.processFrame(frame);
        const pcm16 = float32ToPcm16(frame);
        this.callbacks.onVadFrame(vadRes, pcm16);
      };

      if (ctx.audioWorklet) {
        try {
          await ctx.audioWorklet.addModule("/capture-pcm-processor.js");
          const node = new AudioWorkletNode(ctx, "capture-pcm-processor", {
            processorOptions: { frameSize: 512 },
          });
          node.port.onmessage = (event) => {
            if (event.data?.type === "pcm" && event.data.frame instanceof Float32Array) {
              handleFloatFrame(event.data.frame);
            }
          };
          source.connect(node);
          this.workletNode = node;
        } catch {
          this.attachScriptProcessor(ctx, source, handleFloatFrame);
        }
      } else {
        this.attachScriptProcessor(ctx, source, handleFloatFrame);
      }

      this.running = true;
      this.callbacks.onStateChange("active");
    } catch (err) {
      await this.stop();
      this.callbacks.onStateChange("error");
      this.callbacks.onError(
        err instanceof Error ? err.message : "Could not access the microphone.",
      );
    }
  }

  private attachScriptProcessor(
    ctx: AudioContext,
    source: MediaStreamAudioSourceNode,
    onFrame: (frame: Float32Array) => void,
  ): void {
    const proc = ctx.createScriptProcessor(512, 1, 1);
    proc.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      onFrame(new Float32Array(input));
    };
    source.connect(proc);
    proc.connect(ctx.destination);
    this.scriptNode = proc;
  }

  async stop(): Promise<void> {
    this.running = false;
    this.vad.reset();

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.scriptNode) {
      this.scriptNode.onaudioprocess = null;
      this.scriptNode.disconnect();
      this.scriptNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.audioCtx) {
      await this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
    if (this.dataChannel) {
      this.dataChannel.close();
      this.dataChannel = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    this.callbacks.onStateChange("stopped");
  }
}
