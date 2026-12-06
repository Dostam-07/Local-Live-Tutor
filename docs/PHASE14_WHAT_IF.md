# Phase 14: What-if simulation

"Predict, then run" is the cheapest way to make a student commit to a belief
before the evidence arrives. Phase 14 adds six registered simulators, a
prediction step that is judged before the curve is drawn, and a comparison
between two runs.

The rule that shapes the whole phase: **a simulator is a pure function over
numbers.** A model may choose which simulation to open and may talk about the
result; it never executes anything, and it never supplies a value.

---

## 1. Six simulators, one contract

`packages/shared/src/simulation.ts` registers each simulation with its controls,
its defaults, its prediction and a `run` function.

| Id | Controls | Derived, deterministically |
|---|---|---|
| `cooling` | start temp, room temp, rate | Newton's law of cooling over 30 minutes |
| `projectile` | speed, angle | range, flight time, peak height |
| `pendulum` | length | period, period at double length, ratio |
| `population` | start count, daily rate, days | exponential growth, multiplier |
| `dilution` | volume, concentration, water added | concentration curve, salt unchanged |
| `lever` | load mass, load arm, effort arm | effort force, mechanical advantage |

`runSimulation(id, params)` refuses an unknown simulation, an unknown control
and an out-of-range value **before** it computes anything. `normalizeParams`
fills in defaults and clamps only when no explicit params were given, so a run
is always either valid or refused, never silently different.

Each `run` returns `{points, readings, summary}`. The points feed the chart and
the board graph; the readings are the quotable numbers; the summary is the
sentence the tutor may repeat.

## 2. Prediction is judged before the picture

`judgePrediction(id, params, choice)` derives the correct option from the
simulation itself (`correctOption`) and explains it with the arithmetic
(`because`). Nothing is stored as a right answer, so a prediction cannot rot:
change the parameters and the expected answer is recomputed.

The UI enforces the order - "Check my prediction" is one step, "run it" is
another - because a graph on screen turns a question into reading.

**Predictions are not mastery evidence.** A prediction is a single choice, and
the Phase 4 rule (three evidence kinds across two sessions) exists to stop
exactly that kind of shortcut. A prediction result is shown to the student and
forgotten. This is deliberate and stated rather than quietly ignored.

## 3. Comparison, and one honest clamp

`compareRuns(a, b)` matches readings by label and returns them side by side.
The page's "run and compare" doubles the first control and clamps it to its
declared range - which is visible in the table: doubling the cooling drink's
90 C start temperature lands on the control's 100 C ceiling, so the second curve
is warmer rather than twice as warm. A silent extrapolation past the control
range would have produced a prettier comparison and a false one.

## 4. Inside a lesson

`POST /api/sessions/:id/what-if` runs the simulation and chalks its curve as a
`create_graph` op. The tutor therefore talks about the same picture the student
is looking at, and the response carries
`[What-if run] ... The numbers come from the simulation, not from you.`

Routes:

- `GET /api/what-if` - catalog (controls, defaults, prediction options).
- `POST /api/what-if/predict` - judge a choice; writes nothing.
- `POST /api/what-if/run` - numbers only; writes nothing.
- `POST /api/sessions/:id/what-if` - numbers plus the board graph.

## 5. What the learner sees

`/what-if` (nav entry "What if?"):

- simulation list on the left, controls as bounded number inputs;
- Step 1, predict: radio options, checked with a plain-language reason;
- Step 2, run: chart with numeric axes, readings, summary, and the comparison
  table when a variant was run;
- with `?session=<id>` the run is chalked on that lesson's board instead of
  staying on the page.

Screenshot: `docs/images/phase14-what-if.png`.

## 6. Verification

| Claim | How it is proven |
|---|---|
| Six simulators, each with controls, defaults and a prediction | `packages/shared/tests/simulation.test.ts` (13) |
| Every run is deterministic | same file, run twice and compared |
| The physics is not decorative: cooling never crosses room temperature, range quadruples when speed doubles, period ratio is root two, salt is conserved, a longer lever needs less force | same file, one test per rule |
| Predictions are judged from the arithmetic, and every option is exercised | same file |
| Impossible parameters are refused with the control's name | shared tests and `phase14-whatif.test.ts` |
| A session run chalks a graph and tells the tutor not to invent numbers | `phase14-whatif.test.ts`, scenario P |
| End-to-end through the real API | scenario **P** |

Totals after this phase: shared **349**, backend **300**, frontend **108**;
scenarios `pass 16 | gap 0 | fail 0`.

## 7. Limits (stated, not hidden)

- **Six simulators, not a simulator author.** The registry is closed; there is
  no way for a model or a teacher to add a simulation at runtime. That is the
  point of the phase, but it also means the catalog is what shipped.
- **No autonomous experiment generation** (brief item A9). The student chooses a
  simulation and its parameters; nothing proposes "measure these two things and
  compare" on its own. A9 stays partial.
- **No persistence.** A run is not stored in the learner model and does not
  become evidence; only the board graph survives, as a board op.
- **Controls are numbers, not gestures.** A drag gesture on a curve would need a
  hit-test layer; the page uses bounded numeric inputs and one comparison
  variant.
- **One variant at a time.** Comparing three or more parameter sets is not built.
- **The chart shows what was run.** No curve fitting, no extrapolation beyond the
  declared range, no confidence bands.
