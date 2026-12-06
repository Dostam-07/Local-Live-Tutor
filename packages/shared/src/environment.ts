/**
 * Living lesson environments (Phase 17).
 *
 * A map, a cell and a timeline are not pictures: they are the same board object
 * growing as the lesson goes. The tutor adds a place, an organelle or an event,
 * and it stays where the learner can point at it.
 *
 * Honesty note: the "map" is a schematic grid with placed markers, not a real
 * projection. Coordinates are normalized 0..1 within the drawn frame, and the
 * summary says so.
 */
export const ENVIRONMENT_KINDS = ["map", "cell", "timeline"] as const;
export type EnvironmentKind = (typeof ENVIRONMENT_KINDS)[number];

export interface EnvironmentEntry {
  id: string;
  label: string;
  detail?: string;
  /** Normalized position inside the frame (map and cell). */
  x?: number;
  y?: number;
  /** Order or date label (timeline). */
  at?: string;
}

export interface Environment {
  kind: EnvironmentKind;
  title: string;
  /** Frame caption, so a viewer knows what the diagram is and is not. */
  caption: string;
  entries: EnvironmentEntry[];
}

const ORGANELLES: Array<Omit<EnvironmentEntry, "id">> = [
  { label: "cell membrane", detail: "controls what enters and leaves", x: 0.5, y: 0.06 },
  { label: "cytoplasm", detail: "where the reactions happen", x: 0.28, y: 0.44 },
  { label: "nucleus", detail: "holds the DNA instructions", x: 0.5, y: 0.42 },
  { label: "mitochondrion", detail: "releases energy from glucose", x: 0.74, y: 0.34 },
  { label: "chloroplast", detail: "captures light for photosynthesis", x: 0.24, y: 0.68 },
  { label: "vacuole", detail: "stores water and solutes", x: 0.68, y: 0.68 },
  { label: "ribosome", detail: "builds proteins", x: 0.44, y: 0.72 },
  { label: "cell wall", detail: "supports a plant cell", x: 0.5, y: 0.94 },
];

/** A plant cell schematic: real organelles, positioned, with their roles. */
export function cellEnvironment(title = "Plant cell"): Environment {
  return {
    kind: "cell",
    title,
    caption: "schematic cell: organelle positions are illustrative, not to scale",
    entries: ORGANELLES.map((organelle, index) => ({
      ...organelle,
      id: `cell-${index}`,
    })),
  };
}

export interface MapPlaceInput {
  name: string;
  detail?: string;
  /** 0..1 across, 0..1 down. */
  x: number;
  y: number;
}

/** A schematic map: placed, labelled markers on a grid. */
export function mapEnvironment(title: string, places: MapPlaceInput[]): Environment {
  const capped = places.slice(0, 12);
  return {
    kind: "map",
    title,
    caption: "schematic map: markers are placed by hand, not by a projection",
    entries: capped.map((place, index) => ({
      id: `place-${index}`,
      label: place.name.trim().slice(0, 60),
      detail: place.detail?.trim().slice(0, 120),
      x: Math.max(0, Math.min(1, place.x)),
      y: Math.max(0, Math.min(1, place.y)),
    })),
  };
}

/**
 * Sort events by their date label where one is parseable, and keep the given
 * order otherwise. Ordering is the whole point of a timeline, so it is done in
 * code rather than trusted to the order the model wrote.
 */
export function orderTimeline(
  events: Array<{ label: string; detail?: string; at: string }>,
): Array<{ label: string; detail?: string; at: string }> {
  const parse = (value: string): number => {
    const timestamp = Date.parse(value);
    if (!Number.isNaN(timestamp)) return timestamp;
    const year = /(-?\d{3,4})/.exec(value);
    return year ? Number(year[1]) * 365 * 24 * 60 * 60 * 1000 : Number.POSITIVE_INFINITY;
  };
  return [...events].sort((a, b) => parse(a.at) - parse(b.at));
}

export function timelineEnvironment(
  title: string,
  events: Array<{ label: string; detail?: string; at: string }>,
): Environment {
  const ordered = orderTimeline(events).slice(0, 9);
  return {
    kind: "timeline",
    title,
    caption: "timeline: ordered by date where a date can be read",
    entries: ordered.map((event, index) => ({
      id: `event-${index}`,
      label: event.label.trim().slice(0, 80),
      detail: event.detail?.trim().slice(0, 120),
      at: event.at.trim().slice(0, 40),
    })),
  };
}

/** Add one entry, keeping the environment's own ordering rules. */
export function addEnvironmentEntry(
  environment: Environment,
  entry: Omit<EnvironmentEntry, "id">,
): Environment {
  const next: EnvironmentEntry = {
    ...entry,
    id: `${environment.kind}-${Date.now()}-${environment.entries.length}`,
    label: entry.label.trim().slice(0, 80),
    detail: entry.detail?.trim().slice(0, 120),
  };
  const entries =
    environment.kind === "timeline"
      ? orderTimeline([...environment.entries, next] as Array<{
          label: string;
          detail?: string;
          at: string;
        }>).map((event, index) => ({ ...event, id: `event-${index}` }))
      : [...environment.entries, next];
  return { ...environment, entries: entries.slice(0, 14) };
}

/** One line the tutor can read back, and the plan view can show. */
export function environmentSummary(environment: Environment): string {
  const labels = environment.entries.map((entry) => entry.label);
  if (environment.kind === "timeline") {
    return `${environment.title}: ${environment.entries
      .map((entry) => `${entry.at} ${entry.label}`)
      .join("; ")}`;
  }
  return `${environment.title} with ${labels.length} marker${
    labels.length === 1 ? "" : "s"
  }: ${labels.slice(0, 6).join(", ")}`;
}

/** A briefing line for the model: the environment is data, not prose. */
export function renderEnvironmentBriefing(environment: Environment): string {
  return [
    `LIVING ENVIRONMENT (${environment.kind}): ${environment.title}.`,
    `- ${environmentSummary(environment)}`,
    `- ${environment.caption}.`,
    "- Add to it with one entry at a time and point at the entry you mean by name; do not redraw the whole environment.",
  ].join("\n");
}

/** Validate a stored/LLM-supplied environment; unknown kinds are refused. */
export function normalizeEnvironment(input: unknown): Environment | undefined {
  if (!input || typeof input !== "object") return undefined;
  const candidate = input as Partial<Environment>;
  if (!candidate.kind || !ENVIRONMENT_KINDS.includes(candidate.kind)) return undefined;
  if (!Array.isArray(candidate.entries)) return undefined;
  const entries = candidate.entries
    .filter((entry): entry is EnvironmentEntry => Boolean(entry) && typeof entry.label === "string")
    .slice(0, 14)
    .map((entry, index) => ({
      id: entry.id || `${candidate.kind}-${index}`,
      label: entry.label.slice(0, 80),
      detail: entry.detail?.slice(0, 120),
      x: typeof entry.x === "number" ? Math.max(0, Math.min(1, entry.x)) : undefined,
      y: typeof entry.y === "number" ? Math.max(0, Math.min(1, entry.y)) : undefined,
      at: entry.at?.slice(0, 40),
    }));
  // A timeline is ordered by date in code, even when it arrives from a stored
  // board op: order is the whole point of the object.
  const ordered =
    candidate.kind === "timeline"
      ? orderTimeline(entries as Array<{ label: string; detail?: string; at: string }>).map(
          (event, index) => ({
            ...event,
            id:
              (event as unknown as { id?: string }).id ??
              `event-${index}`,
            at: event.at,
          }),
        )
      : entries;
  return {
    kind: candidate.kind,
    title: String(candidate.title ?? "Environment").slice(0, 80),
    caption: String(candidate.caption ?? "schematic"),
    entries: ordered,
  };
}

/**
 * Replay the board log into the environments currently on the board. Pure, so
 * the panel and the tests build the same view the server has.
 */
export function environmentFromOps(
  ops: ReadonlyArray<{ type: string; payload: Record<string, unknown> }>,
): Array<{ objectId: string; environment: Environment }> {
  const objects = new Map<string, Environment>();
  for (const op of ops) {
    if (op.type === "create_environment") {
      const objectId = String(op.payload.objectId ?? "");
      if (!objectId) continue;
      const environment = normalizeEnvironment({
        kind: op.payload.kind,
        title: op.payload.title,
        caption: op.payload.caption,
        entries: Array.isArray(op.payload.entries) ? op.payload.entries : [],
      });
      if (environment) objects.set(objectId, environment);
    } else if (op.type === "environment_entry") {
      const objectId = String(op.payload.targetObjectId ?? "");
      const current = objects.get(objectId);
      if (!current) continue;
      objects.set(
        objectId,
        addEnvironmentEntry(current, {
          label: String(op.payload.label ?? ""),
          detail: typeof op.payload.detail === "string" ? op.payload.detail : undefined,
          x: typeof op.payload.x === "number" ? op.payload.x : undefined,
          y: typeof op.payload.y === "number" ? op.payload.y : undefined,
          at: typeof op.payload.at === "string" ? op.payload.at : undefined,
        }),
      );
    }
  }
  return [...objects.entries()].map(([objectId, environment]) => ({
    objectId,
    environment,
  }));
}
