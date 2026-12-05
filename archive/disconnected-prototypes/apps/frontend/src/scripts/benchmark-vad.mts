#!/usr/bin/env tsx
/**
 * VAD Benchmark Script
 *
 * Tests Voice Activity Detection accuracy and latency
 * Run with: pnpm benchmark:vad
 */

import { SileroVadService } from "../../backend/src/services/audio/sileroVad";

interface BenchmarkConfig {
  modelPath: string;
  corpusPath: string;
  threshold: number;
  targetFPR: number;
  verbose: boolean;
}

const DEFAULT_CONFIG: BenchmarkConfig = {
  modelPath: "./models/silero_vad.onnx",
  corpusPath: "./benchmarks/corpus/silero-test",
  threshold: 0.5,
  targetFPR: 0.03,
  verbose: true,
};

interface VadResult {
  speechProb: number;
  isSpeech: boolean;
  segmentStart: boolean;
  segmentEnd: boolean;
  segmentAudio: Float32Array;
  timestamp: number;
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runVadBenchmark(config: BenchmarkConfig): Promise<void> {
  console.log("[Benchmark] Starting VAD benchmark...");
  console.log(`[Benchmark] Model: ${config.modelPath}`);
  console.log(`[Benchmark] Threshold: ${config.threshold}`);
  console.log(`[Benchmark] Target FPR: ${config.targetFPR}`);

  const vad = new SileroVadService({
    modelPath: config.modelPath,
    sampleRate: 16000,
    chunkSize: 512,
    threshold: config.threshold,
    minSpeechFrames: 3,
    minSilenceFrames: 10,
    minSpeechDurationMs: 100,
    maxSpeechDurationMs: 30000,
  });

  await vad.initialize();
  console.log("[Benchmark] VAD initialized");

  // In a real benchmark, we would load the test corpus
  // For now, we'll simulate with synthetic data
  const testCases = [
    { name: "silence", audio: new Float32Array(16000).fill(0), expectedSpeech: false },
    { name: "speech", audio: generateSineWave(16000, 440, 0.1), expectedSpeech: true },
    { name: "noise", audio: generateNoise(16000, 0.01), expectedSpeech: false },
  ];

  let truePositives = 0;
  let falsePositives = 0;
  let trueNegatives = 0;
  let falseNegatives = 0;
  let totalLatency = 0;

  for (const testCase of testCases) {
    console.log(`\n[Benchmark] Testing: ${testCase.name}`);

    const startTime = Date.now();
    const result = await vad.processChunk(testCase.audio);
    const latency = Date.now() - startTime;
    totalLatency += latency;

    const detected = result.isSpeech;
    const expected = testCase.expectedSpeech;

    if (detected && expected) truePositives++;
    else if (detected && !expected) falsePositives++;
    else if (!detected && !expected) trueNegatives++;
    else if (!detected && expected) falseNegatives++;

    console.log(`  Expected: ${expected}, Detected: ${detected}, Latency: ${latency}ms, Prob: ${result.speechProb.toFixed(3)}`);
  }

  const totalTests = testCases.length;
  const accuracy = (truePositives + trueNegatives) / totalTests;
  const fpr = falsePositives / (falsePositives + trueNegatives) || 0;
  const fnr = falseNegatives / (truePositives + falseNegatives) || 0;
  const avgLatency = totalLatency / totalTests;

  console.log("\n[Benchmark] Results:");
  console.log(`  Total tests: ${totalTests}`);
  console.log(`  True Positives: ${truePositives}`);
  console.log(`  False Positives: ${falsePositives}`);
  console.log(`  True Negatives: ${trueNegatives}`);
  console.log(`  False Negatives: ${falseNegatives}`);
  console.log(`  Accuracy: ${(accuracy * 100).toFixed(1)}%`);
  console.log(`  False Positive Rate: ${(fpr * 100).toFixed(1)}% (target: <${config.targetFPR * 100}%)`);
  console.log(`  False Negative Rate: ${(fnr * 100).toFixed(1)}%`);
  console.log(`  Average Latency: ${avgLatency.toFixed(1)}ms`);

  // Check if targets met
  const fprMet = fpr <= config.targetFPR;
  console.log(`\n  FPR Target Met: ${fprMet ? "YES ✓" : "NO ✗"}`);
  console.log(`  Avg Latency: ${avgLatency.toFixed(1)}ms (target: <20ms)`);

  if (!fprMet) {
    console.error("\n[Benchmark] FAILED: FPR target not met");
    process.exit(1);
  }

  console.log("\n[Benchmark] PASSED!");
}

function generateSineWave(sampleRate: number, frequency: number, duration: number): Float32Array {
  const length = Math.floor(sampleRate * duration);
  const wave = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    wave[i] = Math.sin(2 * Math.PI * frequency * i / 16000) * 0.5;
  }
  return wave;
}

function generateNoise(length: number, amplitude: number): Float32Array {
  const noise = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    noise[i] = (Math.random() * 2 - 1) * amplitude;
  }
  return noise;
}

async function main() {
  const args = process.argv.slice(2);
  const config: BenchmarkConfig = { ...DEFAULT_CONFIG };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--model":
        config.modelPath = args[++i];
        break;
      case "--corpus":
        config.corpusPath = args[++i];
        break;
      case "--threshold":
        config.threshold = parseFloat(args[++i]);
        break;
      case "--target-fpr":
        config.targetFPR = parseFloat(args[++i]);
        break;
      case "--verbose":
        config.verbose = true;
        break;
    }
  }

  console.log("[Benchmark] Starting VAD benchmark...");
  console.log(`[Benchmark] Config:`, config);

  try {
    await runVadBenchmark(config);
    console.log("\n[Benchmark] VAD benchmark completed successfully!");
  } catch (error) {
    console.error("[Benchmark] Benchmark failed:", error);
    process.exit(1);
  }
}

main();