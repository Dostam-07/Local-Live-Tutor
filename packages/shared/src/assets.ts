/**
 * Asset pipeline and the visual quality gate (Phase 21).
 *
 * Three jobs:
 *  1. say where every visual came from and under what licence (attribution is
 *     data, not a footnote someone forgot);
 *  2. refuse an asset that does not match the concept it is meant to teach -
 *     the "generic stock illustration" failure, as a check;
 *  3. score a rendered visual on the ten quality dimensions the brief lists,
 *     using MEASURED inputs only. A dimension nobody measured reports
 *     "not measured", never "pass". That distinction is the whole point: a
 *     visual is not finished because it rendered.
 */
import { VISUAL_MEDIA, VISUAL_PACKS, type VisualMedium, type VisualPlan } from "./visual.js";

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

export const ASSET_LICENSES = [
  "original:deterministic",
  "original:generated",
  "cc0",
  "cc-by",
  "cc-by-sa",
  "oglam",
  "learner-upload",
  "unverified",
] as const;
export type AssetLicense = (typeof ASSET_LICENSES)[number];

export const LICENSE_LABELS: Record<AssetLicense, string> = {
  "original:deterministic": "Drawn by this project's own grammar (original work)",
  "original:generated": "Generated for this lesson (original work)",
  cc0: "Public domain (CC0)",
  "cc-by": "CC BY: attribution required",
  "cc-by-sa": "CC BY-SA: attribution and share-alike",
  oglam: "Open Government Licence: attribution required",
  "learner-upload": "Uploaded by the learner for this lesson",
  unverified: "Licence not established: do not publish",
};

export interface AssetRecord {
  id: string;
  kind: "illustration" | "photo" | "model" | "upload" | "chart";
  title: string;
  subject: string;
  /** Concepts this asset is actually about. Used for the relevance gate. */
  concepts: string[];
  license: AssetLicense;
  attribution: string;
  /** Where it comes from: a library name, a URL, or a provider id. */
  source: string;
  /** Pixel size, when it is a raster asset. */
  width?: number;
  height?: number;
  format?: "svg" | "png" | "jpg" | "webp" | "glb" | "gltf" | "procedural";
  /** Rendered at this project's build time, so it can be served offline. */
  local?: boolean;
}

/**
 * The registry. Procedural assets are registered because they are real assets:
 * they are drawn by code in this repository, which is why they carry
 * `original:deterministic` rather than a stock licence.
 */
export const ASSET_REGISTRY: readonly AssetRecord[] = [
  ...VISUAL_PACKS.flatMap((pack) =>
    pack.assets.map(
      (asset) =>
        ({
          id: asset.id,
          kind:
            asset.library === "illustration"
              ? ("illustration" as const)
              : asset.library === "model"
                ? ("model" as const)
                : asset.library === "chart"
                  ? ("chart" as const)
                  : ("illustration" as const),
          title: asset.label,
          subject: pack.subject,
          // Every word the pack answers to, so the relevance gate compares the
          // asset with the concept the lesson is actually about.
          concepts: [pack.concept, ...pack.aliases, ...asset.id.split("-"), ...asset.label.split(" ")],
          license: "original:deterministic" as const,
          attribution:
            asset.library === "simulation"
              ? "Computed by this project's own simulator"
              : asset.library === "model"
                ? "Built from primitives by the scene library in this repository"
                : "Drawn by the visual engine in this repository",
          source:
            asset.library === "simulation"
              ? "packages/shared/src/simulation.ts"
              : asset.library === "model"
                ? "packages/shared/src/models3d.ts"
                : "packages/shared/src/illustrations.ts",
          format: asset.library === "simulation" ? ("procedural" as const) : ("svg" as const),
          local: true,
        }) satisfies AssetRecord,
    ),
  ),
];

export function assetById(id: string): AssetRecord | undefined {
  return ASSET_REGISTRY.find((asset) => asset.id === id);
}

// ---------------------------------------------------------------------------
// Relevance
// ---------------------------------------------------------------------------

export interface RelevanceResult {
  relevant: boolean;
  /** Which expected concept word it matched, if any. */
  matched?: string;
  why: string;
}

const STOP_WORDS = new Set(["the", "a", "an", "of", "in", "on", "and", "for", "to", "3d", "2d", "layer", "layers", "detail", "detailed"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

/**
 * Is this asset about this concept? A generated or sourced picture that merely
 * looks educational is the failure mode this check exists for.
 */
export function checkRelevance(asset: AssetRecord, concept: string): RelevanceResult {
  const conceptWords = words(concept);
  const assetWords = new Set([...asset.concepts.flatMap(words), ...words(asset.title)]);
  const overlap = conceptWords.filter((word) => assetWords.has(word));
  if (overlap.length === 0) {
    return {
      relevant: false,
      why: `"${asset.title}" says nothing about "${concept}", so it would decorate the lesson rather than teach it`,
    };
  }
  return { relevant: true, matched: overlap[0], why: `matches "${overlap[0]}"` };
}

// ---------------------------------------------------------------------------
// Structural checks on the artefact
// ---------------------------------------------------------------------------

export interface RenderedAssetFacts {
  /** Decoded pixel size, as measured by the client. */
  width?: number;
  height?: number;
  loaded: boolean;
  /** Natural aspect vs. displayed aspect, when both are known. */
  aspectDrift?: number;
  hasAlpha?: boolean;
  /** For a 3D model. */
  triangles?: number;
  materials?: number;
  textureFailures?: number;
  /** ms from request to first frame. */
  loadMs?: number;
}

export interface AssetIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
}

export function checkAssetQuality(asset: AssetRecord, facts: RenderedAssetFacts, expected?: { minWidth?: number }): AssetIssue[] {
  const issues: AssetIssue[] = [];
  if (!facts.loaded) {
    issues.push({ severity: "error", code: "load-failed", message: "the asset did not load" });
  }
  if (asset.license === "unverified") {
    issues.push({ severity: "error", code: "licence", message: "no licence: this asset cannot be shown" });
  }
  if (!asset.attribution.trim()) {
    issues.push({ severity: "error", code: "attribution", message: "no attribution recorded" });
  }
  const minWidth = expected?.minWidth ?? 640;
  if (facts.width !== undefined && facts.width < minWidth) {
    issues.push({
      severity: "warning",
      code: "resolution",
      message: `rendered at ${facts.width}px wide, below the ${minWidth}px a labelled diagram needs`,
    });
  }
  if (facts.aspectDrift !== undefined && Math.abs(facts.aspectDrift) > 0.02) {
    issues.push({
      severity: "error",
      code: "aspect",
      message: `the picture is stretched by ${(facts.aspectDrift * 100).toFixed(1)} percent`,
    });
  }
  if (asset.kind === "photo" && facts.hasAlpha) {
    issues.push({ severity: "warning", code: "alpha", message: "a photograph with an alpha channel will band on a dark board" });
  }
  if (facts.textureFailures !== undefined && facts.textureFailures > 0) {
    issues.push({ severity: "error", code: "textures", message: `${facts.textureFailures} textures failed to load` });
  }
  if (facts.triangles !== undefined && facts.triangles > 400_000) {
    issues.push({ severity: "warning", code: "geometry", message: `${facts.triangles} triangles is more than an ordinary laptop should carry` });
  }
  if (facts.loadMs !== undefined && facts.loadMs > 4000) {
    issues.push({ severity: "warning", code: "performance", message: `took ${Math.round(facts.loadMs)}ms to appear` });
  }
  return issues;
}

// ---------------------------------------------------------------------------
// The ten quality dimensions
// ---------------------------------------------------------------------------

export const QUALITY_DIMENSIONS = [
  "educationalAccuracy",
  "visualQuality",
  "clarity",
  "composition",
  "typography",
  "completeness",
  "relevance",
  "interaction",
  "responsiveness",
  "performance",
] as const;
export type QualityDimension = (typeof QUALITY_DIMENSIONS)[number];

export const QUALITY_LABELS: Record<QualityDimension, string> = {
  educationalAccuracy: "Educational accuracy",
  visualQuality: "Visual quality",
  clarity: "Clarity",
  composition: "Composition",
  typography: "Typography",
  completeness: "Completeness",
  relevance: "Relevance",
  interaction: "Interaction",
  responsiveness: "Responsiveness",
  performance: "Performance",
};

/**
 * A verdict is measured, or it is not measured. There is no third state, and no
 * default of "pass": that is how a broken visual ships.
 */
export type QualityVerdict = "pass" | "fail" | "not-measured";

export interface QualityMeasurement {
  dimension: QualityDimension;
  verdict: QualityVerdict;
  /** The number behind the verdict, when there is one. */
  measured?: string;
  note?: string;
}

export interface VisualQualityReport {
  subject: string;
  measurements: QualityMeasurement[];
  passed: boolean;
  /** Dimensions nobody measured. Non-empty means "not verified", not "fine". */
  unmeasured: QualityDimension[];
  failures: QualityDimension[];
}

export interface QualityInputs {
  subject: string;
  /** Geometry: nothing cropped or overlapping (from the layout verifier). */
  blockOverlaps?: number;
  clippedShapes?: number;
  /** Labels: measurable layout facts. */
  labelCollisions?: number;
  smallestLabelPx?: number;
  /** Delivered width share of the reading area (0..1). */
  widthShare?: number;
  /** Interaction facts. */
  interactiveByPointer?: boolean;
  interactiveByKeyboard?: boolean;
  hiddenComponents?: number;
  /** Performance, measured in the browser. */
  firstFrameMs?: number;
  framesPerSecond?: number;
  /** Relevance, from `checkRelevance` across the plan's pieces. */
  relevanceFailures?: number;
  /** Completeness: every requested piece rendered. */
  piecesExpected?: number;
  piecesRendered?: number;
  /** Accuracy: deterministic engine checks that failed (scene/illustration validation). */
  validationIssues?: number;
}

export function evaluateVisualQuality(input: QualityInputs): VisualQualityReport {
  const measurements: QualityMeasurement[] = [];
  const add = (dimension: QualityDimension, verdict: QualityVerdict, measured?: string, note?: string) => {
    measurements.push({ dimension, verdict, measured, note });
  };

  add(
    "educationalAccuracy",
    input.validationIssues === undefined ? "not-measured" : input.validationIssues === 0 ? "pass" : "fail",
    input.validationIssues === undefined ? undefined : `${input.validationIssues} validation issues`,
    "scene and illustration specs are validated by the shared engine, so accuracy here means the spec is sound",
  );
  add(
    "visualQuality",
    input.smallestLabelPx === undefined ? "not-measured" : input.smallestLabelPx >= 13 ? "pass" : "fail",
    input.smallestLabelPx === undefined ? undefined : `smallest label ${input.smallestLabelPx.toFixed(1)}px`,
    "type below 13px cannot be read on a board",
  );
  add(
    "clarity",
    input.widthShare === undefined ? "not-measured" : input.widthShare >= 0.6 ? "pass" : "fail",
    input.widthShare === undefined ? undefined : `${Math.round(input.widthShare * 100)}% of the reading area`,
  );
  add(
    "composition",
    input.blockOverlaps === undefined ? "not-measured" : input.blockOverlaps === 0 ? "pass" : "fail",
    input.blockOverlaps === undefined ? undefined : `${input.blockOverlaps} overlapping blocks`,
  );
  add(
    "typography",
    input.labelCollisions === undefined ? "not-measured" : input.labelCollisions === 0 ? "pass" : "fail",
    input.labelCollisions === undefined ? undefined : `${input.labelCollisions} colliding labels`,
  );
  add(
    "completeness",
    input.piecesExpected === undefined || input.piecesRendered === undefined
      ? "not-measured"
      : input.piecesRendered >= input.piecesExpected
        ? "pass"
        : "fail",
    input.piecesExpected === undefined ? undefined : `${input.piecesRendered ?? 0} of ${input.piecesExpected} pieces`,
  );
  add(
    "relevance",
    input.relevanceFailures === undefined ? "not-measured" : input.relevanceFailures === 0 ? "pass" : "fail",
    input.relevanceFailures === undefined ? undefined : `${input.relevanceFailures} pieces off-concept`,
  );
  add(
    "interaction",
    input.interactiveByPointer === undefined
      ? "not-measured"
      : input.interactiveByPointer && input.interactiveByKeyboard !== false
        ? "pass"
        : "fail",
    input.interactiveByPointer === undefined ? undefined : input.interactiveByKeyboard ? "pointer and keyboard" : "pointer only",
  );
  add(
    "responsiveness",
    input.clippedShapes === undefined ? "not-measured" : input.clippedShapes === 0 ? "pass" : "fail",
    input.clippedShapes === undefined ? undefined : `${input.clippedShapes} clipped shapes`,
  );
  add(
    "performance",
    input.framesPerSecond === undefined
      ? "not-measured"
      : input.framesPerSecond >= 30 && (input.firstFrameMs ?? 0) < 3000
        ? "pass"
        : "fail",
    input.framesPerSecond === undefined ? undefined : `${Math.round(input.framesPerSecond)} fps, first frame ${Math.round(input.firstFrameMs ?? 0)}ms`,
  );

  const failures = measurements.filter((entry) => entry.verdict === "fail").map((entry) => entry.dimension);
  const unmeasured = measurements.filter((entry) => entry.verdict === "not-measured").map((entry) => entry.dimension);
  return {
    subject: input.subject,
    measurements,
    passed: failures.length === 0,
    failures,
    unmeasured,
  };
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

/**
 * External generation is optional and configurable. The product never depends on
 * one provider: with no provider configured it still teaches, because the
 * deterministic libraries above are the default source of visuals.
 */
export const VISUAL_PROVIDERS = [
  {
    id: "none",
    label: "Built-in only",
    envKey: "",
    media: [] as VisualMedium[],
    note: "illustrations, 3D scenes and simulations from this repository",
  },
  {
    id: "openai",
    label: "Image generation (OpenAI-compatible)",
    envKey: "VISUAL_IMAGE_API_KEY",
    media: ["photograph", "illustration"] as VisualMedium[],
    note: "optional: adds photographed or painted assets; never required",
  },
  {
    id: "local-sd",
    label: "Local Stable Diffusion",
    envKey: "VISUAL_SD_ENDPOINT",
    media: ["photograph", "illustration"] as VisualMedium[],
    note: "optional: keeps everything on the machine",
  },
] as const;

export function configuredVisualProviders(env: Record<string, string | undefined>): string[] {
  const configured = ["none"];
  for (const provider of VISUAL_PROVIDERS) {
    if (provider.id !== "none" && provider.envKey && env[provider.envKey]) configured.push(provider.id);
  }
  return configured;
}

/** A visual plan is only publishable when every piece is a known medium and attributed. */
export function auditPlanAssets(plan: VisualPlan): string[] {
  const issues: string[] = [];
  for (const piece of plan.pieces) {
    if (!VISUAL_MEDIA.includes(piece.medium)) issues.push(`${piece.id}: unknown medium ${piece.medium}`);
    const record = assetById(piece.id);
    if (!record) {
      issues.push(`${piece.id}: no asset record, so its licence and attribution cannot be stated`);
      continue;
    }
    if (record.license === "unverified") issues.push(`${piece.id}: licence unverified`);
    const relevance = checkRelevance(record, plan.concept);
    if (!relevance.relevant) issues.push(`${piece.id}: ${relevance.why}`);
  }
  return issues;
}
