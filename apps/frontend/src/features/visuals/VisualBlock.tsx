/**
 * One visual block on the board (Phase 21).
 *
 * Dispatches on the asset: a labelled plate, a 3D scene, or a lab. The block owns
 * no layout of its own - it fills the frame the op reserved, which is why a
 * visual can never drift over the chalk.
 */
import { useMemo } from "react";
import {
  FIDELITY_LABELS,
  illustrationById,
  type SceneAction,
  type SceneSpec,
  type SceneState,
  type VisualOnBoard,
  type VisualFidelity,
} from "@local-live-tutor/shared";

import { IllustrationPlate } from "./IllustrationPlate";
import { Model3DViewer, type ViewerPerformance } from "./Model3DViewer";

export type { ViewerPerformance };
import { SimulationLab } from "./SimulationLab";

export function VisualBlock({
  visual,
  state,
  onAction,
  onPerformance,
  asked,
}: {
  visual: VisualOnBoard;
  /** The live scene state (folded from the board log plus local interaction). */
  state?: SceneState;
  onAction?: (action: SceneAction) => void;
  onPerformance?: (facts: ViewerPerformance) => void;
  asked?: string;
}) {
  const illustration = useMemo(
    () => (visual.kind === "illustration" ? illustrationById(visual.id) : undefined),
    [visual.kind, visual.id],
  );
  const fallbackScene = useMemo(() => visual.scene ?? undefined, [visual.scene]);

  if (visual.kind === "illustration" && illustration) {
    return (
      <IllustrationPlate
        scene={illustration}
        fidelity={fidelityOfVisual(visual)}
        compact={false}
      />
    );
  }

  if ((visual.kind === "model3d" || visual.kind === "scene3d") && fallbackScene && state) {
    return (
      <Model3DViewer
        spec={fallbackScene}
        state={state}
        onAction={onAction}
        onPerformance={onPerformance}
        fallback={fallbackScene.fallbackIllustration ? <FallbackPlate id={fallbackScene.fallbackIllustration} /> : null}
      />
    );
  }

  if (visual.kind === "simulation" || visual.kind === "chart") {
    return <SimulationLab id={visual.id} />;
  }

  return (
    <div className="rounded-lg border border-amber-300/40 bg-amber-400/10 p-3 text-xs text-ink">
      <p className="font-semibold">{asked ?? "This visual is not available."}</p>
      <p className="mt-1 text-ink-soft">
        The asset "{visual.id}" is not in the visual library, so nothing was drawn rather than showing a placeholder.
      </p>
    </div>
  );
}

function FallbackPlate({ id }: { id: string }) {
  const scene = illustrationById(id);
  if (!scene) return null;
  return <IllustrationPlate scene={scene} compact />;
}

const FIDELITY_BY_KIND: Record<string, VisualFidelity> = {
  illustration: "schematic",
  model3d: "model",
  scene3d: "model",
  simulation: "measured",
  chart: "measured",
};

export function fidelityOfVisual(visual: VisualOnBoard): VisualFidelity {
  return (visual.scene?.fidelity as VisualFidelity | undefined) ?? FIDELITY_BY_KIND[visual.kind] ?? "schematic";
}

export function visualCaption(visual: VisualOnBoard): string {
  const scene: SceneSpec | undefined = visual.scene;
  return scene?.caption ?? `${FIDELITY_LABELS[fidelityOfVisual(visual)]}`;
}
