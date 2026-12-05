/**
 * Backchannel Model — Lightweight Model for Conversational Acknowledgements
 *
 * Generates appropriate backchannels (acknowledgements, continuations, etc.)
 * based on conversational context. Runs locally for <100ms latency.
 */

import { EventEmitter } from "events";

export type BackchannelType =
  | "acknowledgement"
  | "continuation"
  | "clarification"
  | "empathy"
  | "agreement"
  | "surprise"
  | "understanding";

export type BackchannelContext = {
  /** Recent user transcript */
  recentTranscript: string;
  /** Current conversation topic */
  topic?: string;
  /** User's emotional tone (if detectable) */
  tone?: "neutral" | "confused" | "frustrated" | "excited" | "uncertain";
  /** Whether AI is currently explaining something */
  isExplaining: boolean;
  /** Whether user just asked a question */
  userAskedQuestion: boolean;
  /** Time since last backchannel (ms) */
  timeSinceLastBackchannel: number;
  /** Conversation phase */
  phase: "listening" | "reasoning" | "speaking";
  /** User's expertise level */
  userExpertise?: "beginner" | "intermediate" | "advanced";
};

export type BackchannelCandidate = {
  text: string;
  type: BackchannelType;
  confidence: number;
  appropriate: boolean;
  reason: string;
};

export type BackchannelModelConfig = {
  /** Minimum time between backchannels (ms) */
  minIntervalMs: number;
  /** Maximum time between backchannels during active listening (ms) */
  maxIntervalMs: number;
  /** Confidence threshold for generation */
  confidenceThreshold: number;
  /** Enable empathetic responses */
  enableEmpathy: boolean;
  /** Enable clarification prompts */
  enableClarification: boolean;
};

const DEFAULT_CONFIG = {
  minIntervalMs: 2000,
  maxIntervalMs: 8000,
  confidenceThreshold: 0.6,
  enableEmpathy: true,
  enableEmpathy: true,
};

export class BackchannelModel extends EventEmitter {
  private config: Required<BackchannelModelConfig>;
  private lastBackchannelTime = 0;
  private lastBackchannelText = "";
  private backchannelHistory: Array<{ text: string; type: string; timestamp: number }> = [];

  // Template backchannels by type
  private templates: Record<BackchannelType, string[]> = {
    acknowledgement: [
      "Mm-hmm",
      "Right",
      "I see",
      "Got it",
      "Okay",
      "Sure",
      "Understood",
      "Yep",
      "Absolutely",
      "Exactly",
    ],
    continuation: [
      "Go on",
      "And then?",
      "What happened next?",
      "Continue",
      "Tell me more",
      "I'm following",
      "Keep going",
      "What else?",
    ],
    clarification: [
      "Could you clarify that?",
      "What do you mean by that?",
      "Can you rephrase?",
      "I want to make sure I understand",
      "Let me make sure I got that right",
    ],
    empathy: [
      "That sounds frustrating",
      "I can see why that's confusing",
      "That's a tough one",
      "I hear you",
      "That makes sense",
    ],
    agreement: [
      "Exactly right",
      "You've got it",
      "That's correct",
      "Spot on",
      "Precisely",
    ],
    surprise: [
      "Really?",
      "No way!",
      "Interesting!",
      "I didn't know that",
      "Wow",
    ],
    understanding: [
      "That makes sense",
      "I get it now",
      "That clicks",
      "Now I see",
      "Ah, I see",
    ],
  };

  // Keywords that trigger specific backchannel types
  private triggers: Record<BackchannelType, RegExp[]> = {
    acknowledgement: [
      /\b(is|was|are|were|am|have|has|had|do|does|did|can|could|will|would|should|must)\b/i,
    ],
    continuation: [
      /\b(and|then|so|because|but|however|also|additionally|furthermore)\b/i,
      /\?$/,
    ],
    clarification: [
      /\b(what|why|how|when|where|which|who)\b/i,
      /\b(mean|confused|unclear|understand)\b/i,
    ],
    empathy: [
      /\b(frustrated|confused|difficult|hard|stuck|struggling|overwhelmed)\b/i,
      /\b(wrong|mistake|error|failed)\b/i,
    ],
    agreement: [
      /\b(right|correct|exactly|yes|yeah|true|agree)\b/i,
    ],
    surprise: [
      /\b(wow|amazing|incredible|unexpected|surprising|never knew)\b/i,
    ],
    understanding: [
      /\b(now I|I see|I get|that makes|clicks|ah)\b/i,
    ],
  };

  constructor(config: Partial<BackchannelModelConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Generate appropriate backchannel for the current context */
  generate(context: BackchannelContext): BackchannelCandidate | null {
    const now = Date.now();
    const timeSinceLast = now - this.lastBackchannelTime;

    // Check minimum interval
    if (timeSinceLast < this.config.minIntervalMs) {
      return null;
    }

    // Check if we should generate based on max interval
    const shouldGenerate =
      timeSinceLast >= this.config.maxIntervalMs ||
      this.shouldGenerateNow(context);

    if (!shouldGenerate) {
      return null;
    }

    // Determine appropriate backchannel type
    const type = this.selectBackchannelType(context);
    if (!type) return null;

    // Select specific text
    const text = this.selectText(type, context);
    if (!text) return null;

    // Calculate confidence
    const confidence = this.calculateConfidence(type, context);

    if (confidence < this.config.confidenceThreshold) {
      return null;
    }

    // Check for repetition
    if (this.isRepetitive(text)) {
      return null;
    }

    // Update history
    this.lastBackchannelTime = Date.now();
    this.lastBackchannelText = text;
    this.backchannelHistory.push({
      text,
      type,
      timestamp: Date.now(),
    });

    // Keep history manageable
    if (this.backchannelHistory.length > 20) {
      this.backchannelHistory.shift();
    }

    return {
      text,
      type,
      confidence,
      appropriate: true,
      reason: `Generated ${type} backchannel for ${context.phase} phase`,
    };
  }

  /** Determine if we should generate a backchannel now */
  private shouldGenerateNow(context: BackchannelContext): boolean {
    // Always generate during active listening if enough time passed
    if (context.phase === "listening" && context.timeSinceLastBackchannel > this.config.maxIntervalMs) {
      return true;
    }

    // Generate during reasoning if user seems to be waiting
    if (context.phase === "reasoning" && context.timeSinceLastBackchannel > 3000) {
      return true;
    }

    // Generate during speaking if user interrupts or pauses
    if (context.phase === "speaking") {
      return false; // Don't interrupt AI speech
    }

    return false;
  }

  /** Select appropriate backchannel type based on context */
  private selectBackchannelType(context: BackchannelContext): BackchannelType | null {
    const transcript = context.recentTranscript.toLowerCase();

    // Check for explicit triggers
    for (const [type, patterns] of Object.entries(this.triggers)) {
      for (const pattern of patterns) {
        if (pattern.test(transcript)) {
          return type as BackchannelType;
        }
      }
    }

    // Context-based selection
    if (context.userAskedQuestion) {
      return "acknowledgement";
    }

    if (context.isExplaining) {
      return "continuation";
    }

    if (context.tone === "frustrated" || context.tone === "confused") {
      if (this.config.enableEmpathy) return "empathy";
      return "clarification";
    }

    if (context.tone === "excited") {
      return "surprise";
    }

    // Default based on phase
    switch (context.phase) {
      case "listening":
        return "acknowledgement";
      case "reasoning":
        return "continuation";
      default:
        return "acknowledgement";
    }
  }

  /** Select specific text for the backchannel type */
  private selectText(type: BackchannelType, context: BackchannelContext): string | null {
    const templates = this.templates[type];
    if (!templates || templates.length === 0) return null;

    // Filter out recently used
    const recentTexts = this.backchannelHistory.slice(-5).map(h => h.text);
    const available = templates.filter(t => !recentTexts.includes(t));

    const pool = available.length > 0 ? available : templates;

    // Select based on context
    let selected = pool[Math.floor(Math.random() * pool.length)];

    // Adjust for user expertise
    if (context.userExpertise === "beginner") {
      // Prefer simpler, more encouraging backchannels
      if (type === "acknowledgement") {
        selected = selected === "Right" ? "That's right" : selected;
      }
    }

    return selected;
  }

  /** Calculate confidence score for the backchannel */
  private calculateConfidence(type: BackchannelType, context: BackchannelContext): number {
    let confidence = 0.5;

    // Base confidence by type
    const typeConfidence: Record<BackchannelType, number> = {
      acknowledgement: 0.8,
      continuation: 0.7,
      clarification: 0.6,
      empathy: 0.6,
      agreement: 0.7,
      surprise: 0.5,
      understanding: 0.7,
    };

    confidence = typeConfidence[type] || 0.5;

    // Adjust based on transcript triggers
    const transcript = context.recentTranscript.toLowerCase();
    for (const pattern of this.triggers[type] || []) {
      if (pattern.test(transcript)) {
        confidence += 0.2;
        break;
      }
    }

    // Adjust based on phase
    if (context.phase === "listening" && (type === "acknowledgement" || type === "continuation")) {
      confidence += 0.1;
    }

    // Adjust based on tone
    if (context.tone === "frustrated" && type === "empathy") confidence += 0.2;
    if (context.tone === "confused" && type === "clarification") confidence += 0.2;
    if (context.tone === "excited" && type === "surprise") confidence += 0.2;

    // Penalize recent repetition
    if (this.isRepetitive(this.templates[type][0])) {
      confidence -= 0.3;
    }

    return Math.min(Math.max(confidence, 0), 1);
  }

  /** Check if text is repetitive */
  private isRepetitive(text: string): boolean {
    const recent = this.backchannelHistory.slice(-3).map(h => h.text.toLowerCase());
    return recent.includes(text.toLowerCase());
  }

  /** Reset model state */
  reset(): void {
    this.lastBackchannelTime = 0;
    this.lastBackchannelText = "";
    this.backchannelHistory = [];
  }

  /** Get model state */
  getState() {
    return {
      lastBackchannelTime: this.lastBackchannelTime,
      lastBackchannelText: this.lastBackchannelText,
      historyLength: this.backchannelHistory.length,
      recentHistory: this.backchannelHistory.slice(-5),
    };
  }
}

/**
 * Lightweight neural backchannel model (for future ONNX integration)
 */
export class NeuralBackchannelModel extends EventEmitter {
  private session: any = null; // ONNX InferenceSession
  private vocab: Map<string, number> = new Map();
  private reverseVocab: Map<number, string> = new Map();
  private isLoaded = false;

  async load(modelPath: string): Promise<void> {
    // Load ONNX model and vocabulary
    // this.session = await InferenceSession.create(modelPath);
    // Load vocab from JSON
    this.isLoaded = true;
  }

  async predict(context: BackchannelContext): Promise<BackchannelCandidate | null> {
    if (!this.isLoaded) return null;

    // Encode context to token IDs
    // const inputIds = this.encodeContext(context);
    // const inputTensor = new Tensor("int64", BigInt64Array.from(inputIds), [1, inputIds.length]);

    // const results = await this.session.run({ input: inputTensor });
    // const logits = results.output.data as Float32Array;

    // Decode prediction
    // return this.decodePrediction(logits, context);

    return null; // Placeholder
  }

  private encodeContext(context: BackchannelContext): bigint[] {
    // Encode context to token IDs
    return [];
  }

  private decodePrediction(logits: Float32Array, context: BackchannelContext): BackchannelCandidate | null {
    // Decode model output to backchannel
    return null;
  }
}