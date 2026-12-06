/**
 * Living lesson environments (Phase 17).
 *
 * A map, a cell and a timeline the lesson grows: the tutor places the frame and
 * adds one entry at a time, and this panel replays the board log into the same
 * picture for the student. The markers are schematic and the caption says so.
 */
import type { Editor } from "tldraw";
import {
  environmentFromOps,
  type Environment,
} from "@local-live-tutor/shared";

import { useBoardAnchors } from "./useBoardAnchors";

export function EnvironmentPanel({
  editor,
  ops,
}: {
  /** The board editor, so the panel can follow its block while scrolling. */
  editor: Editor | null;
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>;
}) {
  const environments = environmentFromOps(ops);
  const anchors = useBoardAnchors(
    editor,
    environments.map((entry) => entry.objectId),
  );
  if (environments.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {environments.map(({ objectId, environment }) => {
        const anchor = anchors[objectId];
        if (!anchor) return null;
        return (
          <figure
            key={objectId}
            data-testid="environment-panel"
            data-object-id={objectId}
            style={{
              position: "fixed",
              left: anchor.left,
              top: anchor.top,
              width: anchor.width,
              height: anchor.height,
            }}
            className="pointer-events-auto flex flex-col rounded-lg bg-black/55 p-2 text-[#f0ead9]"
          >
            <figcaption className="shrink-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[#F5B731]">
                {environment.kind}
              </p>
              <p className="text-sm font-semibold text-[#f8fafc]">{environment.title}</p>
            </figcaption>
            {/* The diagram fills its block. The SVG keeps its own viewBox and
                `preserveAspectRatio`, so the whole drawing is always visible:
                the box letterboxes instead of cropping anything. */}
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-visible">
              {environment.kind === "timeline" ? (
                <Timeline environment={environment} />
              ) : (
                <Diagram environment={environment} />
              )}
            </div>
            <p className="mt-1 line-clamp-2 shrink-0 text-[10px] leading-snug text-[#a8a29a]">
              {environment.caption}
            </p>
          </figure>
        );
      })}
    </div>
  );
}

function Diagram({ environment }: { environment: Environment }) {
  const entries = environment.entries;
  if (entries.length === 0) {
    return <p className="mt-1 text-[11px] text-[#cfc6b8]">Nothing placed yet.</p>;
  }
  const cell = environment.kind === "cell";
  return (
    <svg
      viewBox="0 0 300 160"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`${environment.kind}: ${entries.map((entry) => entry.label).join(", ")}`}
      className="mt-1 block h-full max-h-full w-full rounded-lg bg-black/30"
    >
      {cell ? (
        <>
          <ellipse cx="150" cy="80" rx="132" ry="72" fill="rgba(120,200,160,0.08)" stroke="rgba(255,255,255,0.25)" />
          <circle cx="150" cy="72" r="20" fill="none" stroke="rgba(245,183,49,0.5)" strokeWidth="1.5" />
        </>
      ) : (
        <g stroke="rgba(255,255,255,0.12)">
          {[1, 2, 3, 4].map((index) => (
            <line key={`h${index}`} x1="10" x2="290" y1={index * 32} y2={index * 32} />
          ))}
          {[1, 2, 3, 4, 5].map((index) => (
            <line key={`v${index}`} y1="8" y2="152" x1={index * 50} x2={index * 50} />
          ))}
        </g>
      )}
      {entries.map((entry) => {
        const x = 12 + (entry.x ?? 0.5) * 276;
        const y = 10 + (entry.y ?? 0.5) * 140;
        return (
          <g key={entry.id}>
            <circle cx={x} cy={y} r="3" fill="#8be9c0" />
            <text
              x={x > 180 ? x - 5 : x + 5}
              y={y + 3}
              textAnchor={x > 180 ? "end" : "start"}
              fill="#e7e2d6"
              fontSize="8"
            >
              {entry.label.slice(0, 26)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Timeline({ environment }: { environment: Environment }) {
  const entries = environment.entries;
  if (entries.length === 0) {
    return <p className="mt-1 text-[11px] text-[#cfc6b8]">No events yet.</p>;
  }
  return (
    <ol className="mt-1 space-y-1 border-l border-white/20 pl-2">
      {entries.map((entry) => (
        <li key={entry.id} className="text-[11px] leading-snug text-[#e7e2d6]">
          <span className="font-semibold text-[#F5B731]">{entry.at}</span>{" "}
          <span>{entry.label}</span>
          {entry.detail ? <span className="text-[#a8a29a]"> - {entry.detail}</span> : null}
        </li>
      ))}
    </ol>
  );
}
