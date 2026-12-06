import { describe, expect, it } from "vitest";

import {
  RESURFACING_DAYS,
  dueForResurfacing,
  isDue,
  markOvercome,
  markResurfaced,
  museumSummary,
  nextDueAt,
  renderMuseumBriefing,
  resurfacingQuestion,
  type MuseumRecord,
} from "../src/museum.js";

const record = (overrides: Partial<MuseumRecord> = {}): MuseumRecord => ({
  id: "m1",
  profileId: "local",
  conceptKey: "fraction addition",
  rule: "you can add denominators straight across",
  status: "active",
  occurrences: 1,
  firstSeenAt: "2026-01-01T00:00:00.000Z",
  lastSeenAt: "2026-01-01T00:00:00.000Z",
  nextDueAt: "2026-01-02T00:00:00.000Z",
  resurfacedCount: 0,
  ...overrides,
});

describe("the mistake museum", () => {
  it("schedules each resurfacing further out than the last", () => {
    const first = nextDueAt("2026-01-01T00:00:00.000Z", 0);
    const second = nextDueAt("2026-01-01T00:00:00.000Z", 1);
    const third = nextDueAt("2026-01-01T00:00:00.000Z", 2);
    const gap = (a: string, b: string) => new Date(b).getTime() - new Date(a).getTime();
    expect(gap(first, second)).toBeGreaterThan(0);
    expect(gap(second, third)).toBeGreaterThan(0);
    expect(RESURFACING_DAYS[0]).toBe(1);
  });

  it("is due only when active and the date has passed", () => {
    const now = new Date("2026-01-03T00:00:00.000Z");
    expect(isDue(record(), now)).toBe(true);
    expect(isDue(record({ nextDueAt: "2026-02-01T00:00:00.000Z" }), now)).toBe(false);
    expect(isDue(record({ status: "overcome" }), now)).toBe(false);
  });

  it("picks the most overdue rule, not the newest", () => {
    const older = record({ id: "old", nextDueAt: "2026-01-02T00:00:00.000Z" });
    const newer = record({ id: "new", nextDueAt: "2026-01-05T00:00:00.000Z" });
    const picked = dueForResurfacing([newer, older], new Date("2026-01-06T00:00:00.000Z"));
    expect(picked?.id).toBe("old");
    expect(dueForResurfacing([newer], new Date("2026-01-03T00:00:00.000Z"))).toBeUndefined();
  });

  it("asks a question instead of correcting", () => {
    const question = resurfacingQuestion(record());
    expect(question).toContain(record().rule);
    expect(question).toContain("?");
    const briefing = renderMuseumBriefing(record());
    expect(briefing).toContain("MISTAKE MUSEUM");
    expect(briefing).toContain("only a correct, reasoned answer");
    expect(renderMuseumBriefing(undefined)).toBe("");
  });

  it("retires a rule only against a correct, reasoned answer", () => {
    const wrong = markOvercome(record(), { answer: "you add across", correct: false });
    expect(wrong.ok).toBe(false);
    const bare = markOvercome(record(), { answer: "5/6", correct: true });
    expect(bare.ok).toBe(false);
    const good = markOvercome(record(), {
      answer: "you need a common denominator because the parts are different sizes",
      correct: true,
      at: "2026-02-01T00:00:00.000Z",
    });
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.record.status).toBe("overcome");
      expect(good.record.nextDueAt).toBeUndefined();
      expect(good.record.overcomeEvidence).toContain("common denominator");
    }
  });

  it("pushing a rule back bumps its count and reschedules it", () => {
    const again = markResurfaced(record(), "2026-01-10T00:00:00.000Z");
    expect(again.resurfacedCount).toBe(1);
    expect(again.lastSeenAt).toBe("2026-01-10T00:00:00.000Z");
    expect(new Date(again.nextDueAt!).getTime()).toBeGreaterThan(
      new Date("2026-01-10T00:00:00.000Z").getTime(),
    );
  });

  it("counts active, due and retired separately", () => {
    const summary = museumSummary(
      [
        record({ id: "a" }),
        record({ id: "b", status: "overcome", nextDueAt: undefined }),
        record({ id: "c", nextDueAt: "2026-03-01T00:00:00.000Z" }),
      ],
      new Date("2026-01-05T00:00:00.000Z"),
    );
    expect(summary.active).toBe(2);
    expect(summary.due).toBe(1);
    expect(summary.overcome).toBe(1);
    expect(summary.needsResurfacing).toBe(true);
  });
});
