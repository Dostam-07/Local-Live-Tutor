/**
 * Replaying the board log into the visuals on it (Phase 21).
 *
 * The board is append-only, which means the current visual state is a fold over
 * its ops: place the visual, then apply each validated action in order. This is
 * pure, so the panel, the server and the tests all see the same scene.
 */
import { applySceneAction, initialSceneState, type SceneSpec, type SceneState } from "./scene.js";
import { sceneById } from "./models3d.js";

export type VisualKind = "illustration" | "model3d" | "scene3d" | "simulation" | "chart";

export interface VisualOnBoard {
  objectId: string;
  kind: VisualKind;
  /** Asset id: an illustration id, a scene id, a simulation id. */
  id: string;
  title?: string;
  caption?: string;
  why?: string;
  /** Present for a 3D visual. */
  scene?: SceneSpec;
  /** Present for a 3D visual: the folded state. */
  state?: SceneState;
}

export function visualsFromOps(
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>,
): VisualOnBoard[] {
  const visuals = new Map<string, VisualOnBoard>();
  for (const op of ops) {
    if (op.type === "create_visual") {
      const objectId = String(op.payload.objectId ?? "");
      if (!objectId) continue;
      const kind = String(op.payload.kind ?? "illustration") as VisualKind;
      const id = String(op.payload.id ?? "");
      if (!id) continue;
      const scene = sceneById(id);
      visuals.set(objectId, {
        objectId,
        kind,
        id,
        title: typeof op.payload.title === "string" ? op.payload.title : undefined,
        caption: typeof op.payload.caption === "string" ? op.payload.caption : undefined,
        why: typeof op.payload.why === "string" ? op.payload.why : undefined,
        scene,
        state: scene ? initialSceneState(scene) : undefined,
      });
    } else if (op.type === "visual_action") {
      const objectId = String(op.payload.targetObjectId ?? "");
      const visual = visuals.get(objectId);
      if (!visual?.scene || !visual.state) continue;
      const action = op.payload.action as { type?: string; payload?: Record<string, unknown> } | undefined;
      if (!action?.type) continue;
      const result = applySceneAction(visual.scene, visual.state, {
        type: action.type,
        payload: action.payload ?? {},
      } as Parameters<typeof applySceneAction>[2]);
      if (!result.rejected) visuals.set(objectId, { ...visual, state: result.state });
    }
  }
  return [...visuals.values()];
}
