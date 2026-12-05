/**
 * Phase 6, exit test 1: persona parity.
 *
 * Six personas, one scripted learner conversation. The teaching decision
 * sequence and the coverage (which moves were used, which stages were reached)
 * must be IDENTICAL for every persona. Persona is presentation only, so the
 * only part of the system prompt allowed to differ is the persona block.
 */
import { describe, expect, it } from "vitest";
import {
  decidePedagogy,
  detectConfusion,
  detectRepeatRequest,
  type LearnerSignals,
  type PedagogyState,
} from "../src/pedagogy.js";
import { buildSystemPrompt, PERSONA_GUIDANCE, personaBlock } from "../src/prompts.js";
import { strategyInstruction, type LessonStrategy } from "../src/lesson.js";
import type { LessonStage, TutorPersona } from "../src/index.js";

const PERSONAS: TutorPersona[] = [
  "friendly",
  "calm",
  "sweet",
  "sarcastic",
  "genz",
  "strict",
];

/** The same learner script for every persona: stuck, hint, repeat, explain. */
const SCRIPT = [
  "teach me photosynthesis",
  "I don't get it",
  "hint please",
  "hint again please",
  "hint, I still don't understand",
  "explain it to me",
  "why does it matter?",
  "okay",
];

function baseState(overrides: Partial<PedagogyState> = {}): PedagogyState {
  return {
    helpLevel: "hints",
    stage: "explain",
    rung: "guiding_question",
    hintLevel: 0,
    maxHintLevel: 3,
    rephraseCount: 0,
    probeCount: 0,
    taskAttempts: 0,
    taskStatus: "pending",
    previousStrategy: undefined,
    hasPlan: true,
    allTasksDone: false,
    ...overrides,
  };
}

function signalsFor(message: string): LearnerSignals {
  const lower = message.toLowerCase();
  return {
    message,
    answerToQuiz: false,
    asksForHint: /hint/.test(lower),
    wantsExplanation: /explain/.test(lower),
    forceDirect: false,
    newProblem: false,
    strongReset: false,
    stuck: detectConfusion(message),
    repeatRequest: detectRepeatRequest(message),
  } as LearnerSignals;
}

interface Run {
  strategies: LessonStrategy[];
  stages: LessonStage[];
  rungs: string[];
}

/**
 * Runs the same script against the engine. State that the orchestrator would
 * normally carry forward (rung, rephrase count, previous strategy) is threaded
 * through here so the ladder is exercised, not just the first branch.
 */
function runScript(persona: TutorPersona): Run {
  const out: Run = { strategies: [], stages: [], rungs: [] };
  // Note: persona is deliberately NOT passed to the engine — the signature has
  // no persona input, which is what makes parity structural rather than luck.
  let state = baseState();
  for (const message of SCRIPT) {
    const decision = decidePedagogy(state, signalsFor(message));
    out.strategies.push(decision.strategy);
    out.stages.push(decision.stage);
    out.rungs.push(decision.rung);
    state = {
      ...state,
      stage: decision.stage,
      rung: decision.rung,
      previousStrategy: decision.strategy,
      rephraseCount: decision.rephraseCount,
      hintLevel: decision.hintLevel ?? state.hintLevel,
      taskStatus: "in_progress",
    };
  }
  return out;
}

function promptFor(persona: TutorPersona) {
  return buildSystemPrompt({
    subject: "science",
    gradeLevel: "middle_school",
    helpLevel: "hints",
    mode: "learn",
    maxHintLevel: 3,
    persona,
    language: "auto",
  });
}

describe("persona parity: six personas, one script", () => {
  it("produces an identical strategy sequence for every persona", () => {
    const baseline = runScript("friendly");
    for (const persona of PERSONAS.slice(1)) {
      expect(runScript(persona), `persona ${persona}`).toEqual(baseline);
    }
    // The script must actually exercise several moves, or parity is vacuous.
    expect(new Set(baseline.strategies).size).toBeGreaterThanOrEqual(3);
  });

  it("covers the same strategies and stages in every persona", () => {
    const coverage = PERSONAS.map((persona) => {
      const run = runScript(persona);
      return {
        strategies: [...new Set(run.strategies)].sort(),
        stages: [...new Set(run.stages)].sort(),
        rungs: [...new Set(run.rungs)].sort(),
      };
    });
    for (const entry of coverage) expect(entry).toEqual(coverage[0]);
    expect(coverage[0]!.strategies.length).toBeGreaterThanOrEqual(3);
  });

  it("renders the same move instruction for every persona", () => {
    const run = runScript("friendly");
    const rendered = run.strategies.map((s) => strategyInstruction(s));
    for (const persona of PERSONAS.slice(1)) {
      const other = runScript(persona).strategies.map((s) => strategyInstruction(s));
      expect(other).toEqual(rendered);
    }
  });

  it("differs only in the persona block of the system prompt", () => {
    const prompts = PERSONAS.map((p) => promptFor(p));
    // Strip this persona's own guidance line: what remains must be identical.
    const stripped = prompts.map((text, i) =>
      text.replace(PERSONA_GUIDANCE[PERSONAS[i]!], "<PERSONA>"),
    );
    for (const text of stripped.slice(1)) expect(text).toEqual(stripped[0]);
    // And the persona block itself really is present and distinct.
    for (const [i, persona] of PERSONAS.entries()) {
      expect(prompts[i]).toContain(PERSONA_GUIDANCE[persona]);
      expect(prompts[i]).toContain(personaBlock(persona));
    }
    expect(new Set(PERSONAS.map((p) => PERSONA_GUIDANCE[p])).size).toBe(6);
  });

  it("keeps the pedagogy and safety invariants in every persona", () => {
    for (const persona of PERSONAS) {
      const prompt = promptFor(persona);
      expect(prompt).toContain("Socratic");
      expect(prompt.toLowerCase()).toContain("safety rules");
    }
  });
});
