/**
 * Render smoke tests for the three new surfaces. There is no testing-library in
 * this project, so these use server rendering: enough to prove the components
 * mount for every exercise kind and expose the expected labels, without
 * asserting anything a browser would be needed to see.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { BUILT_IN_EXERCISES } from "@local-live-tutor/shared";

import { ExercisePlayer } from "../src/features/exercises/ExercisePlayer";
import { ExercisePanel } from "../src/features/exercises/ExercisePanel";
import { WritingCoachPanel } from "../src/features/writing/WritingCoachPanel";
import { ActivityProgressTracker } from "../src/features/session/ActivityProgressTracker";
import type { DocumentActivity } from "@local-live-tutor/shared";

const activity = (overrides: Partial<DocumentActivity> = {}): DocumentActivity => ({
  id: "act-0-abc",
  type: "question",
  title: "Solve the fraction sum",
  description: "Add 3/4 and 1/2 and explain your first step.",
  content: "Add 3/4 and 1/2.",
  order: 0,
  difficulty: "medium",
  estimatedMinutes: 5,
  completed: false,
  attempts: [],
  ...overrides,
});

describe("ExercisePlayer", () => {
  it("renders every built-in exercise kind", () => {
    for (const exercise of BUILT_IN_EXERCISES) {
      const html = renderToStaticMarkup(<ExercisePlayer exercise={exercise} />);
      expect(html).toContain(exercise.title);
      expect(html).toContain("Check my answers");
      expect(html.length).toBeGreaterThan(400);
    }
  });

  it("renders the diagram labels as real buttons", () => {
    const exercise = BUILT_IN_EXERCISES.find((candidate) => candidate.kind === "label_diagram");
    expect(exercise).toBeDefined();
    const html = renderToStaticMarkup(<ExercisePlayer exercise={exercise!} />);
    expect(html).toContain("Evaporation");
    expect(html).toContain("Precipitation");
    expect(html).toContain("Choose a label first");
  });

  it("renders the math sliders with accessible labels", () => {
    const exercise = BUILT_IN_EXERCISES.find((candidate) => candidate.kind === "manipulate_math");
    const html = renderToStaticMarkup(<ExercisePlayer exercise={exercise!} />);
    expect(html).toContain('type="range"');
    expect(html).toContain("Slope (m)");
    expect(html).toContain("y when x = 0");
  });

  it("renders the scenario stages and choices", () => {
    const exercise = BUILT_IN_EXERCISES.find((candidate) => candidate.kind === "scenario");
    const html = renderToStaticMarkup(<ExercisePlayer exercise={exercise!} />);
    expect(html).toContain("Stage 1 of 3");
    expect(html).toContain("What is most likely limiting the rate now?");
  });
});

describe("ExercisePanel", () => {
  it("lists the whole catalog", () => {
    const html = renderToStaticMarkup(<ExercisePanel />);
    expect(html).toContain("Practice by doing");
    for (const exercise of BUILT_IN_EXERCISES) {
      expect(html).toContain(exercise.title);
    }
  });
});

describe("WritingCoachPanel", () => {
  it("states the no-rewrite rule and offers a review action", () => {
    const html = renderToStaticMarkup(<WritingCoachPanel />);
    expect(html).toContain("no rewrites, ever");
    expect(html).toContain("Review my writing");
    expect(html).toContain("Focus the review");
  });

  it("does not offer an automatic rewrite control", () => {
    const html = renderToStaticMarkup(<WritingCoachPanel />);
    expect(html.toLowerCase()).not.toContain("rewrite it for me");
    expect(html.toLowerCase()).not.toContain("fix my writing");
  });
});

describe("ActivityProgressTracker", () => {
  it("shows completion status, progress and filters", () => {
    const html = renderToStaticMarkup(
      <ActivityProgressTracker
        sessionId="s1"
        activities={[
          activity({ id: "a1", title: "Done task", completed: true, completedAt: "2026-01-02T00:00:00.000Z" }),
          activity({ id: "a2", title: "Open task", order: 1 }),
          activity({
            id: "a3",
            title: "Started task",
            order: 2,
            attempts: [
              { id: "att1", timestamp: "2026-01-02T00:00:00.000Z", response: "3/4", completed: false },
            ],
          }),
        ]}
      />,
    );
    expect(html).toContain("Worksheet activities");
    expect(html).toContain("1 of 3 done");
    expect(html).toContain("role=\"progressbar\"");
    expect(html).toContain("Done task");
    expect(html).toContain("In progress");
    expect(html).toContain("Not started");
  });

  it("renders the empty state when there is nothing to show", () => {
    const html = renderToStaticMarkup(
      <ActivityProgressTracker sessionId="s1" activities={[]} />,
    );
    expect(html).toContain("No worksheet activities yet");
  });
});
