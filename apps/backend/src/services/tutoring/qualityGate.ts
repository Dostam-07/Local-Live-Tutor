/**
 * Backend side of the eleven-point quality gate.
 *
 * The checks live in `@local-live-tutor/shared` so the UI, the scorer and the
 * tests all read the same definitions. This module adds the two things the
 * shared engine deliberately does not have: a schema-tolerant parser for a
 * repair candidate, and the single guided repair request.
 *
 * Why a gate at all: the tutoring pipeline already validates JSON shape. It
 * does not validate whether the turn is a TEACHING turn. Free models routinely
 * pass schema validation while breaking pedagogy: a wall of markdown, a quiz
 * whose answer is in the same sentence, an explanation with no chalk. Those are
 * the failures this gate catches before the turn is persisted or delivered.
 */
import {
  buildQualityRepairDirective,
  evaluateTutorResponseQuality,
  tutorRepairSchema,
  tutorResponseSchema,
  type QualityContext,
  type QualityReport,
  type TutorResponse,
} from "@local-live-tutor/shared";

import type { ChatMessage, LLMProvider } from "../llm/types.js";
import { tryParseJsonObject } from "./json.js";

/**
 * Parse a candidate turn, falling back to the tolerant repair schema and then
 * filling the required defaults. Shared by the JSON validator and this gate so
 * a repaired turn is judged by exactly the same rules.
 */
export function parseTutorResponseCandidate(
  candidate: Record<string, unknown>,
  previousHintLevel: number,
): TutorResponse | undefined {
  const strict = tutorResponseSchema.safeParse(candidate);
  if (strict.success) return strict.data;
  const lenient = tutorRepairSchema.safeParse(candidate);
  if (lenient.success) {
    return tutorResponseSchema.parse({
      response_type: "question",
      hint_level: previousHintLevel,
      should_draw: false,
      whiteboard_operations: [],
      answer_revealed: false,
      ...lenient.data,
    });
  }
  return undefined;
}

export interface QualityGateOutcome {
  report: QualityReport;
  /** The repaired turn, when the gate asked for one and got a valid reply. */
  repaired?: TutorResponse;
  /** True when a repair request was sent (whether or not it helped). */
  repairAttempted: boolean;
}

export interface QualityGateOptions {
  provider: LLMProvider;
  /** The same conversation the original turn was generated from. */
  baseMessages: ChatMessage[];
  /** Raw model output, kept so the repair prompt can quote it. */
  raw: string;
  previousHintLevel: number;
  /** Gate input, without the response (the gate adds it). */
  context: Omit<QualityContext, "response">;
  /** Skip the network repair; evaluate only. Used by the recap and by tests. */
  evaluateOnly?: boolean;
}

const REPAIR_MESSAGE =
  "Your previous turn broke the teaching contract. Repair it using the checklist below, then respond with ONLY the corrected JSON object.";

/**
 * Evaluate the turn, and if a fixable check failed, ask for exactly one
 * corrected version. A blocking failure that survives the repair is returned to
 * the caller, which decides whether to fall back to a safe turn.
 */
export async function runQualityGate(
  response: TutorResponse,
  options: QualityGateOptions,
): Promise<QualityGateOutcome> {
  const report = evaluateTutorResponseQuality({ ...options.context, response });
  if (report.passed || options.evaluateOnly) {
    return { report, repairAttempted: false };
  }
  // Advisory-only failures are worth telling the model about but not worth a
  // second round trip on a slow free model.
  const needsRepair = report.failed.some((check) => check.severity !== "advisory");
  if (!needsRepair) {
    return { report, repairAttempted: false };
  }

  const directive = buildQualityRepairDirective(report);
  if (!directive) {
    return { report, repairAttempted: false };
  }

  try {
    const repair = await options.provider.chat({
      forceJson: true,
      temperature: 0,
      messages: [
        ...options.baseMessages,
        { role: "assistant", content: options.raw.slice(0, 4000) },
        { role: "user", content: `${REPAIR_MESSAGE}\n\n${directive}` },
      ],
    });
    const repaired = parseTutorResponseCandidate(
      tryParseJsonObject(repair.content) ?? {},
      options.previousHintLevel,
    );
    if (!repaired) {
      return { report, repairAttempted: true };
    }
    // A repair fixes delivery, never the record. The quiz grading was computed
    // server-side from the pending question, and the pending pointer decides
    // whether the student gets a retry, so neither may be regenerated here.
    if (response.quiz_grading) {
      repaired.quiz_grading = response.quiz_grading;
    }
    if (response.quiz && !repaired.quiz) {
      repaired.quiz = response.quiz;
    }
    const repairedReport = evaluateTutorResponseQuality({
      ...options.context,
      response: repaired,
    });
    // Keep the repair only when it is actually better. Otherwise the caller
    // still sees the original report and can fall back deliberately.
    if (repairedReport.score < report.score) {
      return { report, repairAttempted: true };
    }
    return { report: repairedReport, repaired, repairAttempted: true };
  } catch {
    return { report, repairAttempted: true };
  }
}

/**
 * A safe, still-teaching replacement for a turn that failed a blocking check
 * even after repair. It keeps the lesson alive without delivering a broken
 * response: one short sentence, chalked, no answer revealed.
 */
export function safeQualityFallback(
  response: TutorResponse,
  report: QualityReport,
): TutorResponse {
  const firstSentence = response.message
    .replace(/\s+/g, " ")
    .replace(/[*_`#>|]/g, "")
    .split(/(?<=[.!?])\s+/)
    .slice(0, 2)
    .join(" ")
    .slice(0, 320)
    .trim();
  const message =
    firstSentence.length > 0
      ? firstSentence
      : "Let's take that one step at a time. Tell me what you have so far and we'll go from there.";
  const existingChalk = response.whiteboard_operations.length > 0;
  return {
    ...response,
    message,
    whiteboard_operations: existingChalk
      ? response.whiteboard_operations
      : [
          {
            type: "write",
            payload: {
              x: 40,
              y: 60,
              text: "One step at a time: what do you have so far?",
              kind: "question",
            },
          },
        ],
    hint_level: Math.min(response.hint_level, 3),
    answer_revealed: false,
    quiz: undefined,
    quiz_grading: undefined,
    image_request: undefined,
    detected_progress: response.detected_progress,
  };
}
