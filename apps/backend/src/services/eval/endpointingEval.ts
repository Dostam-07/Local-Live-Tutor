/**
 * Endpointing Evaluation against Human-Annotated Corpus (Phase 5).
 */
import { evaluateEndpointing } from "@local-live-tutor/shared";

export type EndpointingCorpusEntry = {
  id: string;
  speakerId: string;
  category: string;
  transcript: string;
  silenceEvaluatedMs: number;
  humanAnnotatedBoundaryMs: number;
  expectedShouldCommit: boolean;
};

export type EndpointingEvalResult = {
  total: number;
  correct: number;
  falseEndOfTurnCount: number;
  missedCommitCount: number;
  falseEndOfTurnRate: number;
  missedCommitRate: number;
  accuracy: number;
  failures: Array<{ id: string; expected: boolean; actual: boolean; reason: string }>;
};

export function evaluateEndpointingCorpus(
  entries: EndpointingCorpusEntry[],
): EndpointingEvalResult {
  let correct = 0;
  let falseEndOfTurnCount = 0;
  let missedCommitCount = 0;
  const failures: EndpointingEvalResult["failures"] = [];

  for (const entry of entries) {
    const decision = evaluateEndpointing({
      transcript: entry.transcript,
      silenceMs: entry.silenceEvaluatedMs,
      isSpeaking: false,
    });
    if (decision.shouldCommit === entry.expectedShouldCommit) {
      correct++;
    } else {
      failures.push({
        id: entry.id,
        expected: entry.expectedShouldCommit,
        actual: decision.shouldCommit,
        reason: decision.reason,
      });
      if (decision.shouldCommit && !entry.expectedShouldCommit) {
        falseEndOfTurnCount++;
      } else {
        missedCommitCount++;
      }
    }
  }

  const total = entries.length || 1;
  return {
    total: entries.length,
    correct,
    falseEndOfTurnCount,
    missedCommitCount,
    falseEndOfTurnRate: falseEndOfTurnCount / total,
    missedCommitRate: missedCommitCount / total,
    accuracy: correct / total,
    failures,
  };
}
