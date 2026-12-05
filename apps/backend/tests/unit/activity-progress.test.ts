/**
 * Worksheet activity progress (user spec): completion and attempts must
 * survive re-processing the document, because the activity list is rebuilt from
 * the file on every load.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { createDb } from "../../src/db/client.js";
import { ActivityProgressRepo } from "../../src/db/repos/activities.js";

const dir = mkdtempSync(join(tmpdir(), "llt-activities-"));
const db = createDb(join(dir, "test.db"));
const repo = new ActivityProgressRepo(db);

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    // Best-effort cleanup on Windows.
  }
});

const activity = (id: string, completed = false) => ({
  id,
  completed,
  completedAt: undefined as string | undefined,
  attempts: [] as Array<{
    id: string;
    timestamp: string;
    response: string;
    completed: boolean;
  }>,
});

describe("ActivityProgressRepo", () => {
  it("returns nothing for a session with no state", () => {
    expect(repo.listBySession("s-none")).toEqual([]);
    expect(repo.get("s-none", "act-0")).toBeUndefined();
  });

  it("persists a completed activity with a timestamp", () => {
    const saved = repo.upsert({ sessionId: "s1", activityId: "act-0", completed: true });
    expect(saved.completed).toBe(true);
    expect(saved.completedAt).toBeTruthy();
    expect(repo.get("s1", "act-0")?.completed).toBe(true);
  });

  it("keeps the original completion time on repeated ticks", () => {
    const first = repo.upsert({ sessionId: "s1", activityId: "act-1", completed: true });
    const second = repo.upsert({ sessionId: "s1", activityId: "act-1", completed: true });
    expect(second.completedAt).toBe(first.completedAt);
  });

  it("clears the completion time when unticked", () => {
    repo.upsert({ sessionId: "s1", activityId: "act-2", completed: true });
    const cleared = repo.upsert({ sessionId: "s1", activityId: "act-2", completed: false });
    expect(cleared.completed).toBe(false);
    expect(cleared.completedAt).toBeUndefined();
  });

  it("appends attempts without dropping earlier ones", () => {
    repo.upsert({
      sessionId: "s1",
      activityId: "act-3",
      completed: false,
      attempt: { response: "first try", completed: false },
    });
    const saved = repo.upsert({
      sessionId: "s1",
      activityId: "act-3",
      completed: true,
      attempt: { response: "second try", score: 90, completed: true },
    });
    expect(saved.attempts.map((a) => a.response)).toEqual(["first try", "second try"]);
    expect(saved.attempts[1]?.score).toBe(90);
    expect(saved.attempts[0]?.id).toBeTruthy();
  });

  it("scopes state per session", () => {
    repo.upsert({ sessionId: "s2", activityId: "act-0", completed: true });
    expect(repo.get("s1", "act-0")?.completed).toBe(true);
    expect(repo.get("s2", "act-0")?.completed).toBe(true);
    repo.upsert({ sessionId: "s3", activityId: "act-0", completed: false });
    expect(repo.get("s3", "act-0")?.completed).toBe(false);
  });

  it("merges saved state onto a freshly extracted activity list", () => {
    repo.upsert({ sessionId: "s4", activityId: "act-1", completed: true });
    const refreshed = [
      activity("act-0"),
      activity("act-1"),
      activity("act-2"),
    ];
    const merged = repo.applyTo("s4", refreshed);
    expect(merged.map((a) => a.completed)).toEqual([false, true, false]);
    // The definition is untouched: only the student's state is merged.
    expect(merged[1]!.id).toBe("act-1");
  });

  it("leaves untracked activities exactly as extracted", () => {
    const merged = repo.applyTo("s-empty", [activity("act-0")]);
    expect(merged[0]!.completed).toBe(false);
    expect(merged[0]!.attempts).toEqual([]);
  });
});
