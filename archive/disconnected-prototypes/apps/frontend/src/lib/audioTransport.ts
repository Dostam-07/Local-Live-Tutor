/**
 * Real-time audio transport layer using WebRTC for ultra-low latency
 * bidirectional audio streaming between client and server.
 *
 * Architecture:
 * - WebRTC DataChannel for control signaling (Opus frames as binary)
 * - WebRTC MediaStreamTrack for audio capture/playback
 * - Automatic reconnection with exponential backoff
 * - Opus encoding at 48kHz, 20ms frames, CBR 32kbps
 */

export type AudioTransportConfig = {
  /** Server WebSocket URL for signaling */
  signalingUrl: string;
  /** Opus encoding parameters */
  opusConfig?: {
    sampleRate: number;
    channels: number;
    frameDuration: number; // ms
    bitrate: number;
  };
  /** Reconnection settings */
  reconnect?: {
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
  };
  /** Callbacks */
  onAudioLevel?: (level: number) => void;
  onStateChange?: (state: AudioTransportState) => void;
  onError?: (error: Error) => void;
  onIncomingAudio?: (audioData: Float32Array) => void;
};

export type AudioTransportState =
  | 'disconnected'
  | 'connecting'
  | 'signaling'
  | 'connected'
  | 'reconnecting'
  | 'failed';

export type SignalingMessage =
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'ice-candidate'; candidate: RTCIceCandidateInit }
  | { type: 'audio-config'; config: OpusConfig }
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'ping' }
  | { type: 'pong' }
  | { type: 'error'; message: string };

export type OpusConfig = {
  sampleRate: number;
  channels: number;
  frameDuration: number;
  bitrate: number;
};

const DEFAULT_OPUS_CONFIG: OpusConfig = {
  sampleRate: 48000,
  channels: 1,
  frameDuration: 20,
  bitrate: 32000,
};

const DEFAULT_RECONNECT = {
  maxAttempts: 10,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
};

export class AudioTransport {
  private config: Required<AudioTransportConfig>;
  private state: AudioTransportState = 'disconnected';
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private isRecording = false;

  constructor(config: AudioTransportConfig) {
    this.config = {
      signalingUrl: config.signalingUrl,
      opusConfig: { ...DEFAULT_OPUS_CONFIG, ...config.opusConfig },
      reconnect: { ...DEFAULT_RECONNECT, ...config.reconnect },
      onAudioLevel: config.onAudioLevel ?? (() => {}),
      onStateChange: config.onStateChange ?? (() => {}),
      onError: config.onError ?? (() => {}),
      onIncomingAudio: config.onIncomingAudio ?? (() => {}),
    };
  }

  get currentState(): AudioTransportState {
    return this.state;
  }

  get isConnected(): boolean {
    return this.state === 'connected';
  }

  /** Initialize and connect to the signaling server */
  async connect(): Promise<void> {
    if (this.state !== 'disconnected' && this.state !== 'failed') {
      return;
    }

    this.setState('connecting');

    try {
      // 1. Establish WebSocket signaling connection
      await this.connectSignaling();

      // 2. Get user media (microphone)
      await this.getUserMedia();

      // 3. Create WebRTC peer connection
      await this.createPeerConnection();

      // 4. Create and send offer
      await this.createOffer();

    } catch (error) {
      this.handleError(error as Error);
      throw error;
    }
  }

  /** Disconnect and clean up */
  async disconnect(): Promise<void> {
    this.clearTimers();
    this.reconnectAttempt = 0;

    if (this.mediaRecorder) {
      this.mediaRecorder.stop();
      this.mediaRecorder = null;
    }

    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }

    if (this.audioContext) {
      await this.audioContext.close();
      this.audioContext = null;
    }

    if (this.localStream) {
      this.localStream.getTracks().forEach(t => t.stop());
      this.localStream = null;
    }

    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.setState('disconnected');
  }

  /** Start capturing and sending audio */
  async startCapture(): Promise<void> {
    if (!this.pc || this.state !== 'connected') {
      throw new Error('Transport not connected');
    }
    if (this.isRecording) return;

    this.isRecording = true;
    this.sendSignaling({ type: 'start' });
  }

  /** Stop capturing audio */
  async stopCapture(): Promise<void> {
    if (!this.isRecording) return;

    this.isRecording = false;
    this.sendSignaling({ type: 'stop' });
  }

  /** Send raw Opus frames (for custom encoding pipeline) */
  sendOpusFrames(frames: Uint8Array[]): void {
    if (this.state !== 'connected' || !this.pc) return;
    // For DataChannel-based Opus transport (future enhancement)
    // Currently using MediaRecorder → MediaStreamTrack
  }

  private async connectSignaling(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.config.signalingUrl);

      this.ws.onopen = () => {
        this.setState('signaling');
        this.startPing();
        resolve();
      };

      this.ws.onmessage = (event) => {
        try {
          const msg: SignalingMessage = JSON.parse(event.data);
          this.handleSignalingMessage(msg);
        } catch (e) {
          console.warn('Invalid signaling message:', e);
        }
      };

      this.ws.onerror = (event) => {
        reject(new Error('WebSocket connection failed'));
      };

      this.ws.onclose = () => {
        if (this.state !== 'disconnected') {
          this.scheduleReconnect();
        }
      };
    });
  }

  private async getUserMedia(): Promise<void> {
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        sampleRate: this.config.opusConfig.sampleRate,
        channelCount: this.config.opusConfig.channels,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    // Create AudioContext for level monitoring and potential processing
    this.audioContext = new AudioContext({
      sampleRate: this.config.opusConfig.sampleRate,
    });

    // Load AudioWorklet for real-time level monitoring
    try {
      await this.audioContext.audioWorklet.addModule('/audio-level-processor.js');
      const source = this.audioContext.createMediaStreamSource(this.localStream);
      this.workletNode = new AudioWorkletNode(this.audioContext, 'audio-level-processor');
      source.connect(this.workletNode);
      this.workletNode.connect(this.audioContext.destination);
      this.workletNode.port.onmessage = (e) => {
        if (e.data.type === 'level') {
          this.config.onAudioLevel(e.data.level);
        }
      };
    } catch {
      // Worklet not available, fallback to ScriptProcessor (deprecated but works)
      this.setupLegacyLevelMonitoring();
    }
  }

  private setupLegacyLevelMonitoring(): void {
    if (!this.audioContext || !this.localStream) return;
    const source = this.audioContext.createMediaStreamSource(this.localStream);
    const analyser = this.audioContext.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    analyser.connect(this.audioContext.destination);

    const buffer = new Uint8Array(analyser.frequencyBinCount);
    const checkLevel = () => {
      if (!this.isRecording) return;
      analyser.getByteFrequencyData(buffer);
      const sum = buffer.reduce((a, b) => a + b, 0);
      const level = sum / buffer.length / 255;
      this.config.onAudioLevel(level);
      requestAnimationFrame(checkLevel);
    };
    requestAnimationFrame(checkLevel);
  }

  private async createPeerConnection(): Promise<void> {
    this.pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
      bundlePolicy: 'max-bundle',
    });

    // Handle incoming audio track
    this.pc.ontrack = (event) => {
      const [remoteStream] = event.streams;
      if (remoteStream) {
        this.playRemoteAudio(remoteStream);
      }
    };

    // Handle ICE candidates
    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignaling({
          type: 'ice-candidate',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    // Connection state monitoring
    this.pc.onconnectionstatechange = () => {
      const state = this.pc?.connectionState;
      if (state === 'connected') {
        this.setState('connected');
        this.reconnectAttempt = 0;
      } else if (state === 'disconnected' || state === 'failed') {
        this.scheduleReconnect();
      }
    };

    // Add local audio track
    if (this.localStream) {
      const audioTrack = this.localStream.getAudioTracks()[0];
      if (audioTrack) {
        this.pc.addTrack(audioTrack, this.localStream);
      }
    }
  }

  private async createOffer(): Promise<void> {
    if (!this.pc) throw new Error('No peer connection');

    const offer = await this.pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: false,
    });

    await this.pc.setLocalDescription(offer);
    this.sendSignaling({
      type: 'offer',
      sdp: offer.sdp!,
    });
  }

  private async handleSignalingMessage(msg: SignalingMessage): Promise<void> {
    if (!this.pc) return;

    switch (msg.type) {
      case 'answer':
        if (msg.sdp) {
          await this.pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
        }
        break;
      case 'ice-candidate':
        if (msg.candidate) {
          await this.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        }
        break;
      case 'audio-config':
        // Server confirms Opus config or suggests changes
        break;
      case 'error':
        this.handleError(new Error(msg.message));
        break;
    }
  }

  private playRemoteAudio(stream: MediaStream): void {
    if (!this.audioContext) {
      this.audioContext = new AudioContext({ sampleRate: 48000 });
    }

    const source = this.audioContext.createMediaStreamSource(stream);
    const gainNode = this.audioContext.createGain();
    gainNode.gain.value = 1.0;

    // Analyser for visualization if needed
    const analyser = this.audioContext.createAnalyser();
    analyser.fftSize = 256;

    source.connect(gainNode).connect(analyser).connect(this.audioContext.destination);

    // Forward audio data to callback for waveform rendering
    const buffer = new Float32Array(analyser.frequencyBinCount);
    const forwardAudio = () => {
      if (this.state !== 'connected') return;
      analyser.getFloatTimeDomainData(buffer);
      this.config.onIncomingAudio(new Float32Array(buffer));
      requestAnimationFrame(forwardAudio);
    };
    requestAnimationFrame(forwardAudio);
  }

  private sendSignaling(msg: SignalingMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private startPing(): void {
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.sendSignaling({ type: 'ping' });
      }
    }, 5000);
  }

  private scheduleReconnect(): void {
    if (this.state === 'disconnected') return;
    if (this.reconnectAttempt >= this.config.reconnect.maxAttempts) {
      this.setState('failed');
      this.handleError(new Error('Max reconnection attempts reached'));
      return;
    }

    this.setState('reconnecting');
    const delay = Math.min(
      this.config.reconnect.baseDelayMs * Math.pow(2, this.reconnectAttempt),
      this.config.reconnect.maxDelayMs
    );

    this.reconnectTimer = setTimeout(() => {
      this.reconnectAttempt++;
      this.connect().catch(() => {
        // Will trigger another reconnect via onclose
      });
    }, delay);
  }

  private clearTimers(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.statsTimer) clearInterval(this.statsTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
  }

  private setState(state: AudioTransportState): void {
    if (this.state !== state) {
      this.state = state;
      this.config.onStateChange(state);
    }
  }

  private handleError(error: Error): void {
    console.error('[AudioTransport]', error);
    this.config.onError(error);
  }

  /** Get connection statistics for monitoring */
  async getStats(): Promise<RTCStatsReport | null> {
    if (!this.pc) return null;
    return this.pc.getStats();
  }
}

/**
 * AudioWorklet for real-time audio level monitoring
 * Place this file at /public/audio-level-processor.js
 */
export const AUDIO_LEVEL_PROCESSOR_CODE = `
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
`;

/**
 * Create the audio level processor file for Vite/public
 */
export function createAudioLevelProcessorFile(): string {
  return AUDIO_LEVEL_PROCESSOR_CODE;
}