/**
 * Interactive board objects (Phase 13).
 *
 * The tutor can place an object the student is meant to change; this panel is
 * where they change it. Values go to the server, which recomputes them and
 * appends a normal board op, so the tutor reads the change in its next turn and
 * the board log stays append-only.
 */
import { useEffect, useState } from "react";
import type { Editor } from "tldraw";
import {
  INTERACTIVE_CONTROLS,
  INTERACTIVE_LABELS,
  computedReadout,
  interactiveObjectsFromOps,
  type InteractiveSpec,
} from "@local-live-tutor/shared";

import { api } from "../../lib/api";
import { useBoardAnchors } from "./useBoardAnchors";

export function InteractiveBoardPanel({
  sessionId,
  editor,
  ops,
}: {
  sessionId: string;
  /** The board editor, so the controls sit inside their own block. */
  editor: Editor | null;
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>;
}) {
  const objects = interactiveObjectsFromOps(ops);
  const anchors = useBoardAnchors(
    editor,
    objects.map((entry) => entry.objectId),
  );
  const [specs, setSpecs] = useState<Record<string, InteractiveSpec>>({});
  const [error, setError] = useState<string | null>(null);

  // Keep local state in step with the board log (a tutor turn may replace an
  // object), without fighting an optimistic update the student just made.
  useEffect(() => {
    setSpecs((current) => {
      const next: Record<string, InteractiveSpec> = {};
      for (const object of objects) {
        next[object.objectId] = current[object.objectId] ?? object.spec;
        // A newer spec from the log wins when its values actually differ.
        if (JSON.stringify(current[object.objectId]?.params) !== JSON.stringify(object.spec.params)) {
          next[object.objectId] = object.spec;
        }
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(objects.map((o) => [o.objectId, o.spec.params]))]);

  if (objects.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {objects.map(({ objectId }) => {
        const spec = specs[objectId];
        const anchor = anchors[objectId];
        if (!spec || !anchor) return null;
        return (
          <div
            key={objectId}
            data-testid="interactive-object"
            style={{
              position: "fixed",
              left: anchor.left,
              top: anchor.top,
              width: anchor.width,
              maxHeight: Math.max(180, anchor.height),
            }}
            className="pointer-events-auto overflow-auto rounded-lg bg-black/55 p-3 text-[#f0ead9]"
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#F5B731]">
              {INTERACTIVE_LABELS[spec.kind]}
            </p>
            {spec.title ? (
              <p className="text-sm font-semibold text-[#F8FAFC]">{spec.title}</p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {computedReadout(spec).map((entry) => (
                <span key={entry.label} className="text-[11px] text-[#cbd5e1]">
                  {entry.label}:{" "}
                  <span className="font-semibold text-[#F8FAFC]">{entry.value}</span>
                </span>
              ))}
            </div>
            <div className="mt-2 space-y-1.5">
              {INTERACTIVE_CONTROLS[spec.kind]
                .filter((control) =>
                  // A series switch is a toggle, not a slider.
                  control.property === "series" ? true : control.max - control.min > 1,
                )
                .map((control) => (
                  <label key={control.property} className="block text-[11px] text-[#cbd5e1]">
                    <span className="flex items-center justify-between">
                      <span>{control.label}</span>
                      <span className="font-semibold text-[#F8FAFC]">
                        {spec.params[control.property]}
                        {control.unit ? ` ${control.unit}` : ""}
                      </span>
                    </span>
                    <input
                      type="range"
                      aria-label={`${INTERACTIVE_LABELS[spec.kind]} ${control.label}`}
                      min={control.min}
                      max={control.max}
                      step={control.step}
                      value={spec.params[control.property] ?? control.min}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        // Optimistic: the server is authoritative and its reply
                        // replaces this if it clamps or refuses.
                        setSpecs((current) => ({
                          ...current,
                          [objectId]: {
                            ...spec,
                            params: { ...spec.params, [control.property]: value },
                          },
                        }));
                        setError(null);
                        void api
                          .interactWithBoard(sessionId, {
                            objectId,
                            property: control.property,
                            value,
                          })
                          .then((result) => {
                            setSpecs((current) => ({
                              ...current,
                              [objectId]: result.spec,
                            }));
                          })
                          .catch((err: unknown) => {
                            setError(
                              err instanceof Error ? err.message : "That change was refused.",
                            );
                            // Put the value back to what the server kept.
                            setSpecs((current) => ({
                              ...current,
                              [objectId]: spec,
                            }));
                          });
                      }}
                      className="mt-0.5 w-full accent-[#F5B731]"
                    />
                  </label>
                ))}
              {spec.kind === "circuit" ? (
                <button
                  type="button"
                  onClick={() => {
                    const value = spec.params.series ? 0 : 1;
                    setError(null);
                    void api
                      .interactWithBoard(sessionId, {
                        objectId,
                        property: "series",
                        value,
                      })
                      .then((result) =>
                        setSpecs((current) => ({ ...current, [objectId]: result.spec })),
                      )
                      .catch((err: unknown) =>
                        setError(err instanceof Error ? err.message : "That change was refused."),
                      );
                  }}
                  className="rounded-md border border-white/20 px-2 py-0.5 text-[11px] font-semibold text-[#f0ead9]"
                >
                  Switch to {spec.params.series ? "parallel" : "series"}
                </button>
              ) : null}
            </div>
            {error ? (
              <p role="status" className="mt-1 text-[11px] text-amber-200">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
