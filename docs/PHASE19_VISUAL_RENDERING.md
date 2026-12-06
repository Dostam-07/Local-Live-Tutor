# Phase 19: Every visual renders whole

The rule for this phase is one sentence: **if the tutor draws it or the learner
uploads it, the whole thing is on the blackboard by default.** No half diagrams,
no cropped cells, no charts with axes and no curve.

Eight separate causes were producing that failure. Each one is named below with
the measurement that proved it, then the fix, then the check that keeps it fixed.

---

## 1. What was actually wrong

| # | Symptom the learner saw | Cause | Measured before |
|---|---|---|---|
| 1 | The plant-cell diagram was cut off inside its dashed box | The frame was created at a fixed 260 units tall, and `overflow: hidden` on the panel clipped the SVG drawn at its own ratio | frame `1208x257`, drawing `1208x644`: 387 units (60%) of the drawing outside its frame |
| 2 | A portrait photo ran into the picture below it | The image was resized to the layout's width and its height re-derived from the *shape's* ratio, ignoring the height the block had reserved | photo `447x671` in a `526`-tall block, overlapping the next block by 147 units |
| 3 | Uploaded worksheets and tall scans were small stamps | Image height was additionally capped by a fraction of the **viewport** (`0.46 x 0.85`), so the picture shrank even though the document could grow | a 2000x2600 worksheet could never exceed ~390 units tall |
| 4 | Charts had axes but no curve, and no numbers | The curve was created as a tldraw `draw` shape, which never rendered; ticks were computed by `graphGeometry` and then thrown away; both axis names were squeezed into one caption | 0 curved shapes created, 0 tick labels |
| 5 | A tutor-style expression like `12x/(x+3)` produced an empty chart | The expression parser required explicit `*`, so every sample was invalid | 0 of 80 samples valid |
| 6 | Long flowcharts lost their last row; wrapped labels spilled out of their boxes | The figure plot was a hard-coded 160 units tall with 64-unit boxes, but the geometry addresses fractions of it | 9 parts in 3 rows, all placed against 160 units |
| 7 | The interactive card's controls were clipped by their frame | A fixed 210-unit frame with `overflow: auto` | card taller than its frame at small sizes |
| 8 | The cell and interactive panels floated over unrelated text | They were `position: absolute` at fixed offsets (`bottom-72 right-28`) | panel rect independent of its block |

## 2. The fixes

### Sizing belongs to the layout engine

- `packages/shared/src/boardLayout.ts`: a media block now honours a
  **height ceiling** (`maxMediaHeight`) by keeping its ratio and giving up width,
  a **floor** (`minHeight`) for the frame furniture, and a **block gap**
  (`blockGap`, 30) so two pictures are not welded together.
  Prose and media share one left edge, and the content column can now shrink to
  a phone-width or a 200%-zoom viewport (`contentColumn` floor 280 -> 120).

### The picture's ratio comes from the picture

- `reflowBoard` no longer derives an image's ratio from its current shape size
  (a shape once placed wrongly taught the layout its own distortion). It reads
  the **asset's intrinsic size**, recorded on the shape as `meta.naturalW/H`
  when the image decodes.
- The decode handler also asks for a fresh layout pass
  (`onRelayoutRequest`), so an image that finishes loading after the blocks below
  it were placed cannot leave two blocks overlapping.
- The resize now uses **both** numbers the engine decided (`target.w`,
  `target.h`) instead of re-deriving one from the other.
- Images use the **whole media column** (`chalkColumn(..., "media")`, up to 1240
  units) and are no longer capped by a fraction of the viewport.

### Charts are drawings, not two lines

`drawChart` in `opsBridge.ts` builds a complete chart from `graphGeometry`:

- a title, an x-axis and a y-axis as **arrows** with arrowheads at the ends;
- **numbered tick marks** on both axes (`0, 2.5, 5, 7.5, 10` and so on);
- the plot line as a **polyline** whose points carry zero-padded index keys
  (`a0001`, `a0002`, ...) - unpadded keys sorted `a10` before `a2` and drew a
  scribble instead of a curve;
- each axis name beside its own axis;
- a **zero baseline** for quantities that cannot be negative, so a rate chart
  fills its frame instead of spending half of it on negative values.

`evaluateExpression` now accepts the multiplication a person writes: `12x`,
`3(x+1)`, `(x+1)(x-1)`, `2 sin(x)`. A function name followed by a bracket is
still a call, not a product.

### Figures grow with their content

The figure plot height is derived from the geometry's own row count
(`(largest y + box) / rowPitch x 240`) and every box takes its own share of it, so
the last row of a nine-part diagram is inside the plotted area and a three-line
label stays inside its box.

### Panels live inside their block

`EnvironmentPanel` and `InteractiveBoardPanel` sit at their block's live screen
rectangle (`useBoardAnchors` + `getObjectScreenRect`) and scroll with the
document. The frame carries no label (the panel renders the heading), the SVG
letterboxes to fit (`preserveAspectRatio="xMidYMid meet"`, `h-full`), the caption
is clamped to two lines, and the interactive frame is sized from its control
count, clamped to the reading area and compact on short frames.

### One definition of "visible"

`readingArea(canvas)` in `opsBridge.ts` is the only place that decides how much
of the window a lesson may use: below the app header (124), above the chat dock
(250, or 28% of a short window). The layout sizes media against it and the
verification script reads it back from the board report, so the code and the test
cannot drift apart.

## 3. Verification with real educational content

`scripts/make-visual-fixtures.py` generates six fixtures, each aimed at a
different failure mode:

| Fixture | Aimed at |
|---|---|
| `portrait-600x900.png` | a tall picture in a landscape box |
| `landscape-1200x700.png` | wide pictures |
| `square-diagram-800.png` | 1:1 diagrams |
| `diagram-1200x900.png` | labels near every edge |
| `worksheet-2000x2600.png` | a phone photo of a worksheet (high resolution, tall) |
| `animation-500x400.gif` | an animated visual |

The audit lesson (`scripts/verify-visual-rendering.mjs` + `visual-audit-lib.mjs`)
adds the vector visuals the app draws itself: a five-organelle cell, a six-step
flowchart, a nine-part labelled diagram, a chart with axes and a mathematical
graph, a table, an interactive card and follow-up questions - 17 board
operations in teaching order.

For every visual the script scrolls the block into the reading area and then
asserts:

- the whole shape fits inside the reading area (both by height and by end point);
- the DOM element decoded, and its rendered ratio matches its intrinsic ratio
  within 2%;
- it is no wider than the viewport;
- a panel is fully on screen, its content does not overflow it, and its drawing
  is inside its frame;
- no two blocks overlap, and the GIF is flagged animated.

| Viewports | Zooms | Checks |
|---|---|---|
| 390x844, 768x1024, 1024x768, 1366x768, 1440x900, 1920x1080, 2560x1080 | 100%, 125%, 150%, 200% | **1456 / 1456 passed** |

Browser zoom is emulated the way a browser implements it for layout: the CSS
viewport shrinks by the zoom factor, so 1440x900 at 200% is audited as 720x450.

Screenshots: `docs/images/phase19-{portrait,landscape,dense-diagram,worksheet,gif,cell,flowchart,chart,interactive}-desktop.png`
and the `-mobile` variants, plus `docs/images/visual-audit-{desktop,tablet-portrait,mobile,ultrawide}.png`.

## 4. After the fix, measured

| Visual | Before | After |
|---|---|---|
| Plant cell | frame `1208x257`, drawing `1208x644` (60% outside) | frame `906x604`, drawing `890x535`, fully inside, 5 labels visible |
| Portrait photo | `447x671`, 147 units into the next block | `351x526`, ratio 0.667 (= 600:900), zero overlap |
| Worksheet 2000x2600 | capped by viewport fraction | `405x526`, all eight rows and the footer visible |
| Chart | 2 plain lines, 0 ticks, 0 curves | 2 arrow axes, 8 tick labels, 2 axis names, one 80-point polyline |
| `12x/(x+3)` | 0 of 80 samples valid | 80 of 80 |
| Six-step flowchart | fixed 160-unit plot | plot grows with the row count; every label inside its box |
| Whole lesson | - | 1456/1456 checks across 7 viewports and 4 zooms |

## 5. Tests added

- `packages/shared/tests/graph-charts.test.ts` (8): implicit multiplication,
  function calls still parse, sampling, the zero baseline, negative series,
  explicit ranges, tick positions inside the plot.
- `packages/shared/tests/boardLayout.test.ts` (+6): height ceiling keeps the
  ratio, short pictures stay at natural width, frame floors, block gaps, paired
  rows counted once, and every visual fits a phone column.
- `apps/frontend/tests/opsFigures.test.ts` (rewritten chart case): two arrow
  axes (one horizontal, one vertical), a polyline of more than 20 points whose
  index order matches left-to-right order, the title and tick numbers.
- `apps/frontend/tests/opsImage.test.ts` (fake editor): `getAsset`/`updateAssets`.

Totals after this phase: shared **415**, backend **318**, frontend **108**
(841); scenarios **19 pass / 0 gap / 0 fail**; placeholder guard clean.

## 6. Deliberate limits

- **A genuinely tall visual is scaled down, not cropped.** A 2000x2600 worksheet
  is shown at 405x526 on a laptop so the whole page is visible; the learner can
  zoom the board (ctrl/cmd + wheel) to read small print. The rule is whole-first,
  zoom second, and it is the same at every viewport.
- **The chat dock is a fixed overlay.** The reading area reserves its height, so
  a visual is sized to sit above it; while scrolling, the dock still floats over
  whatever passes behind it, as it does in any app with a persistent assistant.
- **A picture a learner drags by hand** is put back in its block on the next
  layout pass. The document is the authority.
- **Charts draw from a closed set of function names** (`sin`, `cos`, `tan`,
  `sqrt`, `abs`, `exp`, `ln`, `log`, `round`, `floor`, `ceil`). An expression
  outside that set produces a chart with axes and no curve - and now leaves the
  axis labels and ticks in place so the failure is legible rather than silent.
- **Animated GIFs keep their full frame**; the board reserves the block at the
  GIF's static size, so playback cannot resize the document between frames.
