/**
 * Phase 9 exit tests at the engine level, on a real SQLite database:
 *
 *  - the reflection ledger records which approach was used and whether it
 *    landed, and appends nothing when no explanation was made;
 *  - a failed explanation bans that approach for the next turn on the concept;
 *  - a landed move clears the ban list (progress resets the ledger);
 *  - three distinct failures escalate to "diagnose the prerequisite";
 *  - the plan's ladder behaviour (Phase 3) is unchanged by reflection.
 *
 * Every case uses its own concept title: the ledger is keyed on the learner +
 * concept, so a shared title would (correctly) carry failures across cases.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import type { Session } from "@local-live-tutor/shared";

import { createDb } from "../../src/db/client.js";
import { LessonRepo } from "../../src/db/repos/lesson.js";
import { ReflectionRepo } from "../../src/db/repos/reflection.js";
import {
  LessonOrchestrator,
  type DecisionLimits,
  type DecisionSignal,
  type TurnOutcome,
} from "../../src/services/tutoring/orchestrator.js";

const limits: DecisionLimits = { maxHintLevel: 3, previousHintLevel: 0 };

const signal = (overrides: Partial<DecisionSignal> = {}): DecisionSignal => ({
  message: "ok",
  wantsExplanation: false,
  asksForHint: false,
  forceDirect: false,
  newProblem: false,
  strongReset: false,
  answeringQuiz: false,
  ...overrides,
});

const dir = mkdtempSync(join(tmpdir(), "llt-reflection-"));
const db = createDb(join(dir, "reflection.db"));
const lessons = new LessonRepo(db);
const reflections = new ReflectionRepo(db);
const orchestrator = new LessonOrchestrator(lessons, reflections);

/** A session whose concept title is unique per case (see the header note). */
function sessionFor(id: string, title: string): Session {
  lessons.ensureState(id);
  lessons.saveState({
    ...lessons.ensureState(id),
    objective: title,
    updatedAt: new Date().toISOString(),
  });
  return {
    id,
    subject: "math",
    helpLevel: "socratic",
    mode: "learn",
    title,
    profileId: "local",
    createdAt: new Date().toISOString(),
  } as unknown as Session;
}

/** One full turn: plan it, then close it with the given outcome. */
function turn(
  session: Session,
  message: string,
  signalOverrides: Partial<DecisionSignal> = {},
  outcome: Partial<TurnOutcome> = {},
) {
  const prepared = orchestrator.prepareForTurn(
    session,
    signal({ message, ...signalOverrides }),
    limits,
  );
  orchestrator.completeTurn(session.id, {
    decision: prepared.decision,
    posedQuiz: false,
    responseType: "explanation",
    studentMessage: message,
    helpLevel: "socratic",
    previousApproach: prepared.previousApproach,
    previousAttempt: prepared.previousAttempt,
    triedBefore: prepared.triedBefore,
    profileId: "local",
    ...outcome,
  });
  return prepared;
}

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the WAL file open; the temp dir is disposable either way.
  }
});

describe("reflection ledger", () => {
  it("records the approach and its landing, and never a private trace", () => {
    const session = sessionFor("s1", "Fractions: recording");
    turn(session, "teach me how to add fractions", { wantsExplanation: true });
    expect(reflections.count("s1")).toBe(0); // nothing to judge on the first turn

    turn(session, "I don't understand", { wantsExplanation: true });
    const events = reflections.listBySession("s1");
    expect(events).toHaveLength(1);
    expect(events[0]!.approach).toBeDefined();
    expect(events[0]!.landed).toBe("failed");
    expect(events[0]!.summary).toBeTruthy();
    // Evidence codes only: no reasoning trace, no model text.
    expect(JSON.stringify(events[0])).not.toMatch(/chain|reasoning trace/i);
  });

  it("bans the approach that failed and picks a different one", () => {
    const session = sessionFor("s2", "Fractions: banning");
    turn(session, "teach me how to add fractions", { wantsExplanation: true });
    const second = turn(session, "I'm confused", { wantsExplanation: true });
    const third = turn(session, "I'm confused again", { wantsExplanation: true });

    expect(second.decision.approach).toBeDefined();
    expect(third.decision.approach).toBeDefined();
    expect(third.decision.approach).not.toBe(second.decision.approach);
    // The move judged at turn three is the one whose failure was just recorded.
    expect(third.briefing).toContain("REFLECTION ON YOUR LAST TEACHING MOVE");
    expect(third.triedBefore).toContain(second.triedBefore[0] ?? third.triedBefore[0]);
  });

  it("clears the ban list once a move lands", () => {
    const session = sessionFor("s3", "Fractions: landing");
    turn(session, "teach me how to add fractions", { wantsExplanation: true });
    turn(session, "I don't understand", { wantsExplanation: true });
    expect(
      reflections.failedApproaches({ sessionId: "s3", profileId: "local", conceptKey: "Fractions: landing" })
        .length,
    ).toBeGreaterThan(0);

    // A closed task is a landed move: the failures before it stop counting.
    turn(
      session,
      "I got it because the denominators now match",
      {},
      { grading: { correct: true }, responseType: "assessment" },
    );
    const last = reflections.listBySession("s3")[0]!;
    expect(last.landed).toBe("landed");
    expect(
      reflections.failedApproaches({ sessionId: "s3", profileId: "local", conceptKey: "Fractions: landing" }),
    ).toEqual([]);
  });

  it("escalates to diagnosis after three distinct failures", () => {
    const session = sessionFor("s4", "Fractions: escalation");
    turn(session, "teach me how to add fractions", { wantsExplanation: true });
    const approaches = new Set<string>();
    let last = turn(session, "I'm confused", { wantsExplanation: true });
    if (last.decision.approach) approaches.add(last.decision.approach);
    for (let i = 0; i < 4 && !last.decision.diagnostic; i += 1) {
      last = turn(session, "I still don't get it", { wantsExplanation: true });
      if (last.decision.approach) approaches.add(last.decision.approach);
    }
    expect(approaches.size).toBeGreaterThanOrEqual(3);
    expect(last.decision.diagnostic).toBe(true);
    expect(last.decision.strategy).toBe("question");
  });

  it("leaves the Phase 3 hint ladder exactly as it was", () => {
    const session = sessionFor("s5", "Fractions: ladder");
    turn(session, "teach me how to add fractions");
    const first = turn(session, "hint please", { asksForHint: true });
    expect(first.decision.strategy).toBe("hint");
    const second = turn(session, "hint again please", { asksForHint: true });
    expect(second.decision.strategy).toBe("hint");
    const third = turn(session, "hint, I still don't understand", { asksForHint: true });
    expect(third.decision.strategy).toBe("demonstrate");
  });

  it("summarises the reflection for the API without exposing internals", () => {
    const session = sessionFor("s6", "Fractions: summary");
    turn(session, "teach me how to add fractions", { wantsExplanation: true });
    turn(session, "I don't understand", { wantsExplanation: true });
    const summary = orchestrator.reflectionSummary("s6");
    expect(summary.landed).toBe("failed");
    expect(summary.attempts).toBeGreaterThanOrEqual(1);
    expect(summary.tried.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(summary)).not.toContain("chain");
  });
});
