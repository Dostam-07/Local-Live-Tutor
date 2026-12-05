import { describe, expect, it } from "vitest";
import { detectLessonLanguage } from "../src/index.js";

describe("detectLessonLanguage", () => {
  it("detects Hindi in Devanagari script", () => {
    expect(detectLessonLanguage("मुझे द्विघात समीकरण समझाओ")).toBe("hi");
  });

  it("detects Romanized Hindi (Hinglish)", () => {
    expect(detectLessonLanguage("mujhe yeh sawal samajh nahi aaya")).toBe("hi");
    expect(detectLessonLanguage("kya aap isko samjha sakte ho")).toBe("hi");
  });

  it("detects English sentences", () => {
    expect(detectLessonLanguage("can you explain the water cycle to me")).toBe("en");
    expect(detectLessonLanguage("what is the next step")).toBe("en");
  });

  it("detects other shipped scripts so new languages keep working", () => {
    expect(detectLessonLanguage("¿puedes explicar la fotosíntesis?")).toBe("es");
    expect(detectLessonLanguage("これは何ですか")).toBe("ja");
    expect(detectLessonLanguage("Привет, объясни это")).toBe("ru");
  });

  it("returns undefined when there is no confident signal", () => {
    expect(detectLessonLanguage("")).toBeUndefined();
    expect(detectLessonLanguage("3x + 4 = 10")).toBeUndefined();
    expect(detectLessonLanguage("ok")).toBeUndefined();
  });

  it("does not force English from a math problem with almost no words", () => {
    expect(detectLessonLanguage("x equals five")).toBeUndefined();
  });
});
