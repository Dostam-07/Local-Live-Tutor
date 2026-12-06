/**
 * The visuals on the board (Phase 21).
 *
 * Anchored to the frame each `create_visual` op reserved, exactly like the
 * environment and interactive panels, so the visual is part of the teaching
 * document: it scrolls with the lesson and can never cover the chalk.
 *
 * A scene action taken here is applied locally at once and recorded on the board
 * log through the server, so the tutor reads the same state in its next turn and
 * a reload shows the same view.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "tldraw";
import {
  applySceneAction,
  visualsFromOps,
  type SceneAction,
  type SceneState,
} from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { useBoardAnchors } from "../whiteboard/useBoardAnchors";
import { VisualBlock, type ViewerPerformance } from "./VisualBlock";


export function VisualPanel({
  sessionId,
  editor,
  ops,
  onPerformance,
}: {
  sessionId: string;
  editor: Editor | null;
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>;
  onPerformance?: (objectId: string, facts: ViewerPerformance) => void;
}) {
  const visuals = useMemo(() => visualsFromOps(ops), [ops]);
  const anchors = useBoardAnchors(editor, visuals.map((visual) => visual.objectId));
  const [local, setLocal] = useState<Record<string, SceneState>>({});
  const [error, setError] = useState<string | null>(null);
  const lastSynced = useRef<Record<string, number>>({});

  // A newer state from the log wins unless the learner has moved ahead of it.
  useEffect(() => {
    setLocal((current) => {
      const next: Record<string, SceneState> = {};
      for (const visual of visuals) {
        if (!visual.state) continue;
        const mine = current[visual.objectId];
        next[visual.objectId] = mine && mine.version >= visual.state.version ? mine : visual.state;
      }
      return next;
    });
  }, [visuals]);

  if (visuals.length === 0) return null;

  const act = (objectId: string, action: SceneAction) => {
    const visual = visuals.find((entry) => entry.objectId === objectId);
    if (!visual?.scene) return;
    const current = local[objectId] ?? visual.state;
    if (!current) return;
    const result = applySceneAction(visual.scene, current, action);
    if (result.rejected) {
      setError(result.rejected);
      return;
    }
    setError(null);
    setLocal((state) => ({ ...state, [objectId]: result.state }));
    // Record it, so the tutor sees the same scene and a reload keeps the view.
    const now = Date.now();
    if (now - (lastSynced.current[objectId] ?? 0) < 120) {
      lastSynced.current[objectId] = now;
      return;
    }
    lastSynced.current[objectId] = now;
    void api
      .visualSceneAction(sessionId, objectId, action)
      .catch((problem: unknown) => {
        setError(problem instanceof Error ? problem.message : "The action could not be recorded.");
      });
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {visuals.map((visual) => {
        const anchor = anchors[visual.objectId];
        if (!anchor) return null;
        return (
          <div
            key={visual.objectId}
            data-testid="visual-object"
            data-object-id={visual.objectId}
            data-visual-kind={visual.kind}
            data-visual-id={visual.id}
            style={{
              position: "fixed",
              left: anchor.left,
              top: anchor.top,
              width: anchor.width,
              minHeight: Math.max(160, anchor.height),
            }}
            className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-white/12 bg-[#0d1319]/95 p-2 shadow-xl backdrop-blur-sm"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-ink">{visual.title ?? visual.id}</h3>
              <span className="shrink-0 rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                {visual.kind === "model3d" || visual.kind === "scene3d" ? "3D" : visual.kind}
              </span>
            </div>
            {visual.why ? <p className="text-[10px] leading-snug text-ink-soft">{visual.why}</p> : null}
            <div className="min-h-0 flex-1" style={{ height: Math.max(180, anchor.height - 64) }}>
              <VisualBlock
                visual={visual}
                state={local[visual.objectId] ?? visual.state}
                onAction={(action) => act(visual.objectId, action)}
                onPerformance={(facts) => onPerformance?.(visual.objectId, facts)}
              />
            </div>
            {error ? (
              <p role="status" className="rounded bg-red-900/70 px-2 py-1 text-[10px] text-white">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
