/**
 * Stage-level latency metrics routes (Phase 0).
 */
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "./index.js";

export async function registerMetricsRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get("/api/metrics/latency", async (request) => {
    const query = (request.query ?? {}) as { limit?: string };
    const limit = query.limit ? Math.min(200, Math.max(1, Number(query.limit) || 20)) : 20;
    return deps.latency.summary(limit);
  });

  app.delete("/api/metrics/latency", async () => {
    deps.latency.clear();
    return { cleared: true };
  });
}
