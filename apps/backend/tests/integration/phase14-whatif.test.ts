/**
 * Phase 14 acceptance through the real HTTP surface (mock provider, real SQLite):
 *
 *  - the catalog advertises six simulators with their controls;
 *  - a prediction is judged from the arithmetic, before any curve is shown;
 *  - a run returns the simulator's own points and readings;
 *  - a run inside a session chalks its curve on the board;
 *  - impossible parameters are refused with a reason.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase14-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase14-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("what-if simulations", () => {
  it("catalogues every simulator with declared controls", async () => {
    const response = await json("GET", "/api/what-if");
    expect(response.status).toBe(200);
    const simulations = response.body.simulations as Array<{
      id: string;
      controls: Array<{ property: string; min: number; max: number }>;
      defaults: Record<string, number>;
      prediction: { options: Array<{ id: string }> };
    }>;
    // Phase 14's six, then Phase 21's five: the catalogue is the registry.
    expect(simulations.map((entry) => entry.id)).toEqual([
      "cooling",
      "projectile",
      "pendulum",
      "population",
      "dilution",
      "lever",
      "incline",
      "optics",
      "enzyme",
      "photosynthesis",
      "parabola",
    ]);
    for (const entry of simulations) {
      expect(entry.controls.length).toBeGreaterThan(0);
      expect(entry.prediction.options.length).toBeGreaterThanOrEqual(2);
      for (const control of entry.controls) {
        expect(entry.defaults[control.property]).toBeGreaterThanOrEqual(control.min);
        expect(entry.defaults[control.property]).toBeLessThanOrEqual(control.max);
      }
    }
  });

  it("judges a prediction without drawing anything", async () => {
    const right = await json("POST", "/api/what-if/predict", {
      simulationId: "pendulum",
      choice: "root2",
    });
    expect(right.status).toBe(200);
    expect(right.body.correct).toBe(true);
    expect(String(right.body.because)).toContain("square root");

    const wrong = await json("POST", "/api/what-if/predict", {
      simulationId: "pendulum",
      choice: "double",
    });
    expect(wrong.status).toBe(200);
    expect(wrong.body.correct).toBe(false);
    expect(wrong.body.expected).toBe("root2");

    const nonsense = await json("POST", "/api/what-if/predict", {
      simulationId: "pendulum",
      choice: "because-i-said-so",
    });
    expect(nonsense.status).toBe(400);
  });

  it("runs a simulation and returns its own numbers", async () => {
    const run = await json("POST", "/api/what-if/run", {
      simulationId: "pendulum",
      params: { length: 1 },
    });
    expect(run.status).toBe(200);
    expect(run.body.run.points.length).toBeGreaterThan(10);
    const ratio = run.body.run.readings.find((entry: { label: string }) => entry.label === "Ratio");
    expect(Number(ratio.value)).toBeCloseTo(1.41, 1);
    expect(run.body.comparison).toEqual([]);
  });

  it("compares a run against a doubled control", async () => {
    const run = await json("POST", "/api/what-if/run", {
      simulationId: "lever",
      params: { mass: 10, loadArm: 0.5, effortArm: 1.5 },
      compareParams: { mass: 20, loadArm: 0.5, effortArm: 1.5 },
    });
    expect(run.status).toBe(200);
    expect(run.body.variant).not.toBeNull();
    const effort = run.body.comparison.find(
      (row: { label: string }) => row.label === "Effort here",
    );
    expect(effort).toBeDefined();
    expect(effort.baseline).not.toBe(effort.variant);
  });

  it("refuses an out-of-range value with the control's name", async () => {
    const refused = await json("POST", "/api/what-if/run", {
      simulationId: "cooling",
      params: { startTemp: 5000 },
    });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("Start temperature");
  });

  it("chalks the curve on the session board when run inside a lesson", async () => {
    const created = await json("POST", "/api/sessions", {
      subject: "science",
      title: "Cooling curves",
    });
    const id = created.body.id as string;
    const run = await json("POST", `/api/sessions/${id}/what-if`, {
      simulationId: "cooling",
      params: { startTemp: 90, roomTemp: 20, k: 0.1 },
    });
    expect(run.status).toBe(200);
    expect(run.body.contextLine).toContain("not from you");

    const board = await json("GET", `/api/sessions/${id}/whiteboard`);
    const graph = (board.body.snapshot.objects as Array<{ type: string; data: { points?: unknown[] } }>).find(
      (object) => object.type === "create_graph",
    );
    expect(graph).toBeDefined();
    expect((graph!.data.points ?? []).length).toBeGreaterThan(10);
  });

  it("rejects an unknown simulation", async () => {
    const created = await json("POST", "/api/sessions", { subject: "science" });
    const id = created.body.id as string;
    const run = await json("POST", `/api/sessions/${id}/what-if`, {
      simulationId: "teleport",
    });
    expect(run.status).toBe(400);
  });
});
