# Phase 21: the visual intelligence engine

The board could show data. It could show a diagram made of boxes, and objects the
learner could change. What it could not do was **decide how to teach something
visually** - so every figure looked like a box with a word in it, and nothing was
ever three-dimensional.

This phase replaces the visual vocabulary, not the CSS.

---

## 1. What was actually wrong (audit, before any code)

| Symptom in the old product | Cause found in the code | Fixed by |
|---|---|---|
| Every diagram looked like boxes and circles | `create_figure` was the only visual op, and `FigureData` had one shape: a list of parts | a new visual layer: illustrations, 3D scenes and labs, each chosen by capability |
| Illustrations were primitive | `figureGeometry` laid out labelled rectangles; no artwork existed to draw | `illustration.ts` + `illustrations.ts`: layered, shaded vector plates with real anatomy |
| No 3D at all | no 3D library, no scene format, no renderer | `scene.ts` + `sceneRenderer.ts` on three.js, with 7 real models |
| "Interactive" meant sliders on a card | `INTERACTIVE_KINDS` (Phase 13) are four fixed objects with numeric controls | `SimulationLab` + 5 new deterministic simulators, plus 3D selection, hiding and separation |
| Labels collided with artwork | label positions were chosen by the model per figure | `layoutIllustrationLabels`: arithmetic layout with leader lines, tested |
| Visuals could not be attributed or rated | no asset pipeline, no quality gate | `assets.ts`: registry, licences, relevance check, ten-dimension gate |

Nothing was removed: the Phase 5 figure, the Phase 7 charts, the Phase 13
interactive objects and the Phase 17 environments still work, unchanged.

## 2. The engine: what medium teaches this

`planVisual({ concept, level, goal, compact, no3d, wantsInteraction })` returns a
plan with reasons. It works from a curated content pack per concept, each pack
declaring which capabilities the concept needs (`spatial3d`, `layeredShape`,
`process`, `data`, `variables`, `sequence`, `comparison`, `geography`, `scale`,
`realWorld`), and each asset declaring a medium, a fidelity label and the
interaction it offers.

Selection is arithmetic, not taste: capability weights are summed per available
asset, nudged by the lesson goal and the explanation level, then ordered so the
whole is taught before the detail and the detail before the experiment.

```
plant cell + "explore"  ->  illustration (plant cell, labelled)
                            model3d      (plant cell in 3D)
                            lab          (photosynthesis rate)
human heart             ->  illustration (four chambers labelled)
                            model3d      (heart in 3D)
the treaty of versailles -> 422 "no visual has been authored for that concept"
```

A concept with no authored pack is refused, by name, and nothing is invented to
fill the gap. A device without WebGL is given the labelled drawing instead, and
the plan says why.

## 3. Premium 2D: plates, not shapes

Thirteen illustration scenes ship: plant cell, animal cell, heart, leaf
cross-section, water cycle (still and animated), world map, skin layers, Earth's
layers, solids, solar system, a measured triangle and water. Each is built from
geometry rather than hand-placed in JSX:

- layers with gradients and a **single light direction** (top left), so a plate
  reads as drawn rather than assembled;
- real structure: grana stacks inside a chloroplast, cristae inside a
  mitochondrion, valve cusps, palisade cells with their own chloroplasts, a
  coiled sweat gland, continental outlines on a graticule;
- **labels laid out by arithmetic** (`layoutIllustrationLabels`): two columns,
  collision-avoiding, with dashed leader lines that end on the part they name;
- the drawing declares its own box (`content`, `drawOffset`) so chips can never
  overlap the artwork - tested across all thirteen plates;
- process plates carry ordered stages, so "animated" is a real sequence of
  illuminated components rather than a looping GIF.

## 4. Real 3D

`SceneSpec` is data: nodes with stable component ids, primitives, transforms,
materials, explode vectors, orbits and camera views. Seven models ship: plant
cell, animal cell, human heart, molecules (water, methane, ammonia, carbon
dioxide at measured bond angles), solar system, Earth's layers, and solids with
computed volume and surface area.

The renderer is three.js, written imperatively so disposal is unambiguous:

- OrbitControls: drag to turn, scroll or pinch to zoom, two fingers to pan;
- raycast picking: clicking a component selects it;
- highlight (emissive), hide/show, explode/assemble, camera views, reset;
- the camera is **framed from the model's own bounding sphere and the canvas
  aspect** (measured: the model fills 0.89 to 1.0 of the canvas height, and
  covers 2.3% to 14.6% of the canvas area - the molecules are thin, the cell is
  large);
- the canvas is created and disposed by the renderer, and the WebGL context is
  released on unmount, because a React effect can mount twice and a force-lost
  context cannot be reused;
- glTF/GLB loading is supported through `SceneSpec.assetUrl`. No model file is
  bundled, so every shipped model is labelled a procedural scale model, and its
  caption says so.

## 5. Teaching a scene with validated actions

The tutor's whole vocabulary is fifteen actions: `LOAD_MODEL`, `SET_CAMERA`,
`ROTATE_OBJECT`, `ZOOM_TO`, `SELECT_COMPONENT`, `HIGHLIGHT_COMPONENT`,
`HIDE_COMPONENT`, `SHOW_COMPONENT`, `EXPLODE_MODEL`, `ASSEMBLE_MODEL`,
`ANNOTATE_COMPONENT`, `RESET_VIEW`, `START_ANIMATION`, `PAUSE_ANIMATION`,
`SET_PARAMETER`.

Each is zod-validated, then applied by `applySceneAction` - a pure reducer that
refuses an unknown component id, an unknown animation phase, a camera fov outside
10-90, or a parameter outside its declared range, and **returns the reason**
rather than snapping silently. The learner's own interactions go through the same
reducer, so a stale action can never override them.

Actions are appended to the board log as `visual_action` ops. The scene state is
therefore a fold over an append-only log: the panel, the server and the tests all
replay the same sequence and see the same scene. No new table, no hidden state.

## 6. Simulations and the honesty rule

Eleven deterministic simulators now exist (six from Phase 14, five new):

| Lab | Model | Fidelity |
|---|---|---|
| inclined plane | a = g(sin θ − μ cos θ) | measured |
| light and distance | I = P / 4πr² | measured |
| enzyme rate | Arrhenius rise, then denaturation past the optimum | measured |
| photosynthesis | rate = min(light, CO2) × temperature factor | measured |
| quadratic explorer | y = ax² + bx + c, vertex and roots computed | measured |
| cooling, projectile, pendulum, population, dilution, lever | Phase 14 formulas | measured |

Every lab prints the formula under the plot and carries a badge saying whether it
is **measured** or **conceptual**; a test fails the build if a lab claims
"measured" without a formula. Sliders clamp to their declared range, the readouts
and the one-line summary are computed in TypeScript, and `Reset` restores the
declared defaults.

## 7. Asset pipeline and the quality gate

`assets.ts` holds a registry derived from the packs: id, kind, subject, the
concepts it serves, licence, attribution, source and format. `checkRelevance`
refuses an asset that says nothing about the concept - the "generic stock
illustration" failure, as a check.

`evaluateVisualQuality` scores the ten dimensions the brief lists from **measured
inputs only**: block overlaps, clipped shapes, label collisions, smallest label
size, delivered width share, pointer and keyboard interaction, first frame and
frame rate, relevance failures, pieces expected versus rendered, validation
issues. Anything not measured reports `not-measured` - never `pass` - and the
wave ships with `unmeasured: []` only when the browser actually measured it.

External generation is optional and configurable: `VISUAL_IMAGE_API_KEY` (an
OpenAI-compatible image provider) or `VISUAL_SD_ENDPOINT` (a local Stable
Diffusion). With neither configured the product still teaches, because the
deterministic libraries are the default source of visuals.

## 8. Blackboard integration

A visual is a **block in the document**, like an environment or a lab card:

- `create_visual` reserves a frame in the flow, sized from the plate's own ratio
  (an illustration) or the room a viewer needs (3D and labs);
- the live panel is anchored to that frame with `useBoardAnchors`, so it scrolls
  with the lesson and cannot cover chalk;
- the frame carries no title, because the panel owns the heading (no duplicate);
- a narrower frame is used for interactive visuals, so a 3D viewer is not an
  extreme letterbox;
- the caption under every visual states what it is: schematic, scale model,
  measured or conceptual.

## 9. Voice and visual synchronisation

The tutor emits `create_visual` and `visual_action` in the same turn as the
sentence that names the part ("I have picked out the nucleus on the model").
`HIGHLIGHT_COMPONENT` and `SELECT_COMPONENT` are what the learner sees while the
tutor speaks. The mock provider does exactly this in its scripted lesson, so the
path is exercised by the real turn pipeline rather than by a fixture.

A learner can interrupt at any moment: their clicks and drags apply immediately,
the panel posts the action, and the tutor reads the resulting state from the log
in its next turn.

## 10. Verification report

### Automated tests (960)

- `packages/shared/tests/visual-engine.test.ts` (42): planning by capability,
  teaching order, the no-3D and phone paths, honest refusal, the reducer for all
  fifteen actions including refusals and determinism, scene library integrity,
  molecule bond angles, solid metrics, illustration structure, label collision
  freedom, label cards outside the artwork box, leader line endpoints, process
  staging, asset attribution and relevance, quality gate states, log folding and
  simulation fidelity.
- `apps/backend/tests/integration/phase21-visuals.test.ts` (14): planning over
  HTTP, refusal over HTTP, the catalog, placement with the planner's choice and
  with a named asset, scene actions recorded and replayed, unknown component
  refused with nothing recorded, actions on a picture refused, arbitrary action
  types rejected, the tutor's own turn placing a visual, and the quality gate.
- `scripts/verify-visual-intelligence.mjs` (96 browser checks).

### The ten-visual test lesson, measured in Chrome

| # | Visual | Asset | Checks that passed |
|---|---|---|---|
| 1 | Detailed plant-cell illustration | `plant-cell` | block present, 100+ shapes, smallest label 13px, 0 label collisions |
| 2 | Interactive 3D plant cell | `plant-cell-3d` | 39,904 triangles, turn changes the pixels, part select, hide, separate, 4 views |
| 3 | Labelled anatomy model | `heart-3d` | 13,632 triangles, chambers listed, turns and separates |
| 4 | Molecular model | `molecules-3d` | 4,544 triangles, atoms separate, four molecules switchable |
| 5 | Physics simulation | `incline` | a slider changes the readouts, formula printed, "measured model" badge |
| 6 | Mathematical 3D geometry | `solids-3d` | 3,130 triangles, volume/surface computed, size parameter clamped |
| 7 | Geographical visual | `world-map` | landmasses labelled, graticule, honest "schematic" caption |
| 8 | Detailed scientific diagram | `leaf-cross-section` | layered tissue, stomata, no label collision |
| 9 | Animated process | `water-cycle-animated` | five stages, choosing one illuminates its components |
| 10 | Interactive chart | `parabola` | coefficients change the vertex and the roots |

Also measured: four viewports (desktop, laptop, tablet, mobile - the block fits,
the canvas keeps a usable size), a browser with **no WebGL** (it is told so and
gets the labelled drawing, 86 shapes), and a tutor turn that places two visuals
and acts on one scene.

Result: `96/96 checks passed`, `VISUAL CHECK PASSED`
(`docs/visual-intelligence-report.json` holds the checks and the measured 3D
statistics).

Screenshots: `docs/images/visual21-{cell-illustration,cell-3d,heart-3d,molecules-3d,incline,solids-3d,world-map,leaf,water-cycle,chart,desktop,laptop,tablet,mobile,fallback}.png`.

## 11. Deliberate limits (stated, not hidden)

- **The 3D models are procedural.** They are built from primitives with correct
  proportions and, for molecules, real bond angles - not scanned meshes. The
  glTF/GLB path exists and is wired, but no binary model is bundled, so the
  captions say "scale model" and never imply photographic accuracy.
- **Seven 3D scenes, thirteen plates, eleven labs.** The libraries are curated and
  bounded: adding a concept is data, not a rewrite, and an uncurated concept is
  refused rather than approximated.
- **The world map is schematic.** Continent outlines are simplified for
  orientation, not for measuring, and the caption says so.
- **Photography is a provider seam, not a shipped feature.** With no image
  provider configured there is no photograph; the product does not pretend
  otherwise.
- **At a fitted board zoom the 3D canvas is wide and short.** The model is framed
  to fill its height (measured 0.89-1.0), which is what "whole, not cropped"
  means here; a learner who wants more room can zoom the board (Phase 18).
- **Speech and visuals are synchronised by turn, not by word.** A highlight lands
  when the turn is applied, not on the exact syllable.
- **No spatial-audio or haptic feedback**, and the 3D viewer has no AR mode; both
  were out of scope for this phase.
