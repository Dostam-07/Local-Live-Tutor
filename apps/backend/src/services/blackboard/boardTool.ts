/**
 * Connected Blackboard Tool (Phase 4).
 * Executes structured BoardPlans atomically against WhiteboardRepo, emits
 * `board.plan` -> `board.ack` | `board.failed` events concurrently with speech,
 * and guarantees turn completion waits for every emitted plan's acknowledgement.
 */
import type {
  BoardPlan,
  BoardTransactionAck,
  DialogueSessionEvent,
  WhiteboardOperation,
} from "@local-live-tutor/shared";
import type { WhiteboardRepo } from "../../db/repos/whiteboard.js";

export type BoardToolTurnState = {
  pending: Promise<BoardTransactionAck>[];
  appliedOps: WhiteboardOperation[];
  acks: BoardTransactionAck[];
  failures: Array<Extract<BoardTransactionAck, { ok: false }>>;
};

export class ConnectedBoardTool {
  private readonly turns = new Map<string, BoardToolTurnState>();

  constructor(private readonly repo: WhiteboardRepo) {}

  private ensureTurn(turnId: string): BoardToolTurnState {
    let state = this.turns.get(turnId);
    if (!state) {
      state = { pending: [], appliedOps: [], acks: [], failures: [] };
      this.turns.set(turnId, state);
    }
    return state;
  }

  /**
   * Dispatches a structured board plan concurrently while speech runs, tracks
   * its promise until server acknowledgement, and emits `board.plan` + `board.ack`/`board.failed`.
   */
  dispatchPlan(
    sessionId: string,
    plan: BoardPlan,
    emit: (event: DialogueSessionEvent) => void | Promise<void>,
    opts: { messageId?: string; actor?: "tutor" | "student" } = {},
  ): Promise<BoardTransactionAck> {
    const turnState = this.ensureTurn(plan.turnId);
    const task = (async (): Promise<BoardTransactionAck> => {
      await emit({
        type: "board.plan",
        turnId: plan.turnId,
        plan,
        timestamp: Date.now(),
      });

      const { ack, operations } = this.repo.applyTransaction(sessionId, {
        txId: plan.planId,
        baseRevision: plan.baseRevision,
        strictVersion: Boolean(plan.strictVersion),
        messageId: opts.messageId,
        summary: plan.rationale ?? `Board plan ${plan.planId}`,
        operations: plan.operations.map((op) => ({
          objectId: op.objectId,
          actor: opts.actor ?? "tutor",
          type: op.type,
          payload: op.payload,
        })),
      });

      turnState.acks.push(ack);
      if (ack.ok) {
        turnState.appliedOps.push(...operations);
        await emit({
          type: "board.ack",
          turnId: plan.turnId,
          planId: plan.planId,
          ack,
          operations,
          timestamp: Date.now(),
        });
      } else {
        turnState.failures.push(ack);
        await emit({
          type: "board.failed",
          turnId: plan.turnId,
          planId: plan.planId,
          ack,
          timestamp: Date.now(),
        });
      }
      return ack;
    })();

    turnState.pending.push(task);
    return task;
  }

  /**
   * Waits until all board plans emitted during `turnId` have received their
   * server acknowledgements (or failure notices) before turn completion.
   */
  async awaitTurnCompletion(turnId: string): Promise<BoardToolTurnState> {
    const state = this.turns.get(turnId);
    if (!state) {
      return { pending: [], appliedOps: [], acks: [], failures: [] };
    }
    await Promise.all(state.pending);
    this.turns.delete(turnId);
    return state;
  }
}
