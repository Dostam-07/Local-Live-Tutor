import { describe, expect, it } from "vitest";
import type { LessonExport } from "@local-live-tutor/shared";
import { buildStudyNotes, renderNotesHtml } from "../../src/services/documents/notes.js";

function makeExport(overrides: Partial<LessonExport> = {}): LessonExport {
  return {
    session: {
      id: "s1",
      subject: "science",
      mode: "learn",
      helpLevel: "socratic",
      status: "active",
      provider: "mock",
      model: "mock",
      xp: 20,
      quizScore: [1, 2],
      language: "hi",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
    title: "Water cycle",
    problem: "जल चक्र क्या है?",
    transcript: [
      {
        role: "tutor",
        content:
          "Hey! The water cycle is the journey water takes around Earth. Evaporation turns liquid water into vapour. Does that make sense? Condensation turns vapour back into droplets. So the Sun powers the whole cycle. Sure, let's get started.",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        role: "tutor",
        content:
          "Evaporation turns liquid water into vapour. Precipitation returns the water as rain.",
        createdAt: "2026-01-01T00:01:00.000Z",
      },
    ],
    boardLines: ["Evaporation", "Condensation"],
    images: [
      {
        url: "https://upload.wikimedia.org/water-cycle.png",
        label: "Water cycle: evaporation, condensation, precipitation",
        credit: "Wikipedia — Water cycle (CC BY-SA)",
      },
    ],
    chalkLog: [
      { actor: "tutor", type: "write", text: "Evaporation", kind: "fact" },
      { actor: "tutor", type: "write", text: "Condensation", kind: "fact" },
      { actor: "tutor", type: "write", text: "3/4 + 1/2 = ?", kind: "question" },
    ],
    quizResults: [
      { question: "What powers the water cycle?", correct: true, feedback: "The Sun." },
    ],
    flashcards: [{ front: "Evaporation", back: "Liquid to vapour" }],
    xp: 20,
    quizScore: [1, 2],
    stats: {
      dailyStreak: 1,
      bestDailyStreak: 2,
      answerStreak: 1,
      bestAnswerStreak: 3,
      totalCorrect: 4,
      totalXp: 60,
      badges: [],
      masteredFlashcards: [],
    },
    hintsTaken: 0,
    ...overrides,
  };
}

describe("study notes (everything explained, compact)", () => {
  it("collects all tutor explanations once and drops greetings/check-ins", () => {
    const notes = buildStudyNotes(makeExport());
    const all = notes.explanation.join(" ");
    expect(all).toContain("Evaporation turns liquid water into vapour");
    expect(all).toContain("Precipitation returns the water as rain");
    expect(all).toContain("Condensation turns vapour back into droplets");
    expect(all).not.toContain("Hey!");
    expect(all).not.toContain("Does that make sense?");
    expect(all).toContain("So the Sun powers the whole cycle");
    expect(all).not.toContain("let's get started");
    // No sentence appears twice across the whole notes.
    const sentences = notes.explanation.map((s) => s.toLowerCase());
    expect(new Set(sentences).size).toBe(sentences.length);
    // Board facts and work are separated out.
    expect(notes.keyIdeas).toContain("Evaporation");
    expect(notes.worked).toContain("3/4 + 1/2 = ?");
    expect(notes.images[0]?.label).toContain("Water cycle");
  });

  it("renders printable notes in the lesson language with written captions", () => {
    const html = renderNotesHtml(makeExport());
    expect(html).toContain("जल चक्र क्या है?");
    expect(html).toContain("Water cycle: evaporation");
    expect(html).toContain("<figcaption>");
    // Attribution is a footer line, never a tiny mark inside the figure.
    const figure = html.slice(html.indexOf("<figure"), html.indexOf("</figure>"));
    expect(figure).not.toContain("CC BY-SA");
    expect(html).toContain("Image sources:");
    expect(html).toContain("Print / Save as PDF");
  });

  it("escapes user content instead of injecting markup", () => {
    const html = renderNotesHtml(
      makeExport({
        transcript: [
          {
            role: "tutor",
            content: "Watch <script>alert(1)</script> and learn this idea carefully.",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("notes captions (written, accurate, no tiny mark)", () => {
  it("uses the article title when the stored label is only a search phrase", () => {
    const notes = buildStudyNotes(
      makeExport({
        images: [
          {
            url: "https://upload.wikimedia.org/x.png",
            label: "water cycle diagram labeled",
            credit: "Wikipedia — Water cycle (CC BY-SA)",
          },
        ],
      }),
    );
    expect(notes.images[0]?.label).toBe("Water cycle");
  });

  it("drops tutor self-introductions from the study content", () => {
    const notes = buildStudyNotes(
      makeExport({
        transcript: [
          {
            role: "tutor",
            content:
              "I am your AI tutor. Evaporation is the first stage of the water cycle.",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      }),
    );
    const text = notes.explanation.join(" ");
    expect(text).not.toContain("AI tutor");
    expect(text).toContain("Evaporation is the first stage");
  });
});
