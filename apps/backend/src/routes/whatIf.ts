/**
 * What-if simulation routes (Phase 14).
 *
 * Predict, then run, then compare. Every number comes from a registered pure
 * simulator in `packages/shared/src/simulation.ts`; nothing is executed from a
 * model. A run inside a session also chalks its curve on the board, so the next
 * tutor turn can talk about the same picture the student is looking at.
 */
import type { FastifyInstance } from "fastify";

import {
  SIMULATION_CATALOG,
  compareRuns,
  judgePrediction,
  runSimulation,
  runToGraphPoints,
  simulationById,
  whatIfContextLine,
  type SimulationParams,
} from "@local-live-tutor/shared";

import { Errors } from "../errors.js";
import type { AppDeps } from "./index.js";

interface RunBody {
  simulationId?: unknown;
  params?: unknown;
  compareParams?: unknown;
}

function paramsOf(value: unknown): SimulationParams | undefined {
  if (!value || typeof value !== "object") return undefined;
  const params: SimulationParams = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === "number" && Number.isFinite(entry)) params[key] = entry;
  }
  return params;
}

export async function registerWhatIfRoutes(app: FastifyInstance, deps: AppDeps) {
  app.get("/api/what-if", async () => ({ simulations: SIMULATION_CATALOG }));

  /** Judge a prediction against the arithmetic. Nothing is written. */
  app.post("/api/what-if/predict", async (request) => {
    const body = (request.body ?? {}) as RunBody & { choice?: unknown };
    if (typeof body.simulationId !== "string" || typeof body.choice !== "string") {
      throw Errors.validation({ simulationId: "simulationId and choice are required" });
    }
    const judged = judgePrediction(body.simulationId, paramsOf(body.params), body.choice);
    if (!judged.ok) throw Errors.validation({ choice: judged.problem });
    const def = simulationById(body.simulationId);
    return {
      simulationId: body.simulationId,
      correct: judged.correct,
      expected: judged.expected,
      because: judged.because,
      prompt: judged.prompt,
      prediction: def?.prediction.options ?? [],
    };
  });

  /** Run without a lesson: numbers only, nothing written. */
  app.post("/api/what-if/run", async (request) => {
    const body = (request.body ?? {}) as RunBody;
    if (typeof body.simulationId !== "string") {
      throw Errors.validation({ simulationId: "simulationId is required" });
    }
    const baseline = runSimulation(body.simulationId, paramsOf(body.params));
    if (!baseline.ok) throw Errors.validation({ params: baseline.problem });
    const def = simulationById(body.simulationId)!;
    let variant: ReturnType<typeof runSimulation> | undefined;
    if (body.compareParams !== undefined) {
      variant = runSimulation(body.simulationId, paramsOf(body.compareParams));
      if (!variant.ok) throw Errors.validation({ compareParams: variant.problem });
    }
    return {
      simulationId: def.id,
      title: def.title,
      params: baseline.params,
      run: baseline.run,
      variant: variant && variant.ok ? { params: variant.params, run: variant.run } : null,
      comparison: variant && variant.ok ? compareRuns(baseline.run, variant.run) : [],
    };
  });

  /** Run inside a session: returns the numbers and chalks the curve. */
  app.post("/api/sessions/:id/what-if", async (request) => {
    const { id } = request.params as { id: string };
    if (!deps.sessions.getById(id)) throw Errors.notFound("Session");
    const body = (request.body ?? {}) as RunBody;
    if (typeof body.simulationId !== "string") {
      throw Errors.validation({ simulationId: "simulationId is required" });
    }
    const def = simulationById(body.simulationId);
    if (!def) throw Errors.validation({ simulationId: "unknown simulation" });

    const baseline = runSimulation(body.simulationId, paramsOf(body.params));
    if (!baseline.ok) throw Errors.validation({ params: baseline.problem });

    let variant: ReturnType<typeof runSimulation> | undefined;
    if (body.compareParams !== undefined) {
      variant = runSimulation(body.simulationId, paramsOf(body.compareParams));
      if (!variant.ok) throw Errors.validation({ compareParams: variant.problem });
    }

    const snapshot = deps.ops.getSnapshot(id);
    const { ack } = deps.ops.applyTransaction(id, {
      baseRevision: snapshot.revision,
      strictVersion: false,
      operations: [
        {
          objectId: `whatif-${def.id}`,
          actor: "tutor",
          type: "create_graph",
          payload: {
            objectId: `whatif-${def.id}`,
            title: `${def.title}: ${baseline.run.summary.slice(0, 60)}`,
            points: runToGraphPoints(baseline.run),
            xLabel: def.xLabel,
            yLabel: def.yLabel,
          },
        },
      ],
    });
    if (!ack.ok) throw Errors.validation({ graph: "the board rejected the graph" });

    return {
      simulationId: def.id,
      title: def.title,
      params: baseline.params,
      run: baseline.run,
      variant: variant && variant.ok ? { params: variant.params, run: variant.run } : null,
      comparison:
        variant && variant.ok ? compareRuns(baseline.run, variant.run) : [],
      contextLine: whatIfContextLine(def, baseline.run),
      revision: deps.ops.getSnapshot(id).revision,
    };
  });
}
