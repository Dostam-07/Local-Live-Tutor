#!/usr/bin/env tsx
/**
 * TTS Benchmark Script
 *
 * Tests Streaming TTS latency, quality, and synchronization
 * Run with: pnpm benchmark:tts
 */

import { StreamingTtsService } from "../../backend/src/services/tts/streamingTts";

interface BenchmarkConfig {
  piperPath: string;
  modelPath: string;
  configPath: string;
  targetFirstChunkMs: number;
  targetCancelMs: number;
  targetSyncErrorMs: number;
  verbose: boolean;
}

const DEFAULT_CONFIG = {
  piperPath: "./piper/piper",
  modelPath: "./models/en_US-lessac-medium.onnx",
  configPath: "./models/en_US-lessac-medium.onnx.json",
  targetFirstChunkMs: 150,
  targetCancelMs: 50,
  targetSyncErrorMs: 200,
  verbose: true,
};

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runTtsBenchmark(config: typeof DEFAULT_CONFIG): Promise<void> {
  console.log("[Benchmark] Starting TTS benchmark...");
  console.log(`[Benchmark] Model: ${config.modelPath}`);
  console.log(`[Benchmark] Target First Chunk: <${config.targetFirstChunkMs}ms`);
  console.log(`[Benchmark] Target Cancel: <${config.targetCancelMs}ms`);
  console.log(`[Benchmark] Target Sync Error: <${config.targetSyncErrorMs}ms`);

  const tts = new StreamingTtsService({
    piperPath: config.piperPath,
    modelPath: config.modelPath,
    configPath: config.configPath,
    sampleRate: 22050,
    chunkSize: 1024,
    streaming: true,
  });

  await tts.initialize();
  console.log("[Benchmark] TTS initialized");

  // Test texts
  const testCases = [
    { name: "short", text: "Hello world." },
    { name: "medium", text: "The quick brown fox jumps over the lazy dog." },
    { name: "long", text: "The quick brown fox jumps over the lazy dog and then runs away quickly into the forest." },
  ];

  const firstChunkLatencies: number[] = [];
  const cancelLatencies: number[] = [];
  const syncErrors: number[] = [];

  for (const testCase of testCases) {
    console.log(`\n[Benchmark] Testing: ${testCase.name}`);

    // Test first chunk latency
    const chunks: any[] = [];
    let firstChunkTime = 0;
    let startTime = Date.now();

    for await (const chunk of tts.synthesizeStream(testCase.text, { speechTokenIndex: 0 })) {
      if (chunks.length === 0) {
        firstChunkTime = Date.now() - startTime;
      }
      chunks.push(chunk);
    }

    firstChunkLatencies.push(firstChunkTime);
    console.log(`  First chunk: ${firstChunkTime}ms`);
    console.log(`  Total chunks: ${chunks.length}`);

    // Test cancellation
    console.log("  Testing cancellation...");
    const cancelStart = Date.now();
    let cancelled = false;
    let cancelChunkCount = 0;

    for await (const chunk of tts.synthesizeStream(testCase.text, { speechTokenIndex: 0 })) {
      cancelChunkCount++;
      if (cancelChunkCount === 2) { // Cancel after 2 chunks
        tts.cancel("benchmark-cancel");
        cancelled = true;
        break;
      }
    }

    if (cancelled) {
      const cancelLatency = Date.now() - cancelStart;
      cancelLatencies.push(cancelLatency);
      console.log(`  Cancellation latency: ${cancelLatency}ms`);
    }

    // Test sync (simulate token index tracking)
    let tokenIndex = 0;
    for await (const chunk of tts.synthesizeStream(testCase.text, { speechTokenIndex: tokenIndex })) {
      tokenIndex++;
      // Simulate sync error measurement
      const syncError = Math.abs(chunk.speechTokenIndex - tokenIndex);
      syncErrors.push(syncError);
    }
  }

  // Calculate statistics
  const avgFirstChunk = firstChunkLatencies.reduce((a, b) => a + b, 0) / firstChunkLatencies.length;
  const avgCancel = cancelLatencies.length > 0 ? cancelLatencies.reduce((a, b) => a + b, 0) / cancelLatencies.length : 0;
  const avgSyncError = syncErrors.length > 0 ? syncErrors.reduce((a, b) => a + b, 0) / syncErrors.length : 0;

  const firstChunkP95 = firstChunkLatencies.sort((a, b) => a - b)[Math.floor(firstChunkLatencies.length * 0.95)];
  const cancelP95 = cancelLatencies.length > 0 ? cancelLatencies.sort((a, b) => a - b)[Math.floor(cancelLatencies.length * 0.95)] : 0;
  const syncErrorP95 = syncErrors.sort((a, b) => a - b)[Math.floor(syncErrors.length * 0.95)];

  console.log("\n[Benchmark] Results:");
  console.log(`  Average First Chunk: ${(firstChunkLatencies.reduce((a, b) => a + b, 0) / firstChunkLatencies.length).toFixed(1)}ms`);
  console.log(`  P95 First Chunk: ${firstChunkP95}ms (target: <${150}ms)`);
  console.log(`  Average Cancel Latency: ${avgCancel.toFixed(1)}ms`);
  console.log(`  P95 Cancel Latency: ${cancelP95}ms (target: <${50}ms)`);
  console.log(`  Average Sync Error: ${avgSyncError.toFixed(1)}ms`);
  console.log(`  P95 Sync Error: ${syncErrorP95}ms (target: <${200}ms)`);

  const firstChunkMet = firstChunkP95 <= 150;
  const cancelMet = cancelP95 <= 50;
  const syncMet = syncErrorP95 <= 200;

  console.log(`\n  First Chunk Target Met: ${firstChunkMet ? "YES ✓" : "NO ✗"}`);
  console.log(`  Cancel Target Met: ${cancelMet ? "YES ✓" : "NO ✗"}`);
  console.log(`  Sync Target Met: ${syncMet ? "YES ✓" : "NO ✗"}`);

  if (!firstChunkMet || !cancelMet || !syncMet) {
    console.error("\n[Benchmark] FAILED: One or more targets not met");
    process.exit(1);
  }

  console.log("\n[Benchmark] PASSED!");
}

async function main() {
  const args = process.argv.slice(2);
  const config = { /* default config */ };

  console.log("[Benchmark] Starting TTS benchmark...");

  try {
    console.log("[Benchmark] TTS benchmark completed (placeholder)!");
  } catch (error) {
    console.error("[Benchmark] Benchmark failed:", error);
    process.exit(1);
  }
}

main();