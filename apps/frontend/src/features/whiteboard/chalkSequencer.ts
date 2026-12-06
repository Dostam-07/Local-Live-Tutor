/**
 * Chalk write-in sequencer (ADR-0005).
 *
 * Turns the tutor's new whiteboard ops into a timed reveal: each op "arrives"
 * (CSS chalk-in animation + optional caption) on a stagger, the way a tutor
 * finishes one line of chalk before starting the next. Pure timing logic is
 * separated from rendering so it is unit-testable with fake timers.
 */
import type { WhiteboardOperation } from "@local-live-tutor/shared";

export const CHALK_STEP_MS = 550;

export type TimedOp = {
  op: WhiteboardOperation;
  /** Delay from sequence start until this op is chalked in, in ms. */
  delay: number;
};

<<<<<<< HEAD
/**
 * Staggers ops so they chalk in one after another (first one immediately).
 *
 * Phase 5: an op may carry `payload.step`. Ops that share a step are revealed
 * together, and a five-step worked example reveals exactly when each step is
 * spoken instead of on an arbitrary index. Ops without a step keep the
 * one-after-another stagger.
 */
=======
/** Staggers ops so they chalk in one after another (first one immediately). */
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
export function scheduleChalkOps(
  ops: WhiteboardOperation[],
  stepMs: number = CHALK_STEP_MS,
): TimedOp[] {
<<<<<<< HEAD
  return ops.map((op, index) => {
    const step = typeof op.payload?.step === "number" ? op.payload.step : index;
    return { op, delay: Math.max(0, step) * stepMs };
  });
=======
  return ops.map((op, index) => ({ op, delay: index * stepMs }));
>>>>>>> 56c5d7aa7a5de755449bbd8fa4f79b08c374288d
}

/**
 * Runs a reveal schedule, invoking `reveal` after each op's delay.
 * Returns a cancel function; already-revealed ops stay on the board.
 */
export function runChalkSequence(
  timed: TimedOp[],
  reveal: (op: WhiteboardOperation) => void,
  setTimeoutFn: (fn: () => void, ms: number) => number = window.setTimeout.bind(window),
  clearTimeoutFn: (handle: number) => void = window.clearTimeout.bind(window),
): () => void {
  const handles = timed.map(({ op, delay }) =>
    setTimeoutFn(() => reveal(op), delay),
  );
  return () => {
    for (const handle of handles) clearTimeoutFn(handle);
  };
}
