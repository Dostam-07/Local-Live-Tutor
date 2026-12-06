# Phase 18: One board, one document

The blackboard used to be two layout systems fighting over the same canvas: a
"column" cursor for chalk and a second cursor for structural panels, both
starting from a guessed fraction of the canvas, plus a zoom-to-fit camera that
shrank the whole lesson whenever new content landed. Long lessons collided,
media sat in a narrow strip, and the camera jumped instead of scrolling.

Phase 18 replaces all of it with one layout engine, one scroll model and one
mapping from board objects to the panels that live inside them.

---

## 1. One engine owns every position

`packages/shared/src/boardLayout.ts` exports `flowBoard(blocks, options)`, a
pure function. It takes the lesson's blocks in teaching order and returns a
rectangle for each, plus the document height:

| Block kind | Width rule | Placement |
|---|---|---|
| `section` | reading measure | left margin, extra gap above |
| `text`, `equation` | reading measure (880) | left margin, same edge as media |
| `media` (image, figure, table, graph, environment, interactive) | up to 1240, height from aspect ratio | left margin |
| paired media + next text | 58 / 42 of the content width | side by side, only when the column is at least 980 wide |
| `activity` | reading measure | left margin |

Nothing is placed at a fixed percentage of the canvas any more. The renderer
measures real post-wrap heights and hands them in; the engine does the
arithmetic, so "nothing overlaps" is provable rather than hoped for.
`findOverlaps(layout)` is exported for the tests and the browser check.

**Pairing is restricted on purpose.** Only a single-image block may sit beside
the explanation that follows it. A figure, table or graph keeps its internal
geometry, so squeezing it into 58% of the column would overlap its own parts;
those stack full width instead.

Nine unit tests (`packages/shared/tests/boardLayout.test.ts`) cover stacking,
the reading measure, full-width media, pairing, the narrow-screen single column,
section spacing, order preservation, and zero overlaps at 1600 / 1280 / 900 /
420 wide.

## 2. Panels live inside their block

An environment (cell, map, timeline) and an interactive object used to float at
fixed offsets (`bottom-72 right-28`, `bottom-20 right-14`) over whatever was
underneath. Now each op reserves a frame in the flow, and the panel is drawn
*fixed* at that frame's live screen rectangle:

- `getObjectScreenRect(editor, objectId)` maps the frame to screen space;
- `onBoardViewChange(editor, listener)` notifies on every camera or shape change;
- `useBoardAnchors(editor, ids)` gives a component the current rectangle for each
  object, so an environment scrolls with its lesson and can never cover
  unrelated content.

The frame carries no inside label any more; the panel renders the heading, so a
title can no longer appear twice. The cell and map diagrams scale to their frame
(`preserveAspectRatio="xMidYMid meet"`) instead of being cropped.

## 3. Scrolling, not zooming

`scrollToStart` frames the top of the lesson below the fixed header (with a
124-unit reserve) and `scrollToNewest` bottom-aligns the document above the
bottom chrome. The camera is clamped to the document at both ends, so a learner
can never scroll into blank space.

The wheel is handled once, on the panel, in the capture phase: wheel scrolls the
lesson, ctrl/cmd + wheel keeps tldraw's zoom. Because the handler sits above the
anchored panels, a wheel over a cell diagram scrolls the lesson rather than being
swallowed by the panel.

Reload behaviour is deliberate: a restored session opens at the **top** of the
lesson (reading order), and only live teaching content scrolls itself into view.
Earlier explanations stay reachable by scrolling up; nothing is erased.

## 4. The verification that actually proves it

`scripts/verify-board-layout.mjs` builds a real 13-op science lesson through the
API and opens it in Chrome at four viewports. It then measures the board itself
(`window.__tutorBoard()` in development, plus the editor's own page-space shape
bounds) and asserts:

| Check | Desktop 1440 | Laptop 1280 | Tablet 820 | Phone 390 |
|---|---|---|---|---|
| blocks laid out | 13 | 13 | 13 | 13 |
| block rectangles overlapping | 0 | 0 | 0 | 0 |
| shapes overlapping across blocks | 0 | 0 | 0 | 0 |
| share of viewport width used | 0.78 | 0.88 | 0.88 | 0.75 |
| document taller than the viewport | yes | yes | yes | yes |
| camera moves when the wheel turns | yes | yes | yes | yes |

Screenshots: `docs/images/board-layout-{desktop,laptop,tablet,mobile}-{top,bottom}.png`.

The shape-level check matters: block rectangles could be clean while a text
shape overflows its block. The check excludes shapes of the same block (a caption
may sit on its frame) and compares everything else.

## 5. What changed in the renderer

`apps/frontend/src/features/whiteboard/opsBridge.ts`:

- `applyOpToEditor` tags every shape it creates with `meta.blockId` and
  `meta.blockKind`, registering the block in teaching order, so a figure or table
  moves as one unit;
- `reflowBoard` groups shapes by block, measures real bounds, calls `flowBoard`,
  translates each block by its delta, resizes a single image to its assigned
  width (preserving aspect), keeps captions under their image, and records the
  document height for the camera clamp;
- `chalkColumn` now returns one left margin plus the same two width caps the
  engine uses, so a block is never created at one width and laid out at another;
- the old `frameAllChalk` zoom-to-fit is gone.

## 6. Deliberate limits

- **Free-form drag on the canvas is unchanged.** A learner can still drag a shape
  by hand; the next reflow puts the block back in its place. The document is the
  authority.
- **The chat dock is a fixed overlay.** The document reserves space at its end
  (250 units) so the last block is never hidden, but mid-scroll content passes
  behind the dock, exactly as in any app with a floating assistant.
- **Text is not re-width'd on relayout.** Moving a text block is safe; changing
  its width would re-wrap it and change its height mid-pass. Blocks are created
  at their document width and only translated afterwards.
- **The mobile toolbar still overflows its row by one icon**, a pre-existing app
  chrome issue outside the board layout.

## Phase 18 exit verification

| Claim | How it is proven |
|---|---|
| One engine decides every position, and media/text pairing is conditional | `packages/shared/tests/boardLayout.test.ts` (9) |
| Nothing overlaps at four widths, measured on real shapes | `scripts/verify-board-layout.mjs` (block and shape checks) |
| Content uses the width and reads as one document | width-share assertions plus the four screenshots |
| The lesson scrolls and the camera stays inside it | camera-start / camera-end assertions in the same script |
| Panels sit inside their block and titles are not duplicated | `useBoardAnchors`, frame screenshots at desktop and phone width |
| Existing behaviour is intact | full suites green: shared 401, backend 318, frontend 108; scenarios 19 pass / 0 gap / 0 fail; placeholder guard clean |
