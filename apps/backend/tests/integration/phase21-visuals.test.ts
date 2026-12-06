/**
 * Phase 21 acceptance through the real HTTP surface:
 *
 *  - the visual engine plans by capability and refuses an unknown concept;
 *  - a visual is placed on the board as a validated, append-only op;
 *  - a scene action is validated against the real components, applied by the
 *    shared reducer and recorded, so the tutor reads the same scene next turn;
 *  - an invalid action is refused with a reason, not swallowed;
 *  - the quality gate reports what was measured and never invents a pass;
 *  - the tutor's own turn can place a visual (speech and visual in one turn).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase21-")) + "/test.sqlite";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-phase21-uploads-"));

const { createApp } = await import("../../src/app.js");

let app: Awaited<ReturnType<typeof createApp>>;

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  return { status: response.statusCode, body: response.body ? JSON.parse(response.body) : null };
}

async function visualLesson(title: string, subject = "science") {
  const created = await json("POST", "/api/sessions", { subject, helpLevel: "socratic", title });
  const id = created.body.id as string;
  return id;
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

describe("planning", () => {
  it("plans an illustration, a 3D model and a lab for a plant cell", async () => {
    const plan = await json("POST", "/api/visuals/plan", { concept: "plant cell", level: "school" });
    expect(plan.status).toBe(200);
    expect(plan.body.plan.pieces.map((piece: { medium: string }) => piece.medium)).toEqual([
      "illustration",
      "model3d",
      "lab",
    ]);
    expect(plan.body.issues).toEqual([]);
  });

  it("refuses a concept it has no visual for, and says nothing was invented", async () => {
    const plan = await json("POST", "/api/visuals/plan", { concept: "the treaty of versailles" });
    expect(plan.status).toBe(422);
    expect(plan.body.message).toContain("Nothing was invented");
  });

  it("serves a catalog of what can be taught visually", async () => {
    const catalog = await json("GET", "/api/visuals/catalog");
    expect(catalog.status).toBe(200);
    expect(catalog.body.packs.length).toBeGreaterThan(15);
    expect(catalog.body.scenes).toContain("plant-cell-3d");
    expect(catalog.body.illustrations).toContain("plant-cell");
    expect(catalog.body.simulations).toContain("incline");
  });
});

describe("placing a visual", () => {
  it("appends a validated create_visual op with the planner's choice", async () => {
    const sessionId = await visualLesson("plant cell");
    const placed = await json("POST", `/api/sessions/${sessionId}/visuals`, {});
    expect(placed.status).toBe(201);
    expect(placed.body.asset.id).toBe("plant-cell");
    expect(placed.body.asset.kind).toBe("illustration");

    const board = await json("GET", `/api/sessions/${sessionId}/whiteboard`);
    const op = board.body.operations.find((entry: { type: string }) => entry.type === "create_visual");
    expect(op.payload.id).toBe("plant-cell");
    expect(op.payload.objectId).toBe(placed.body.asset.objectId);
  });

  it("places a named asset, and refuses an id that does not exist", async () => {
    const sessionId = await visualLesson("human heart");
    const named = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "heart-3d" });
    expect(named.status).toBe(201);
    expect(named.body.asset.kind).toBe("model3d");

    const bogus = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "heart-photo-1998" });
    expect(bogus.status).toBe(400);
  });

  it("moves the camera and selects a part, recording each action", async () => {
    const sessionId = await visualLesson("plant cell");
    const placed = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "plant-cell-3d" });
    const objectId = placed.body.asset.objectId as string;

    const acted = await json("POST", `/api/sessions/${sessionId}/visuals/${objectId}/actions`, {
      actions: [
        { type: "HIDE_COMPONENT", payload: { componentId: "wall" } },
        { type: "SELECT_COMPONENT", payload: { componentId: "nucleus" } },
        { type: "EXPLODE_MODEL", payload: { amount: 0.6 } },
      ],
    });
    expect(acted.status).toBe(200);
    expect(acted.body.accepted).toEqual(["HIDE_COMPONENT", "SELECT_COMPONENT", "EXPLODE_MODEL"]);
    expect(acted.body.state.hidden.wall).toBe(true);
    expect(acted.body.state.exploded).toBeCloseTo(0.6, 5);
    expect(acted.body.summary).toContain("Nucleus");

    const board = await json("GET", `/api/sessions/${sessionId}/whiteboard`);
    const actions = board.body.operations.filter((entry: { type: string }) => entry.type === "visual_action");
    expect(actions).toHaveLength(3);

    const reread = await json("GET", `/api/sessions/${sessionId}/visuals/${objectId}`);
    expect(reread.body.kind).toBe("scene");
    expect(reread.body.state.selected).toBe("nucleus");
    expect(reread.body.state.hidden.wall).toBe(true);
  });

  it("refuses an unknown component with a reason, and records nothing", async () => {
    const sessionId = await visualLesson("human heart");
    const placed = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "heart-3d" });
    const objectId = placed.body.asset.objectId as string;
    const acted = await json("POST", `/api/sessions/${sessionId}/visuals/${objectId}/actions`, {
      actions: [{ type: "SELECT_COMPONENT", payload: { componentId: "spleen" } }],
    });
    expect(acted.status).toBe(422);
    expect(acted.body.rejected[0].reason).toContain("unknown component");
    const board = await json("GET", `/api/sessions/${sessionId}/whiteboard`);
    expect(board.body.operations.filter((entry: { type: string }) => entry.type === "visual_action")).toHaveLength(0);
  });

  it("refuses scene actions on a picture, which has no components", async () => {
    const sessionId = await visualLesson("plant cell");
    const placed = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "plant-cell" });
    const acted = await json("POST", `/api/sessions/${sessionId}/visuals/${placed.body.asset.objectId}/actions`, {
      actions: [{ type: "SELECT_COMPONENT", payload: { componentId: "nucleus" } }],
    });
    expect(acted.status).toBe(422);
    expect(acted.body.error.message).toContain("has no components");
  });

  it("rejects a malformed action without executing anything", async () => {
    const sessionId = await visualLesson("molecule");
    const placed = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "molecules-3d" });
    const acted = await json("POST", `/api/sessions/${sessionId}/visuals/${placed.body.asset.objectId}/actions`, {
      actions: [{ type: "RUN_ARBITRARY_JS", payload: { code: "alert(1)" } }],
    });
    expect(acted.status).toBe(422);
    expect(acted.body.accepted).toEqual([]);
  });
});

describe("the tutor's own turn", () => {
  it("places a visual while it explains, and points at a part", async () => {
    const sessionId = await visualLesson("plant cell");
    const turn = await json("POST", `/api/sessions/${sessionId}/messages`, {
      content: "explain the plant cell to me",
      inputType: "text",
    });
    expect([200, 201]).toContain(turn.status);
    const board = await json("GET", `/api/sessions/${sessionId}/whiteboard`);
    const visual = board.body.operations.find((entry: { type: string }) => entry.type === "create_visual");
    expect(visual.payload.id).toBe("plant-cell");
    expect(visual.payload.why).toBeTruthy();
  });

  it("keeps a scene the learner moved, in the log, for the next turn", async () => {
    const sessionId = await visualLesson("human heart");
    const placed = await json("POST", `/api/sessions/${sessionId}/visuals`, { id: "heart-3d" });
    const objectId = placed.body.asset.objectId as string;
    await json("POST", `/api/sessions/${sessionId}/visuals/${objectId}/actions`, {
      actions: [{ type: "HIDE_COMPONENT", payload: { componentId: "left-ventricle" } }],
    });
    await json("POST", `/api/sessions/${sessionId}/messages`, {
      content: "what happened to the heart?",
      inputType: "text",
    });
    const reread = await json("GET", `/api/sessions/${sessionId}/visuals/${objectId}`);
    expect(reread.body.state.hidden["left-ventricle"]).toBe(true);
  });
});

describe("the quality gate", () => {
  it("reports unmeasured dimensions as unmeasured", async () => {
    const report = await json("POST", "/api/visuals/quality", { subject: "plant cell" });
    expect(report.status).toBe(200);
    expect(report.body.passed).toBe(true);
    expect(report.body.unmeasured.length).toBe(10);
  });

  it("fails a visual that overlaps, clips or runs slowly", async () => {
    const report = await json("POST", "/api/visuals/quality", {
      subject: "plant cell 3D",
      blockOverlaps: 1,
      clippedShapes: 2,
      labelCollisions: 0,
      widthShare: 0.9,
      framesPerSecond: 18,
      firstFrameMs: 5000,
      piecesExpected: 1,
      piecesRendered: 1,
      relevanceFailures: 0,
      validationIssues: 0,
      interactiveByPointer: true,
      interactiveByKeyboard: true,
      smallestLabelPx: 14,
    });
    expect(report.status).toBe(422);
    expect(report.body.failures).toEqual(expect.arrayContaining(["composition", "responsiveness", "performance"]));
  });

  it("checks an asset is really about the concept", async () => {
    const wrong = await json("GET", "/api/visuals/relevance?asset=heart-anatomy&concept=the%20plant%20cell");
    expect(wrong.body.relevant).toBe(false);
    const right = await json("GET", "/api/visuals/relevance?asset=heart-anatomy&concept=human%20heart");
    expect(right.body.relevant).toBe(true);
  });
});
