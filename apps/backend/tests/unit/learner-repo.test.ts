/**
 * Phase 4 learner model: the evidence ledger, the mastery policy and
 * misconception recurrence, against a real temporary SQLite database.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { createDb } from "../../src/db/client.js";
import { LearnerRepo } from "../../src/db/repos/learner.js";
import { conceptIdFor } from "@local-live-tutor/shared";

const dir = mkdtempSync(join(tmpdir(), "tutor-learner-"));
const db = createDb(join(dir, "test.sqlite"));
const repo = new LearnerRepo(db);

afterAll(() => {
  try {
    db.$client?.close?.();
  } catch {
    // ignore
  }
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best effort on Windows.
  }
});

describe("concepts", () => {
  it("creates one stable row per concept name", () => {
    const first = repo.ensureConcept("Adding fractions", "math");
    const second = repo.ensureConcept("Adding fractions", "math");
    expect(first.id).toBe(conceptIdFor("Adding fractions", "math"));
    expect(second.id).toBe(first.id);
  });
});

describe("evidence and mastery", () => {
  it("never masters a single correct answer", () => {
    const concept = repo.ensureConcept("Single answer", "math");
    const state = repo.recordEvidence({
      profileId: "p1",
      conceptId: concept.id,
      sessionId: "s1",
      kind: "correct_answer",
      correct: true,
    });
    expect(state.level).toBe("practicing");
    expect(state.correctCount).toBe(1);
  });

  it("masters after reasoning and teach-back across two sessions", () => {
    const concept = repo.ensureConcept("Mastery path", "math");
    repo.recordEvidence({ profileId: "p1", conceptId: concept.id, sessionId: "s1", kind: "correct_answer" });
    repo.recordEvidence({ profileId: "p1", conceptId: concept.id, sessionId: "s1", kind: "reasoning" });
    const afterOne = repo.stateFor("p1", concept.id);
    expect(afterOne?.level).toBe("practicing");

    repo.recordEvidence({ profileId: "p1", conceptId: concept.id, sessionId: "s2", kind: "teach_back" });
    repo.recordEvidence({ profileId: "p1", conceptId: concept.id, sessionId: "s2", kind: "correct_answer" });
    const afterTwo = repo.stateFor("p1", concept.id);
    expect(afterTwo?.level).toBe("mastered");
    expect(afterTwo?.sessionCount).toBe(2);
  });

  it("downgrades after a failed delayed recall", () => {
    const concept = repo.ensureConcept("Recall path", "math");
    for (const kind of ["correct_answer", "reasoning", "teach_back", "correct_answer"] as const) {
      repo.recordEvidence({ profileId: "p2", conceptId: concept.id, sessionId: "s1", kind });
    }
    repo.recordEvidence({ profileId: "p2", conceptId: concept.id, sessionId: "s2", kind: "correct_answer" });
    const mastered = repo.stateFor("p2", concept.id);
    expect(mastered?.level).toBe("mastered");

    repo.recordEvidence({
      profileId: "p2",
      conceptId: concept.id,
      sessionId: "s3",
      kind: "delayed_recall",
      correct: false,
    });
    const downgraded = repo.stateFor("p2", concept.id);
    expect(downgraded?.level).toBe("proficient");
    expect(downgraded?.downgradedAt).toBeTruthy();
  });

  it("keeps the evidence ledger append-only", () => {
    const concept = repo.ensureConcept("Ledger", "science");
    repo.recordEvidence({ profileId: "p3", conceptId: concept.id, kind: "correct_answer" });
    repo.recordEvidence({ profileId: "p3", conceptId: concept.id, kind: "reasoning" });
    const rows = db.$client
      .prepare("SELECT COUNT(*) AS n FROM evidence WHERE profile_id = ? AND concept_id = ?")
      .get("p3", concept.id) as { n: number };
    expect(rows.n).toBe(2);
  });
});

describe("misconceptions", () => {
  const concept = repo.ensureConcept("Fraction addition", "math");

  it("records a rule and bumps recurrence across sessions", () => {
    const first = repo.recordMisconception(
      "p4",
      concept.id,
      {
        rule: "Adds numerators and denominators",
        concept: "fractions.addition",
        source: "deterministic",
        detail: "1/2 + 1/3 answered 2/5",
      },
      "s1",
    );
    expect(first.occurrences).toBe(1);

    const second = repo.recordMisconception(
      "p4",
      concept.id,
      {
        rule: "Adds numerators and denominators",
        concept: "fractions.addition",
        source: "reconciled",
      },
      "s2",
    );
    expect(second.occurrences).toBe(2);
    expect(second.sessionIds).toEqual(["s1", "s2"]);
  });

  it("retires active rules after a justified correct answer", () => {
    repo.recordMisconception("p5", concept.id, {
      rule: "Compares denominators only",
      concept: "fractions.comparison",
      source: "deterministic",
    }, "s1");
    expect(repo.misconceptionList("p5", concept.id)[0]?.status).toBe("active");
    const changed = repo.correctMisconceptions("p5", concept.id);
    expect(changed).toBe(1);
    expect(repo.misconceptionList("p5", concept.id)[0]?.status).toBe("corrected");
  });
});

describe("snapshot and brief", () => {
  it("summarizes the model and names the wrong rule", () => {
    const concept = repo.ensureConcept("Brief concept", "math");
    repo.recordEvidence({ profileId: "p6", conceptId: concept.id, sessionId: "s1", kind: "correct_answer" });
    repo.recordMisconception("p6", concept.id, {
      rule: "Drops the second term when distributing",
      concept: "algebra.distributive",
      source: "model",
    }, "s1");

    const snapshot = repo.snapshot("p6");
    expect(snapshot.summary.tracked).toBe(1);
    expect(snapshot.summary.activeMisconceptions).toBe(1);
    expect(repo.brief("p6")).toContain("ACTIVE MISCONCEPTION");
    expect(repo.brief("nobody")).toBe("");
  });
});
