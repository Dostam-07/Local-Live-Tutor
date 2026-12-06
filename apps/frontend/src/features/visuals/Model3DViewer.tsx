/**
 * The 3D viewer (Phase 21).
 *
 * A real canvas, a real camera, real geometry. The learner can turn it, zoom,
 * pan, hide a part, separate the parts and reset; the tutor can do the same
 * through validated actions, and a learner's own interaction is never overridden
 * by a stale one.
 *
 * If the device has no WebGL the block says so and shows the illustration the
 * scene declares as its fallback, rather than an empty hole.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FIDELITY_LABELS,
  SCENE_ACTION_TYPES,
  sceneLegend,
  type SceneAction,
  type SceneSpec,
  type SceneState,
  type Vec3,
} from "@local-live-tutor/shared";

import { SceneRenderer, webglAvailable } from "./sceneRenderer";

export interface ViewerPerformance {
  framesPerSecond: number;
  firstFrameMs: number;
  triangles: number;
  drawCalls: number;
}

export function Model3DViewer({
  spec,
  state,
  onAction,
  onPerformance,
  fallback,
  compact = false,
}: {
  spec: SceneSpec;
  state: SceneState;
  /** Applied locally and (when the server is involved) recorded on the log. */
  onAction?: (action: SceneAction) => void;
  onPerformance?: (facts: ViewerPerformance) => void;
  fallback?: React.ReactNode;
  compact?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const [supported] = useState(() => webglAvailable());
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const legend = useMemo(() => sceneLegend(spec), [spec]);

  useEffect(() => {
    if (!supported || !containerRef.current) return;
    const renderer = new SceneRenderer(containerRef.current, spec, {
      onPick: (componentId) => onAction?.({ type: "SELECT_COMPONENT", payload: { componentId } }),
      onPerformance: (facts) => onPerformance?.(facts),
    });
    rendererRef.current = renderer;
    renderer.apply(state);
    setReady(true);
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
    // The scene is fixed for the life of this viewer; state changes are applied
    // in the effect below, which is what keeps this cheap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.id, supported]);

  useEffect(() => {
    if (!rendererRef.current || !ready) return;
    try {
      rendererRef.current.apply(state);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "The 3D view could not update.");
    }
  }, [state, ready]);

  const goToView = useCallback(
    (viewId: string) => {
      const view = spec.views.find((entry) => entry.id === viewId);
      if (!view) return;
      onAction?.({
        type: "SET_CAMERA",
        payload: { position: view.position as Vec3, target: view.target as Vec3, fov: spec.camera.fov },
      });
      // A view may also bring a set of parts back into sight.
      if (view.visible) {
        for (const entry of legend) {
          const shouldShow = view.visible.includes(entry.id);
          onAction?.({
            type: shouldShow ? "SHOW_COMPONENT" : "HIDE_COMPONENT",
            payload: { componentId: entry.id },
          });
        }
      }
    },
    [legend, onAction, spec.camera.fov, spec.views],
  );

  if (!supported) {
    return (
      <div className="flex h-full min-h-0 flex-col gap-2" data-testid="visual-3d-fallback">
        <p className="rounded-lg border border-amber-300/40 bg-amber-400/10 p-2 text-xs text-ink">
          This device has no WebGL, so the 3D view cannot run here. Showing the labelled drawing instead.
        </p>
        <div className="min-h-0 flex-1">{fallback}</div>
      </div>
    );
  }

  const selectedLabel = state.selected
    ? spec.nodes.find((node) => node.id === state.selected)?.label ?? state.selected
    : null;

  return (
    <div className="flex h-full min-h-[260px] flex-col gap-1.5" data-testid="visual-3d-viewer">
      <div className="relative min-h-[200px] flex-1 overflow-hidden rounded-xl bg-[#070d12]">
        <div ref={containerRef} className="absolute inset-0" data-testid="visual-3d-canvas" />
        {!ready ? (
          <div className="absolute inset-0 grid place-items-center text-xs text-ink-soft">Building the model…</div>
        ) : null}
        {failure ? (
          <p role="status" className="absolute inset-x-2 bottom-2 rounded-md bg-red-900/80 p-2 text-[11px] text-white">
            {failure}
          </p>
        ) : null}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
          <span className="rounded-md bg-black/55 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#cfe3f0]">
            drag to turn · pinch or scroll to zoom · two fingers to pan
          </span>
          {selectedLabel ? (
            <span className="rounded-md bg-[#7ee0b8] px-2 py-1 text-[10px] font-bold text-[#062018]" data-testid="visual-3d-selected">
              {selectedLabel}
            </span>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {spec.views.map((view) => (
          <button
            key={view.id}
            type="button"
            onClick={() => goToView(view.id)}
            data-testid="visual-3d-view"
            className="rounded-md bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#d7d3ca] transition-colors hover:bg-white/18 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F5B731]"
          >
            {view.label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-white/15" aria-hidden />
        <button
          type="button"
          onClick={() =>
            onAction?.(
              state.exploded > 0
                ? { type: "ASSEMBLE_MODEL", payload: {} }
                : { type: "EXPLODE_MODEL", payload: { amount: 0.75 } },
            )
          }
          className="rounded-md bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#d7d3ca] hover:bg-white/18"
          aria-pressed={state.exploded > 0}
        >
          {state.exploded > 0 ? "Reassemble" : "Separate parts"}
        </button>
        <button
          type="button"
          onClick={() =>
            onAction?.({ type: state.animation.playing ? "PAUSE_ANIMATION" : "START_ANIMATION", payload: {} })
          }
          className="rounded-md bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#d7d3ca] hover:bg-white/18"
          aria-pressed={state.animation.playing}
        >
          {state.animation.playing ? "Pause" : "Animate"}
        </button>
        <button
          type="button"
          onClick={() => onAction?.({ type: "RESET_VIEW", payload: {} })}
          className="rounded-md bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#d7d3ca] hover:bg-white/18"
        >
          Reset view
        </button>
        <button
          type="button"
          onClick={() => setHiddenOpen((open) => !open)}
          aria-expanded={hiddenOpen}
          className="rounded-md bg-white/8 px-2 py-1 text-[11px] font-semibold text-[#d7d3ca] hover:bg-white/18"
        >
          Parts
        </button>
      </div>

      {hiddenOpen ? (
        <ul className="grid max-h-24 shrink-0 grid-cols-2 gap-1 overflow-y-auto rounded-lg bg-black/40 p-1.5" data-testid="visual-3d-parts">
          {legend.map((entry) => {
            const hidden = state.hidden[entry.id] === true;
            const active = state.selected === entry.id || state.highlighted === entry.id;
            return (
              <li key={entry.id} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onAction?.({
                      type: hidden ? "SHOW_COMPONENT" : "HIDE_COMPONENT",
                      payload: { componentId: entry.id },
                    })
                  }
                  aria-label={`${hidden ? "Show" : "Hide"} ${entry.label}`}
                  className="rounded border border-white/15 px-1 text-[10px] text-ink-soft hover:text-ink"
                >
                  {hidden ? "+" : "−"}
                </button>
                <button
                  type="button"
                  onClick={() => onAction?.({ type: "SELECT_COMPONENT", payload: { componentId: entry.id } })}
                  className={`truncate rounded px-1 py-0.5 text-left text-[11px] ${
                    active ? "bg-[#7ee0b8]/25 text-[#b8f2dc]" : "text-[#d7d3ca] hover:bg-white/10"
                  }`}
                  title={entry.detail}
                >
                  {entry.label}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {state.selected ? (
        <p className="rounded-md bg-black/30 p-1.5 text-[11px] leading-snug text-[#d7d3ca]" data-testid="visual-3d-detail">
          <span className="font-semibold text-[#F5B731]">
            {spec.nodes.find((node) => node.id === state.selected)?.label ?? state.selected}
          </span>
          {state.annotations[state.selected] ? ` - ${state.annotations[state.selected]}` : null}
          {" - "}
          {spec.nodes.find((node) => node.id === state.selected)?.detail ?? "no note for this part"}
        </p>
      ) : null}

      {!compact ? (
        <p className="text-[11px] leading-snug text-ink-soft">
          {spec.caption} - {FIDELITY_LABELS[spec.fidelity]}
        </p>
      ) : null}
    </div>
  );
}

/** The full action vocabulary, exported so the panel and the tests share it. */
export const VIEWER_ACTION_TYPES = SCENE_ACTION_TYPES;
