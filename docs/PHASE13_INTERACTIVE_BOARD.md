# Phase 13: Interactive blackboard

The board has been a record: it shows what the tutor chalked and what the
student drew. Phase 13 adds objects the student can **change**, and the rule
that keeps that honest: every derived value is computed in TypeScript from the
object's parameters. A model chooses the object and its starting numbers; it
never supplies the outcome, and it never explains a number it made up.

Two things shipped together, because the second is what made the first useful
in practice:

1. Interactive objects with server-side recompute and an append-only change log.
2. The scripted provider now teaches the topic the student actually named. A
   request such as "Explain photosynthesis" was previously answered with a
   fractions walkthrough, which made every screenshot and scenario that used
   the fallback dishonest.

---

## 1. Five object kinds, one protocol

`packages/shared/src/interactive.ts` declares the object types and, for each,
its controls and its arithmetic.

| Kind | Controls | Derived by the server |
|---|---|---|
| `triangle` | six vertex coordinates | three sides, three angles, area, perimeter |
| `number_line` | start, end, marker | span, relative position, distance from the start |
| `fraction_model` | parts, shaded | simplified fraction, decimal, percent |
| `force_diagram` | mass, force | acceleration, weight |
| `circuit` | R1, R2, series/parallel, supply | equivalent resistance, current |

`recompute(kind, params)` is the only place a result is produced. Everything
else - the panel, the tutor context, the tests - reads it. Two operations carry
the protocol:

- `create_interactive` `{objectId, kind, title?, params?}`: the whiteboard repo
  calls `createInteractive`, fills in defaults, clamps to the declared ranges and
  stores the spec under `data.interactive`.
- `interact` `{targetObjectId, property, value}`: the repo finds the object,
  calls `applyInteraction`, and either updates the object's computed values or
  rolls the transaction back with the reason.

Both are zod-validated members of `whiteboardOpSchema`, so they travel the same
append-only, versioned path as every other board op. Nothing about the change
log is special-cased: a student's slider move is an `interact` op by actor
`student`, and the original `create_interactive` op is untouched.

## 2. Refusals are visible, never silent

`applyInteraction` refuses rather than snaps:

- a property the kind does not declare ("colour" on a force diagram);
- a non-numeric or non-finite value;
- a value outside the control's declared range;
- a contradiction between two controls: shading 6 of 4 parts, a marker outside
  its own line, a number line that ends where it starts.

The HTTP route returns 400 with the sentence the student should read, and the
object keeps its previous value. The panel puts the slider back and shows the
reason. A silent clamp would teach the wrong thing: that the arithmetic bends to
the input.

## 3. What the tutor sees

`interactionContextLine(spec)` is appended to the turn context when the newest
board op is an `interact`:

> [Board interaction] The student changed the force diagram: 40 N on 5 kg gives
> 8 m/s squared. Refer to the new values and explain what changed; do not
> recompute it yourself.

The tutor therefore explains a number it did not produce and cannot alter. The
`sessions/:id/messages` test drives exactly this: after a change from 20 N to
40 N, the reply contains "8" and credits the rule, not itself.

## 4. What the learner sees

`InteractiveBoardPanel` renders each interactive object on the board with its
readouts and its controls. Changes are applied optimistically and then replaced
by the server's spec - the server is authoritative, so a refused change visibly
reverts. `interactiveObjectsFromOps` replays the log into the same view, which
is what the tests use; there is one reducer, not two.

Screenshot: `docs/images/phase13-interactive-board.png`.

## 5. The topic-coherence fix

`buildScriptedResponse` matched a fixed fractions script regardless of subject.
A plain "explain X" request now produces a reply about X, chalked as three
prompts, and stops before the fractions branches. The tutoring layer appends a
directive after a blank line ("the student explicitly asked for an
explanation..."), so the matcher reads the student's own line, not the
directive. Regression test: `phase13-interactive.test.ts` - "Explain
photosynthesis" must mention photosynthesis, must not mention `3/4` or
"denominator", and its board writes must follow the same rule.

This is a fixture fix, not a pedagogy claim: the mock is a scripted stand-in for
a real model, and a stand-in that answers the wrong subject teaches reviewers the
wrong thing about the product.

## 6. Verification

| Claim | How it is proven |
|---|---|
| Every kind has controls, a recompute and a summary | `packages/shared/tests/interactive.test.ts` (9) |
| Geometry, fractions, force and circuit maths are deterministic | same file, fixed inputs with printed expectations |
| Refusals cover unknown properties, ranges and contradictions | same file |
| The log replays into the same object the server holds | `interactive-ops.test.ts` (4) |
| The route recomputes, appends a student op and keeps the create op | `phase13-interactive.test.ts` (5) |
| A refused value leaves the object unchanged | same file |
| The tutor's next turn carries the new values | same file |
| The tutor teaches the topic the student named | same file, topic-coherence test |
| End-to-end through the real API | scenario **O** |

Totals after this phase: shared **336**, backend **293**, frontend **108**;
scenarios `pass 15 | gap 0 | fail 0`.

## 7. Limits (stated, not hidden)

- **Dragging is not free-form.** The student moves declared controls (sliders,
  a series switch), not arbitrary vertices on the canvas. Free drag inside
  tldraw would need a hit-test bridge and a different conflict model; it is not
  built, and the brief's "drag a vertex" is only partly satisfied.
- **Five kinds.** A cell, a map and a timeline are Phase 17 environments, not
  this protocol.
- **The panel is a board overlay, not a tldraw shape.** It renders above the
  canvas so its controls stay accessible; it is not part of the drawing, which
  means it does not move with the board camera.
- **Recompute is subject-specific arithmetic,** not a physics engine: no
  friction, no units beyond the declared ones, no time evolution.
- **One interaction per op.** A drag gesture that ends in a new value sends one
  `interact`; there is no debounced stream, so a fast sequence of slider moves
  makes a sequence of ops.
- **The mock provider is still scripted.** The topic fix removes the worst
  mismatch; it does not measure how a real model words an explanation, which
  stays in `docs/eval/REAL_MODEL_ATTEMPT.md`.
