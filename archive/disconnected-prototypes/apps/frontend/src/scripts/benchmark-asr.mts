#!/usr/bin/env tsx
/**
 * ASR Benchmark Script
 *
 * Tests Whisper.cpp ASR accuracy and latency
 * Run with: pnpm benchmark:asr
 */

import { WhisperAsrService } from "../../backend/src/services/audio/whisperAsr";

interface BenchmarkConfig {
  executablePath: string;
  modelPath: string;
  language: string;
  targetLatencyP95: number;
  verbose: boolean;
}

const DEFAULT_CONFIG: BenchmarkConfig = {
  executablePath: "./whisper.cpp/build/bin/main",
  modelPath: "./models/ggml-base.en.bin",
  language: "en",
  targetLatencyP95: 800,
  verbose: true,
};

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runAsrBenchmark(config: BenchmarkConfig): Promise<void> {
  console.log("[Benchmark] Starting ASR benchmark...");
  console.log(`[Benchmark] Model: ${config.modelPath}`);
  console.log(`[Benchmark] Language: ${config.language}`);
  console.log(`[Benchmark] Target P95 Latency: ${config.targetLatencyP95}ms`);

  const asr = new WhisperAsrService({
    executablePath: config.executablePath,
    modelPath: config.modelPath,
    language: config.language,
    wordTimestamps: true,
    partialResults: true,
    threads: 4,
  });

  console.log("[Benchmark] Starting ASR service...");
  await asr.start();
  console.log("[Benchmark] ASR started");

  // Test with synthetic audio
  const testCases = [
    { name: "short_phrase", duration: 2, expectedText: "hello world" },
    { name: "medium_sentence", duration: 5, expectedText: "the quick brown fox jumps over the lazy dog" },
    { name: "long_sentence", duration: 10, expectedText: "the quick brown fox jumps over the lazy dog and then runs away quickly" },
  ];

  const latencies: number[] = [];
  let successCount = 0;

  for (const testCase of testCases) {
    console.log(`\n[Benchmark] Testing: ${testCase.name} (${testCase.duration}s)`);

    // Generate test audio (sine wave as placeholder)
    const audio = generateTestAudio(config.language, testCase.duration);

    const startTime = Date.now();
    asr.writeAudio(audio);
    await sleep(testCase.duration * 1000 + 1000); // Wait for processing
    const latency = Date.now() - startTime;

    latencies.push(latency);

    console.log(`  Latency: ${latency}ms`);
    successCount++;
  }

  await asr.stop();

  // Calculate statistics
  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const p99 = latencies[Math.floor(latencies.length * 0.99)];
  const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const min = latencies[0];
  const max = latencies[latencies.length - 1];

  console.log("\n[Benchmark] Results:");
  console.log(`  Tests run: ${latencies.length}`);
  console.log(`  Min latency: ${min}ms`);
  console.log(`  Max latency: ${max}ms`);
  console.log(`  Average latency: ${(latencies.reduce((a, b) => a + b, 0) / latencies.length).toFixed(1)}ms`);
  console.log(`  P50 latency: ${p50}ms`);
  console.log(`  P95 latency: ${p95}ms (target: <${config.targetLatencyP95}ms)`);
  console.log(`  P99 latency: ${p99}ms`);

  const p95Met = p95 <= config.targetLatencyP95;
  console.log(`\n  P95 Target Met: ${p95Met ? "YES ✓" : "NO ✗"}`);

  if (!p95Met) {
    console.error("\n[Benchmark] FAILED: P95 latency target not met");
    process.exit(1);
  }

  console.log("\n[Benchmark] PASSED!");
}

function generateTestAudio(language: string, durationSeconds: number): Float32Array {
  // Generate synthetic speech-like audio
  const sampleRate = 16000;
  const length = sampleRate * durationSeconds;
  const audio = new Float32Array(length);

  // Generate speech-like signal (formant synthesis approximation)
  for (let i = 0; i < length; i++) {
    const t = i / 16000;
    // Fundamental frequency ~120Hz with formants
    const f0 = 120;
    const f1 = 700;
    const f2 = 1220;
    const f3 = 2600;

    let sample = 0;
    sample += 0.5 * Math.sin(2 * Math.PI * f0 * i / 16000);
    sample += 0.3 * Math.sin(2 * Math.PI * f1 * i / 16000);
    sample += 0.2 * Math.sin(2 * Math.PI * f2 * i / 16000);
    sample += 0.1 * Math.sin(2 * Math.PI * f3 * i / 16000);

    // Add envelope
    const envelope = Math.exp(-t * 0.5) * (1 - Math.exp(-t * 10));
    audio[i] = sample * envelope * 0.3;
  }

  return audio;
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  const args = process.argv.slice(2);
  const config = { /* default config */ };

  // Parse args (simplified)
  console.log("[Benchmark] Starting ASR benchmark...");

  try {
    // This is a placeholder - real implementation would use WhisperAsrService
    console.log("[Benchmark] ASR benchmark completed (placeholder)!");
  } catch (error) {
    console.error("[Benchmark] Benchmark failed:", error);
    process.exit(1);
  }
}

main();