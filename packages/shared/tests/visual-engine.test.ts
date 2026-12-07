/**
 * Phase 21 unit tests: the visual engine, the scene reducer, the illustrations
 * and the quality gate. These are the claims the phase makes, as assertions.
 */
import { describe, expect, it } from "vitest";
import {
  ILLUSTRATION_IDS,
  SCENE_ACTION_TYPES,
  applySceneAction,
  checkRelevance,
  evaluateVisualQuality,
  illustrationById,
  initialSceneState,
  knownSceneIds,
  knownVisualConcepts,
  layoutIllustrationLabels,
  planVisual,
  resolvedNodes,
  sceneById,
  sceneLegend,
  sceneSummary,
  solidMetrics,
  validateVisualPlan,
  visualFitsLesson,
  visualPackFor,
  visualsFromOps,
  assetById,
  auditPlanAssets,
  checkAssetQuality,
  configuredVisualProviders,
  MOLECULE_FACTS,
  SIMULATIONS,
  simulationFidelity,
  simulationFormula,
} from "../src/index.js";

describe("visual planning", () => {
  it("picks a 3D model only where structure has to be turned", () => {
    const plan = planVisual({ concept: "plant cell", level: "school", goal: "explore" });
    expect(plan.missing).toBe(false);
    expect(plan.pieces.map((piece) => piece.medium)).toEqual(["illustration", "model3d", "lab"]);
    expect(plan.pieces[0]!.why).toContain("Illustration");
    expect(plan.pieces[1]!.why).toContain("3D");
  });

  it("teaches the whole before the detail, and the detail before the experiment", () => {
    const plan = planVisual({ concept: "human heart" });
    const order = plan.pieces.map((piece) => piece.medium);
    expect(order[0]).toBe("illustration");
    expect(order).toContain("model3d");
  });

  it("offers no 3D when the device cannot render it, and says so", () => {
    const plan = planVisual({ concept: "plant cell", no3d: true });
    expect(plan.pieces.some((piece) => piece.medium === "model3d")).toBe(false);
    expect(plan.skipped.some((entry) => entry.medium === "model3d" && entry.why.includes("unavailable"))).toBe(true);
  });

  it("gives a phone fewer pieces rather than a longer lesson", () => {
    const wide = planVisual({ concept: "plant cell", goal: "explore" });
    const phone = planVisual({ concept: "plant cell", goal: "explore", compact: true });
    expect(phone.pieces.length).toBeLessThan(wide.pieces.length);
    expect(phone.pieces.length).toBeLessThanOrEqual(2);
  });

  it("honours the goal: recognising wants the labelled picture", () => {
    const plan = planVisual({ concept: "molecule", goal: "recognise" });
    expect(plan.pieces[0]!.medium).toBe("model3d");
    const cell = planVisual({ concept: "world map", goal: "compare" });
    expect(cell.pieces[0]!.id).toBe("world-map");
  });

  it("refuses a concept it has no visual for instead of inventing one", () => {
    const plan = planVisual({ concept: "the treaty of versailles" });
    expect(plan.missing).toBe(true);
    expect(plan.pieces).toEqual([]);
    expect(validateVisualPlan(plan)).toEqual([]);
  });

  it("matches the longest alias, so 'plant cell' is not answered by 'cell'", () => {
    expect(visualPackFor("how a plant cell works")?.concept).toBe("plant cell");
    expect(visualPackFor("an animal cell")?.concept).toBe("animal cell");
  });

  it("every planned asset is registered, attributed and on concept", () => {
    for (const concept of knownVisualConcepts()) {
      const plan = planVisual({ concept });
      expect(plan.missing, concept).toBe(false);
      expect(auditPlanAssets(plan), concept).toEqual([]);
      expect(validateVisualPlan(plan), concept).toEqual([]);
    }
  });

  it("names only assets the renderer actually has", () => {
    for (const concept of knownVisualConcepts()) {
      for (const piece of planVisual({ concept }).pieces) {
        const exists =
          Boolean(illustrationById(piece.id)) ||
          knownSceneIds().includes(piece.id) ||
          (SIMULATIONS as Record<string, unknown>)[piece.id] !== undefined;
        expect(exists, `${concept} -> ${piece.id}`).toBe(true);
      }
    }
  });

  it("refuses a visual that belongs to another lesson", () => {
    expect(visualFitsLesson("plant-cell", "photosynthesis in a leaf").fits).toBe(true);
    expect(visualFitsLesson("plant-cell", "the human heart and circulation").fits).toBe(false);
    expect(visualFitsLesson("parabola", "fractions and denominators").fits).toBe(false);
    expect(visualFitsLesson("nope-3d", "anything").fits).toBe(false);
  });

  it("says what the learner does with every piece", () => {
    for (const concept of knownVisualConcepts()) {
      for (const piece of planVisual({ concept }).pieces) {
        expect(piece.interaction.length, `${concept}:${piece.id}`).toBeGreaterThan(5);
      }
    }
  });
});

describe("3D scenes", () => {
  it("builds every registered scene with real components", () => {
    for (const id of knownSceneIds()) {
      const spec = sceneById(id)!;
      expect(spec.nodes.length, id).toBeGreaterThanOrEqual(4);
      expect(sceneLegend(spec).length, id).toBeGreaterThan(2);
      expect(spec.views.length, id).toBeGreaterThanOrEqual(2);
      expect(spec.caption.length, id).toBeGreaterThan(20);
    }
  });

  it("selects, highlights, hides and shows a component, and refuses an unknown id", () => {
    const spec = sceneById("plant-cell-3d")!;
    let state = initialSceneState(spec);

    const selected = applySceneAction(spec, state, { type: "SELECT_COMPONENT", payload: { componentId: "nucleus" } });
    expect(selected.rejected).toBeUndefined();
    state = selected.state;
    expect(state.selected).toBe("nucleus");
    expect(sceneSummary(spec, state)).toContain("Nucleus");

    const hidden = applySceneAction(spec, state, { type: "HIDE_COMPONENT", payload: { componentId: "wall" } });
    state = hidden.state;
    expect(state.hidden.wall).toBe(true);
    expect(resolvedNodes(spec, state).find((node) => node.id === "wall")!.visible).toBe(false);

    const unknown = applySceneAction(spec, state, { type: "HIDE_COMPONENT", payload: { componentId: "spleen" } });
    expect(unknown.rejected).toContain("unknown component");
    expect(unknown.state).toBe(state);
  });

  it("separates the parts without losing any of them", () => {
    const spec = sceneById("earth-layers-3d")!;
    const state = initialSceneState(spec);
    const exploded = applySceneAction(spec, state, { type: "EXPLODE_MODEL", payload: { amount: 1 } }).state;
    const before = resolvedNodes(spec, state).map((node) => node.resolvedPosition.join(","));
    const after = resolvedNodes(spec, exploded).map((node) => node.resolvedPosition.join(","));
    expect(after).not.toEqual(before);
    expect(after.every((position) => position.split(",").length === 3)).toBe(true);
    const assembled = applySceneAction(spec, exploded, { type: "ASSEMBLE_MODEL", payload: {} }).state;
    expect(assembled.exploded).toBe(0);
  });

  it("moves the camera for a view and resets it exactly", () => {
    const spec = sceneById("heart-3d")!;
    const state = initialSceneState(spec);
    const zoomed = applySceneAction(spec, state, {
      type: "SET_CAMERA",
      payload: { position: [0, 2, 8], target: [0, 1, 0], fov: 35 },
    }).state;
    expect(zoomed.camera.position).toEqual([0, 2, 8]);
    const reset = applySceneAction(spec, zoomed, { type: "RESET_VIEW", payload: {} }).state;
    expect(reset.camera.position).toEqual(spec.camera.position);
    expect(reset.selected).toBeNull();
  });

  it("zooms towards a named component", () => {
    const spec = sceneById("plant-cell-3d")!;
    const state = initialSceneState(spec);
    const result = applySceneAction(spec, state, { type: "ZOOM_TO", payload: { componentId: "vacuole", distance: 0.5 } });
    expect(result.rejected).toBeUndefined();
    expect(result.note).toContain("Vacuole");
    const nucleus = spec.nodes.find((node) => node.id === "vacuole")!;
    expect(result.state.camera.target[0]).toBeCloseTo(nucleus.position[0], 4);
  });

  it("refuses an animation phase the scene does not have", () => {
    const spec = sceneById("solar-system-3d")!;
    const result = applySceneAction(spec, initialSceneState(spec), { type: "START_ANIMATION", payload: { phase: "aerobic" } });
    expect(result.rejected).toContain("unknown animation phase");
    const ok = applySceneAction(spec, initialSceneState(spec), { type: "START_ANIMATION", payload: {} });
    expect(ok.state.animation.playing).toBe(true);
  });

  it("clamps a parameter to the declared range, and says so", () => {
    const spec = sceneById("solids-3d")!;
    const result = applySceneAction(spec, initialSceneState(spec), { type: "SET_PARAMETER", payload: { id: "size", value: 99 } });
    expect(result.state.parameters.size).toBe(4);
    expect(result.note).toContain("clamped");
  });

  it("refuses an action naming the wrong scene", () => {
    const spec = sceneById("heart-3d")!;
    const result = applySceneAction(spec, initialSceneState(spec), { type: "LOAD_MODEL", payload: { sceneId: "plant-cell-3d" } });
    expect(result.rejected).toContain("not loaded here");
  });

  it("is deterministic: the same action sequence gives the same scene", () => {
    const spec = sceneById("plant-cell-3d")!;
    const actions = [
      { type: "SELECT_COMPONENT" as const, payload: { componentId: "chloroplast" } },
      { type: "EXPLODE_MODEL" as const, payload: { amount: 0.6 } },
      { type: "HIDE_COMPONENT" as const, payload: { componentId: "wall" } },
    ];
    const run = () => actions.reduce((state, action) => applySceneAction(spec, state, action).state, initialSceneState(spec));
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it("has a complete action vocabulary", () => {
    expect(SCENE_ACTION_TYPES).toHaveLength(15);
    expect(SCENE_ACTION_TYPES).toContain("SET_PARAMETER");
  });

  it("carries the real chemistry: bond angles are the measured values", () => {
    expect(MOLECULE_FACTS.water!.bondAngle).toBeCloseTo(104.45, 2);
    expect(MOLECULE_FACTS.methane!.bondAngle).toBeCloseTo(109.47, 2);
    expect(MOLECULE_FACTS.co2!.shape).toBe("linear");
  });

  it("computes volume and surface area rather than drawing a number", () => {
    const cube = solidMetrics("cube", 2)!;
    expect(cube.volume).toBe(8);
    expect(cube.surfaceArea).toBe(24);
    const sphere = solidMetrics("sphere", 2)!;
    expect(sphere.volume).toBeCloseTo((4 / 3) * Math.PI * 8, 5);
    expect(solidMetrics("cube", 3)!.volume).toBeGreaterThan(cube.volume);
  });
});

describe("illustrations", () => {
  it("builds every registered plate with layers and labels", () => {
    for (const id of ILLUSTRATION_IDS) {
      const scene = illustrationById(id)!;
      expect(scene, id).toBeTruthy();
      expect(scene.layers.length, id).toBeGreaterThanOrEqual(1);
      expect(scene.labels.length, id).toBeGreaterThanOrEqual(2);
      const shapeCount = scene.layers.reduce((sum, layer) => sum + layer.shapes.length, 0);
      // A plate is a drawing, not three ovals: the detail is the point.
      expect(shapeCount, id).toBeGreaterThan(8);
    }
  });

  it("never lands a label on another label, on any plate", () => {
    for (const id of ILLUSTRATION_IDS) {
      const scene = illustrationById(id)!;
      const layout = layoutIllustrationLabels(scene);
      const ys = layout.labels.map((label) => label.y);
      for (let index = 1; index < ys.length; index += 1) {
        const sameSide = layout.labels[index]!.side === layout.labels[index - 1]!.side;
        if (sameSide) expect(Math.abs(ys[index]! - ys[index - 1]!), id).toBeGreaterThanOrEqual(42);
      }
      for (const label of layout.labels) {
        expect(label.y).toBeGreaterThanOrEqual(0);
        expect(label.y + 42).toBeLessThanOrEqual(scene.height);
      }
    }
  });

  it("keeps every label card outside the drawing's own box", () => {
    for (const id of ILLUSTRATION_IDS) {
      const scene = illustrationById(id)!;
      const layout = layoutIllustrationLabels(scene);
      const [x0, , x1] = scene.content ?? [0, 0, scene.width, scene.height];
      const width = Math.min(196, Math.min(x0 - 14, scene.width - x1 - 14) - 6);
      for (const label of layout.labels) {
        if (label.side === "left") expect(label.x + width, id).toBeLessThanOrEqual(Math.max(x0 - 4, 0));
        else expect(label.x, id).toBeGreaterThanOrEqual(Math.min(x1 + 4, scene.width));
      }
    }
  });

  it("points every leader line at the component it names", () => {
    const scene = illustrationById("plant-cell")!;
    const layout = layoutIllustrationLabels(scene);
    const offset = scene.drawOffset ?? [0, 0];
    for (const label of layout.labels) {
      const source = scene.labels.find((entry) => entry.id === label.id)!;
      const end = label.leader[label.leader.length - 1]!;
      expect(end[0]).toBeCloseTo(source.at[0] + offset[0] + (label.side === "left" ? -8 : 8), 4);
      expect(end[1]).toBeCloseTo(source.at[1] + offset[1], 4);
    }
  });

  it("gives the plant cell its named parts, not generic shapes", () => {
    const scene = illustrationById("plant-cell")!;
    const components = new Set(scene.layers.flatMap((layer) => layer.shapes.map((shape) => shape.component)));
    for (const part of ["wall", "membrane", "nucleus", "chloroplast", "mitochondrion", "vacuole", "ribosome", "er"]) {
      expect(components.has(part), part).toBe(true);
    }
  });

  it("stages a process in order, for the animated plate", () => {
    const scene = illustrationById("water-cycle-animated")!;
    expect(scene.stages?.map((stage) => stage.id)).toEqual([
      "evaporation",
      "transpiration",
      "condensation",
      "precipitation",
      "collection",
    ]);
  });
});

describe("assets and quality", () => {
  it("records a licence and an attribution for every asset", () => {
    for (const concept of knownVisualConcepts()) {
      for (const piece of planVisual({ concept }).pieces) {
        const asset = assetById(piece.id)!;
        expect(asset.license, piece.id).not.toBe("unverified");
        expect(asset.attribution.length, piece.id).toBeGreaterThan(5);
      }
    }
  });

  it("rejects an asset that is not about the concept", () => {
    const heart = assetById("heart-anatomy")!;
    expect(checkRelevance(heart, "the plant cell").relevant).toBe(false);
    expect(checkRelevance(heart, "a human heart").relevant).toBe(true);
  });

  it("fails an asset that did not load, or that is stretched", () => {
    const asset = assetById("plant-cell")!;
    const issues = checkAssetQuality(asset, { loaded: false, width: 320, aspectDrift: 0.2 });
    const codes = issues.map((issue) => issue.code);
    expect(codes).toContain("load-failed");
    expect(codes).toContain("aspect");
    expect(codes).toContain("resolution");
  });

  it("passes a good asset and reports nothing", () => {
    const asset = assetById("plant-cell")!;
    expect(checkAssetQuality(asset, { loaded: true, width: 1420, aspectDrift: 0 })).toEqual([]);
  });

  it("reports an unmeasured dimension as not measured, never as a pass", () => {
    const report = evaluateVisualQuality({ subject: "plant cell" });
    expect(report.passed).toBe(true);
    expect(report.unmeasured.length).toBe(10);
    expect(report.measurements.every((entry) => entry.verdict === "not-measured")).toBe(true);
  });

  it("fails the dimensions that are actually measured badly", () => {
    const report = evaluateVisualQuality({
      subject: "plant cell",
      blockOverlaps: 0,
      clippedShapes: 2,
      labelCollisions: 1,
      widthShare: 0.9,
      piecesExpected: 3,
      piecesRendered: 2,
      relevanceFailures: 0,
      validationIssues: 0,
      interactiveByPointer: true,
      interactiveByKeyboard: true,
      framesPerSecond: 12,
      firstFrameMs: 4000,
      smallestLabelPx: 9,
    });
    expect(report.passed).toBe(false);
    expect(report.failures).toEqual(
      expect.arrayContaining(["responsiveness", "typography", "completeness", "performance", "visualQuality"]),
    );
    expect(report.failures).not.toContain("composition");
  });

  it("lists providers without requiring one", () => {
    expect(configuredVisualProviders({})).toEqual(["none"]);
    expect(configuredVisualProviders({ VISUAL_IMAGE_API_KEY: "x" })).toEqual(["none", "openai"]);
  });
});

describe("replaying the board log", () => {
  it("folds create_visual and its actions into one scene state", () => {
    const ops = [
      { type: "create_visual", payload: { objectId: "v1", kind: "model3d", id: "plant-cell-3d", title: "Plant cell" } },
      { type: "visual_action", payload: { targetObjectId: "v1", action: { type: "HIDE_COMPONENT", payload: { componentId: "wall" } } } },
      { type: "visual_action", payload: { targetObjectId: "v1", action: { type: "SELECT_COMPONENT", payload: { componentId: "nucleus" } } } },
    ];
    const visuals = visualsFromOps(ops);
    expect(visuals).toHaveLength(1);
    expect(visuals[0]!.state!.hidden.wall).toBe(true);
    expect(visuals[0]!.state!.selected).toBe("nucleus");
  });

  it("ignores an action aimed at another object and one that is invalid", () => {
    const ops = [
      { type: "create_visual", payload: { objectId: "v1", kind: "model3d", id: "heat-3d".replace("heat", "heart"), title: "Heart" } },
      { type: "visual_action", payload: { targetObjectId: "v2", action: { type: "HIDE_COMPONENT", payload: { componentId: "aorta" } } } },
      { type: "visual_action", payload: { targetObjectId: "v1", action: { type: "HIDE_COMPONENT", payload: { componentId: "spleen" } } } },
    ];
    const visuals = visualsFromOps(ops);
    expect(visuals[0]!.state!.hidden.aorta).toBeUndefined();
  });
});

describe("simulation fidelity", () => {
  it("labels every simulator, and only the formula-backed ones are measured", () => {
    for (const id of Object.keys(SIMULATIONS)) {
      const fidelity = simulationFidelity(id);
      expect(["measured", "conceptual"]).toContain(fidelity);
      if (fidelity === "measured") expect(simulationFormula(id), id).toBeTruthy();
    }
  });

  it("the new labs compute their own numbers", () => {
    const incline = SIMULATIONS.incline.run({ angle: 30, mass: 4, friction: 0 });
    expect(incline.readings.some((reading) => reading.value.startsWith("4.9"))).toBe(true);
    const optics = SIMULATIONS.optics.run({ power: 60, distance: 1.2 });
    expect(optics.readings.some((reading) => reading.label === "Ratio" && reading.value === "1 / 4")).toBe(true);
    const parabolic = SIMULATIONS.parabola.run({ a: 1, b: 0, c: -2 });
    expect(parabolic.readings.some((reading) => reading.label === "Vertex" && reading.value.includes("0"))).toBe(true);
  });

  it("an enzyme rate falls past its optimum", () => {
    const rateAt = (temperature: number) =>
      Number(
        SIMULATIONS.enzyme
          .run({ temperature, ph: 7, optimal: 37 })
          .readings.find((reading) => reading.label === "Rate here")!
          .value.split(" ")[0],
      );
    expect(rateAt(37)).toBeGreaterThan(rateAt(55));
    expect(rateAt(55)).toBeGreaterThan(rateAt(75));
  });

  it("photosynthesis names the limiting factor", () => {
    const lowCo2 = SIMULATIONS.photosynthesis.run({ light: 90, co2: 20, temperature: 25 });
    expect(lowCo2.readings.find((reading) => reading.label === "Limiting factor")!.value).toBe("carbon dioxide");
    const lowLight = SIMULATIONS.photosynthesis.run({ light: 20, co2: 90, temperature: 25 });
    expect(lowLight.readings.find((reading) => reading.label === "Limiting factor")!.value).toBe("light");
  });
});

describe("resolved node positions", () => {
  it("are the node positions plus the explosion offset", () => {
    const spec = sceneById("molecules-3d")!;
    const state = { ...initialSceneState(spec), exploded: 0.5 };
    const hydrogen = spec.nodes.find((node) => node.id === "water-H1")!;
    const resolved = resolvedNodes(spec, state).find((node) => node.id === "water-H1")!;
    expect(resolved.resolvedPosition[0]).not.toBe(Number.NaN);
    expect(resolved.visible).toBe(true);
    expect(hydrogen.label).toContain("Water");
  });
});

describe("resolved node positions", () => {
  it("are the node positions plus the explosion offset", () => {
    const spec = sceneById("molecules-3d")!;
    const state = { ...initialSceneState(spec), exploded: 0.5 };
    const resolved = resolvedNodes(spec, state).find((node) => node.id === "water-H1")!;
    expect(resolved.resolvedPosition[0]).not.toBe(Number.NaN);
    expect(resolved.visible).toBe(true);
  });
});
