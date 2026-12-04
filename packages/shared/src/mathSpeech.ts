/**
 * Normalizes spoken mathematical English transcripts (from browser SpeechRecognition
 * or ASR) into standard algebraic notation, e.g.:
 *   "Three X - 4 is equal to X + 6" -> "3x - 4 = x + 6"
 *   "two x plus five equals eleven" -> "2x + 5 = 11"
 * Plain conversational English without math structure is preserved untouched.
 */

const UNIT_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS_WORDS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const NUMBER_WORD_RE =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)";

function wordToDigitToken(raw: string): string | null {
  const parts = raw.toLowerCase().trim().split(/[\s-]+/).filter(Boolean);
  if (parts.length === 1) {
    if (parts[0]! in UNIT_WORDS) return String(UNIT_WORDS[parts[0]!]);
    if (parts[0]! in TENS_WORDS) return String(TENS_WORDS[parts[0]!]);
    return null;
  }
  if (parts.length === 2 && parts[0]! in TENS_WORDS && parts[1]! in UNIT_WORDS) {
    const unit = UNIT_WORDS[parts[1]!]!;
    if (unit >= 1 && unit <= 9) {
      return String(TENS_WORDS[parts[0]!]! + unit);
    }
  }
  return null;
}

const MATH_CONTEXT_RE =
  /(\b(?:equals?|is equal to|equal to|plus|minus|times|multiplied by|divided by|squared|cubed|equation|solve|algebra|variable|exponent)\b|[=+\-*/^]|(?:\b|\d)[xyz]\b)/i;

export function normalizeSpokenMath(input: string): string {
  const trimmed = input.trim();
  if (!trimmed || !MATH_CONTEXT_RE.test(trimmed)) {
    return input;
  }

  let out = input;

  // Normalize spoken operators and equality phrases first.
  out = out
    .replace(/\bis\s+equal\s+to\b/gi, " = ")
    .replace(/\bequal\s+to\b/gi, " = ")
    .replace(/\bequals\b/gi, " = ")
    .replace(/\bmultiplied\s+by\b/gi, " * ")
    .replace(/\bdivided\s+by\b/gi, " / ")
    .replace(/\bplus\b/gi, " + ")
    .replace(/\bminus\b/gi, " - ")
    .replace(/\btimes\b/gi, " * ")
    .replace(/\bto\s+the\s+(?:power\s+of\s+)?(?:second|two)\b/gi, "^2")
    .replace(/\bto\s+the\s+(?:power\s+of\s+)?(?:third|three)\b/gi, "^3")
    .replace(/\bsquared\b/gi, "^2")
    .replace(/\bcubed\b/gi, "^3");

  // Sign words → algebraic signs (math context only — this whole function
  // returns early for ordinary prose).
  out = out.replace(/\bnegative\s+/gi, "- ").replace(/\bpositive\s+/gi, "");
  // "three over four" is division; safe here because MATH_CONTEXT_RE already
  // proved this utterance is maths.
  out = out.replace(/\bover\b/gi, " / ");

  // Convert "to the power of <number>"
  out = out.replace(
    new RegExp(`\\bto\\s+the\\s+(?:power\\s+of\\s+)?(${NUMBER_WORD_RE}|\\d+)\\b`, "gi"),
    (_m, exp: string) => {
      const n = /^\d+$/.test(exp) ? exp : (wordToDigitToken(exp) ?? exp);
      return `^${n}`;
    },
  );

  // Convert compound and simple number words that sit directly beside math symbols
  // or variables (e.g. "three x", "twenty five = ", "minus four", "+ six").
  const compoundNumRe = `(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine)|${NUMBER_WORD_RE})`;

  // 1) "<number-word> <single-letter variable>" -> "3x"
  out = out.replace(
    new RegExp(`\\b(${compoundNumRe})\\s+([xyzabc])\\b`, "gi"),
    (_m, numWord: string, v: string) => {
      const digits = wordToDigitToken(numWord);
      return digits !== null ? `${digits}${v.toLowerCase()}` : _m;
    },
  );

  // 2) "<digit> <single uppercase/lowercase variable>" e.g. "3 X" -> "3x"
  out = out.replace(/\b(\d+)\s+([XYZABC])\b/g, (_m, d: string, v: string) => `${d}${v.toLowerCase()}`);

  // 3) Standalone variables X/Y/Z in equations -> lowercase x/y/z
  out = out.replace(/(^|[\s=+\-*/^(])([XYZ])(?=[\s=+\-*/^)]|$)/g, (_m, pre: string, v: string) => `${pre}${v.toLowerCase()}`);

  // 3b) Spoken decimals: "three point five" -> "3.5" (digits are spoken one
  // at a time after the point: "point two five" -> ".25").
  out = out.replace(
    new RegExp(`\\b(${compoundNumRe}|\\d+)\\s+point\\s+(${NUMBER_WORD_RE}|(?:${NUMBER_WORD_RE}\\s+)+${NUMBER_WORD_RE}|\\d+)\\b`, "gi"),
    (_m, whole: string, frac: string) => {
      const wholeDigits = /^\d+$/.test(whole) ? whole : wordToDigitToken(whole);
      if (wholeDigits === null) return _m;
      const fracDigits = frac
        .toLowerCase()
        .trim()
        .split(/[\s-]+/)
        .map((part) =>
          /^\d+$/.test(part) ? part : (UNIT_WORDS[part] !== undefined ? String(UNIT_WORDS[part]) : wordToDigitToken(part)),
        )
        .join("");
      return fracDigits && /^\d+$/.test(fracDigits) ? `${wholeDigits}.${fracDigits}` : _m;
    },
  );

  // 3c) Spoken word fractions: "three quarters" -> "3/4", "a half" -> "1/2".
  const FRACTION_DENOMINATORS: Record<string, number> = {
    half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4,
    fourth: 4, fourths: 4, fifth: 5, fifths: 5, sixth: 6, sixths: 6,
    eighth: 8, eighths: 8, tenth: 10, tenths: 10,
    sixteenth: 16, sixteenths: 16, hundredth: 100, hundredths: 100,
  };
  const denominatorRe = Object.keys(FRACTION_DENOMINATORS).join("|");
  out = out.replace(
    new RegExp(`\\b(?:a|an)\\s+(${denominatorRe})\\b`, "gi"),
    (m, den: string) => {
      const d = FRACTION_DENOMINATORS[den.toLowerCase()];
      return d ? `1/${d}` : m;
    },
  );
  out = out.replace(
    new RegExp(`\\b(${compoundNumRe}|\\d+)\\s+(${denominatorRe})\\b`, "gi"),
    (m, numWord: string, den: string) => {
      const n = /^\d+$/.test(numWord) ? numWord : wordToDigitToken(numWord);
      const d = FRACTION_DENOMINATORS[den.toLowerCase()];
      return n !== null && d ? `${n}/${d}` : m;
    },
  );

  // 4) Number words directly adjacent to math operators or equals
  out = out.replace(
    new RegExp(`\\b(${compoundNumRe})(?=\\s*(?:[=+\\-*/^]|\\d+[a-z]))`, "gi"),
    (_m, numWord: string) => wordToDigitToken(numWord) ?? _m,
  );
  out = out.replace(
    new RegExp(`([=+\\-*/^]\\s*)(${compoundNumRe})\\b`, "gi"),
    (_m, op: string, numWord: string) => `${op}${wordToDigitToken(numWord) ?? numWord}`,
  );

  // 5) Any number words still left in an equality line are part of the maths
  // ("x plus six", "the answer is five") — speak the digits, never the words.
  if (/[=]/.test(out)) {
    out = out.replace(new RegExp(`\\b(${compoundNumRe})\\b`, "gi"), (m) => wordToDigitToken(m) ?? m);
  }

  // Clean up spacing around operators (e.g. "3x-4=x+6" / "3x -4 = x +6" -> "3x - 4 = x + 6")
  out = out
    .replace(/\s*=\s*/g, " = ")
    .replace(/\s*\+\s*/g, " + ")
    .replace(/([^\s(\[])\s*-\s*/g, "$1 - ")
    .replace(/\s*\*\s*/g, " * ")
    .replace(/\s*\/\s*/g, " / ")
    .replace(/\s*\^\s*/g, "^")
    .replace(/\s{2,}/g, " ")
    .trim();

  return out;
}
