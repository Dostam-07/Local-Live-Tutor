/**
 * Lesson-language detection (roadmap: multilingual lessons).
 *
 * The tutor follows the language the student actually writes or speaks.
 * Script detection is exact and cheap; Latin-script languages are scored by
 * common function words. Detection is intentionally conservative: it returns
 * `undefined` when the text carries no usable signal, so the caller keeps the
 * existing choice instead of guessing.
 *
 * Adding a language = add its detection here once, and it works in the tutor
 * prompt, TTS voice picker, and STT tag map.
 */
import type { LessonLanguage } from "./schemas.js";

const SCRIPT_RULES: Array<{ re: RegExp; language: LessonLanguage }> = [
  // Devanagari — Hindi (also Marathi/Nepali, which share the script and are
  // close enough for the tutor to answer in Hindi until they get their own).
  { re: /[\u0900-\u097F]/, language: "hi" },
  { re: /[\u0600-\u06FF]/, language: "ar" },
  { re: /[\u0590-\u05FF]/, language: "he" },
  { re: /[\u0400-\u04FF]/, language: "ru" },
  // Japanese kana before Han so kana text is not classified as Chinese.
  { re: /[\u3040-\u30FF]/, language: "ja" },
  { re: /[\uAC00-\uD7AF\u1100-\u11FF]/, language: "ko" },
  { re: /[\u4E00-\u9FFF]/, language: "zh" },
];

/**
 * Romanized Hindi ("Hinglish") is extremely common in typed and dictated
 * messages. Two or more of these markers is a strong enough signal.
 */
const HINGLISH_MARKERS = new Set([
  "aap",
  "acha",
  "achha",
  "batao",
  "bhai",
  "chahiye",
  "hai",
  "hain",
  "hindi",
  "kaise",
  "karo",
  "kya",
  "kyun",
  "matlab",
  "mera",
  "mujhe",
  "nahi",
  "nahin",
  "namaste",
  "padhai",
  "prashn",
  "sawal",
  "samajh",
  "samjhao",
  "theek",
  "thik",
  "tum",
]);

const LATIN_STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "is", "are", "what", "how", "why", "you", "this", "with", "can", "for", "not", "have"],
  es: ["el", "la", "los", "las", "que", "de", "y", "es", "una", "un", "por", "para", "como", "con", "no", "puedes", "explicar", "quiero", "porque", "hola", "gracias"],
  fr: ["le", "la", "les", "des", "que", "de", "et", "est", "une", "un", "pour", "avec", "dans", "pas", "je", "peux", "expliquer", "veux", "bonjour", "merci"],
  de: ["der", "die", "das", "und", "ist", "nicht", "ein", "eine", "mit", "für", "wie", "was", "ich", "auf", "kann", "erklären", "bitte", "danke"],
  pt: ["o", "a", "os", "as", "que", "de", "e", "é", "uma", "um", "por", "para", "como", "com", "não", "pode", "explicar", "quero", "obrigado"],
  it: ["il", "lo", "la", "gli", "che", "di", "e", "è", "una", "un", "per", "con", "come", "non", "sono", "puoi", "spiegare", "voglio", "grazie", "ciao"],
};

/**
 * Detects the language of a student message. Returns `undefined` when there
 * is no confident signal (empty text, only numbers/symbols, ambiguous Latin).
 */
export function detectLessonLanguage(text: string | undefined | null): LessonLanguage | undefined {
  const value = (text ?? "").trim();
  if (value.length < 2) return undefined;

  for (const rule of SCRIPT_RULES) {
    if (rule.re.test(value)) return rule.language;
  }

  const words = value
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return undefined;

  const hinglishHits = words.filter((w) => HINGLISH_MARKERS.has(w)).length;
  if (hinglishHits >= 2) return "hi";

  let best: { language: LessonLanguage; hits: number } | undefined;
  for (const [language, stopwords] of Object.entries(LATIN_STOPWORDS)) {
    const set = new Set(stopwords);
    const hits = words.filter((w) => set.has(w)).length;
    if (!best || hits > best.hits) best = { language: language as LessonLanguage, hits };
  }

  // Two function-word hits is a real sentence in that language. One hit is
  // too easy to get from a mixed sentence ("the water cycle" in a Hindi chat).
  if (best && best.hits >= 2) return best.language;

  // Pure Latin script with no foreign markers: English is the safe default
  // (the app ships English first), but only when there are real words — a
  // short equation ("3x + 4 = 10") or "ok" keeps the current choice.
  const alphabeticWords = words.filter((w) => /^[a-z]{2,}$/.test(w));
  return alphabeticWords.length >= 3 ? "en" : undefined;
}
