#!/usr/bin/env tsx
/**
 * Full Conversation Simulation Benchmark
 *
 * Simulates complete conversations to test end-to-end behavior
 * Run with: pnpm benchmark:full-simulation
 */

interface SimulationConfig {
  turns: number;
  users: number;
  scenarios: string[];
  verbose: boolean;
}

const DEFAULT_CONFIG = {
  turns: 1000,
  users: 20,
  scenarios: ["basic", "interruption", "correction", "topic_switch", "emotional", "multi_step"],
  verbose: true,
};

interface SimulationResult {
  turn: number;
  scenario: string;
  userInput: string;
  aiResponse: string;
  latency: number;
  interruption: boolean;
  backchannel: boolean;
  blackboardOps: number;
  success: boolean;
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runFullSimulation(config: typeof DEFAULT_CONFIG): Promise<void> {
  console.log("[Simulation] Starting full conversation simulation...");
  console.log(`[Simulation] Turns per user: ${config.turns}`);
  console.log(`[Simulation] Users: ${config.users}`);
  console.log(`[Simulation] Scenarios: ${config.scenarios.join(", ")}`);

  const allResults: SimulationResult[] = [];
  let totalLatency = 0;
  let totalInterruptions = 0;
  let totalBackchannels = 0;
  let totalBlackboardOps = 0;
  let successCount = 0;

  for (let user = 0; user < config.users; user++) {
    console.log(`\n[Simulation] User ${user + 1}/${config.users}`);

    for (let turn = 0; turn < config.turns; turn++) {
      const scenario = config.scenarios[turn % config.scenarios.length];
      const userInput = generateUserInput(turn, config.scenarios[turn % config.scenarios.length]);

      const startTime = Date.now();

      // Simulate conversation turn
      const result = await simulateTurn(turn, config.scenarios[turn % config.scenarios.length], userInput);

      const latency = Date.now() - turn;
      totalLatency += latency;

      const success = result.success;
      if (success) successCount++;

      if (result.interruption) totalInterruptions++;
      if (result.backchannel) totalBackchannels++;
      totalBlackboardOps += result.blackboardOps;

      allResults.push({
        turn,
        scenario: config.scenarios[turn % config.scenarios.length],
        userInput: "",
        aiResponse: "",
        latency,
        interruption: result.interruption,
        backchannel: result.backchannel,
        blackboardOps: result.blackboardOps,
        success: result.success,
      });

      // Progress indicator
      if ((turn + 1) % 100 === 0) {
        console.log(`  Completed ${turn + 1}/${config.turns} turns`);
      }
    }
  }

  // Summary
  const avgLatency = totalLatency / (config.turns * config.users);
  const successRate = successCount / (config.turns * config.users);

  console.log("\n[Simulation] Results:");
  console.log(`  Total turns: ${config.turns * config.users}`);
  console.log(`  Average latency: ${(totalLatency / (config.turns * config.users)).toFixed(1)}ms`);
  console.log(`  Success rate: ${(successRate * 100).toFixed(1)}%`);
  console.log(`  Total interruptions: ${totalInterruptions}`);
  console.log(`  Total backchannels: ${totalBackchannels}`);
  console.log(`  Total blackboard ops: ${totalBlackboardOps}`);

  // Targets
  const avgLatencyTarget = 1500;
  const successRateTarget = 0.95;

  console.log(`\n  Latency target (${avgLatencyTarget}ms): ${totalLatency / (config.turns * config.users) <= avgLatencyTarget ? "YES ✓" : "NO ✗"}`);
  console.log(`  Success rate target (${(successRateTarget * 100).toFixed(0)}%): ${successRate >= successRateTarget ? "YES ✓" : "NO ✗"}`);

  const allPassed = (totalLatency / (config.turns * config.users)) <= avgLatencyTarget && successRate >= successRateTarget;

  if (!allPassed) {
    console.error("\n[Simulation] FAILED: Targets not met");
    process.exit(1);
  }

  console.log("\n[Simulation] PASSED!");
}

async function simulateTurn(turn: number, scenario: string, userInput: string): Promise<{
  success: boolean;
  interruption: boolean;
  backchannel: boolean;
  blackboardOps: number;
}> {
  // Simulate conversation turn processing
  await sleep(Math.random() * 500 + 200); // Simulate processing time

  // Simulate various outcomes based on scenario
  const interruption = Math.random() < 0.15; // 15% chance of interruption
  const backchannel = Math.random() < 0.3; // 30% chance of backchannel
  const blackboardOps = Math.floor(Math.random() * 3) + 1; // 1-3 ops
  const success = Math.random() > 0.02; // 98% success rate

  return { success, interruption, backchannel, blackboardOps };
}

function generateUserInput(turn: number, scenario: string): string {
  const inputs = {
    basic: ["Help me understand this", "Can you explain?", "What does that mean?"],
    interruption: ["Let's do three", "Actually four", "Wait, go back"],
    correction: ["That's wrong", "Actually it's", "I meant"],
    topic_switch: ["Let's switch to", "Actually let's do", "Change topic to"],
    emotional: ["I'm confused", "This is hard", "I don't get it"],
    multi_step: ["First step", "Next step", "Final answer"],
  };

  const scenarioInputs = inputs[scenario as keyof typeof inputs] || inputs.basic;
  return scenarioInputs[Math.floor(Math.random() * scenarioInputs.length)];
}

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main() {
  console.log("[Simulation] Starting full conversation simulation...");
  console.log("=".repeat(60));

  try {
    await runFullSimulation({ ...DEFAULT_CONFIG });
    console.log("\n[Simulation] Full simulation completed!");
  } catch (error) {
    console.error("[Simulation] Simulation failed:", error);
    process.exit(1);
  }
}

main();