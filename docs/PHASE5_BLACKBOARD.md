# Phase 5 — Blackboard protocol v2

Status: **complete (protocol and renderers), with a known spatial limit.**
Date: 2026-12-06.

## Goal

Turn the board from a text log into a teaching surface: sections, data-first
figures, speech-synchronised reveals, stable ids the tutor can refer to, and
feedback anchored to the student's own work.

## What shipped

### 1. New validated ops (`packages/shared/src/schemas.ts`, `board.ts`)

| Op | Payload | What it renders |
|---|---|---|
| `create_section` | title, subtitle | section heading plus a rule |
| `create_table` | title, columns, rows | a text table from cells |
| `create_graph` | expression or points, ranges, labels | axes plus a sampled curve |
| `create_figure` | kind (`diagram`/`flow`/`timeline`/`map`), parts | labelled boxes, connected flows |
| `reveal` / `hide` | targetObjectId, step | show or hide one object |
| `annotate` | targetObjectId, text, kind | a note anchored under the student's object |
| `reorder` | sectionId, targetObjectId, position | move an object within its section |

Old ops are untouched; the append-only log stays append-only. `WHITEBOARD_OP_TYPES`
grows and every op still goes through one zod discriminated union. No arbitrary
code is executable: a graph expression runs through the same safe parser as the
exercises.

### 2. Board object model

`BoardObject` gains `sectionId`, `role`, `hidden`, `revealStep`, `data` and
`annotations`. The transactional applier stores them, and `reveal`/`hide`/
`annotate`/`reorder` have real server-side semantics (unknown object ids still
roll back the whole transaction with `unknown_object_id`).

### 3. Data-first geometry (`packages/shared/src/figures.ts`)

- `graphGeometry` samples an expression (or explicit points), flips y for a
  board axis, clamps off-scale values, and produces ticks.
- `tableGeometry` trims and clamps cells and balances column widths.
- `figureGeometry` lays out flows/timelines as a connected chain and
  diagrams/maps as a grid.
- `boardOutline` groups the snapshot into sections with object ids and figures,
  which the context now includes, so "the diagram from page 2" is resolvable.

### 4. Renderer (`opsBridge.ts`)

Each new op maps to tldraw primitives: section title plus rule, table text, two
axis rectangles plus a sampled polyline, labelled figure boxes plus arrows,
annotations anchored to the target's bounds, reveal/hide via opacity, reorder by
moving the object within its section. Structural panels are tagged
`meta.structural` so the chalk column never re-stacks them.

### 5. Speech-synchronised reveal

`scheduleChalkOps` honours `payload.step`: ops that share a step reveal
together, and a five-step example reveals exactly on its spoken boundaries
instead of on an index. Covered by fake-timer tests.

### 6. Student work and annotations

Graded answers now emit an `annotate` op targeting the student's own echoed
`write` object (`student-<messageId>`), and writing-coaching turns annotate the
student's text with the first real finding. The verdict chalk stays as well, so
both attempts remain visible.

## Measured results

| Check | Before | After |
|---|---|---|
| Graph renders from data | impossible | 80 sampled points, 2 axes, verified in shared + renderer tests |
| Five-step reveal | index stagger only | step-aligned delays |
| `update_object` on one element | worked | still works; v2 objects update by id |
| Concurrent plans | version conflict | same conflict preserved (4xx + `version_conflict`) |
| Student text annotated | gap | `annotate` anchored to the student's object |
| Scenario F | gap | **PASS** |

Test totals: shared **174**, backend **240**, frontend **108**, all passing.
Scenarios: `pass 7 | gap 1 | fail 0` — the only remaining gap is the scripted
voice-interruption end-to-end, which is Phase 8.

## Known limits

- **Panel stacking is a cursor, not a layout engine.** Tables, graphs and figures
  are placed below the previous panel and are not re-flowed when a section is
  reordered. A hand-authored mixed board can still look tight; free
  drag-and-drop composition is Phase 7.
- **No tick labels on graphs.** Axes and caption render; numeric ticks are in the
  geometry but not yet drawn.
- **Timeline and map are layout kinds, not cartography.** A "map" is a labelled
  grid, not a geographic projection.
- **No 3D/lab simulations.** Deliberately deferred.

## Verification

```bash
pnpm typecheck
pnpm test
pnpm scenarios
pnpm check:placeholders
node scripts/screenshots-phase5.mjs   # needs backend + vite dev running
```

Screenshot: `docs/images/phase5-board.png`.
