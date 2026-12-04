import { describe, expect, it } from "vitest";
import { normalizeSpokenMath } from "../src/index.js";

describe("normalizeSpokenMath", () => {
  it("converts spoken algebraic equations to symbolic math notation", () => {
    expect(normalizeSpokenMath("Three X - 4 is equal to X + 6")).toBe("3x - 4 = x + 6");
    expect(normalizeSpokenMath("two x plus five equals eleven")).toBe("2x + 5 = 11");
    expect(normalizeSpokenMath("five x squared minus two y equals zero")).toBe("5x^2 - 2y = 0");
    expect(normalizeSpokenMath("solve twenty four x divided by six equals twelve")).toBe(
      "solve 24x / 6 = 12",
    );
  });

  it("preserves ordinary conversational English sentences unchanged", () => {
    expect(normalizeSpokenMath("one thing I noticed is that two steps work")).toBe(
      "one thing I noticed is that two steps work",
    );
    expect(normalizeSpokenMath("let's practice photosynthesis today")).toBe(
      "let's practice photosynthesis today",
    );
  });
});

describe("normalizeSpokenMath extras (spoken math must arrive as digits)", () => {
  it("converts spoken decimals, fractions and signs", () => {
    expect(normalizeSpokenMath("three point five plus two point five")).toBe("3.5 + 2.5");
    expect(normalizeSpokenMath("one half x plus three equals five")).toBe("1 / 2 x + 3 = 5");
    expect(normalizeSpokenMath("negative three x plus seven equals one")).toBe("- 3x + 7 = 1");
  });

  it("converts every remaining number word in an equality", () => {
    expect(normalizeSpokenMath("two x plus four equals ten")).toBe("2x + 4 = 10");
    expect(normalizeSpokenMath("the answer is x equals five")).toBe("the answer is x = 5");
  });
});
