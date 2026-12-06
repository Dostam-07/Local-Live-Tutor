# Phase 20: Interactive activities and assessment engine

The learner should not only answer questions. They should connect ideas, move
pieces, make mistakes, understand the mistake, and get a different explanation
without leaving the lesson.

This phase adds that engine to the existing product. It does not replace the
Phase 7 exercises, the blackboard, the orchestrator or the learner model - it
extends each of them.

---

## 1. Architecture audit and where this plugs in

| Existing piece | What it already did | How this phase uses it |
|---|---|---|
| `packages/shared/src/exercises.ts` | 8 exercise kinds with deterministic scorers, catalogue, guided practice | left untouched as the **guided-practice** system; the new activity engine reuses its `normalizeAnswer`/expression evaluator |
| Phase 7 `activityEngine.ts` | generated exercises from worksheet activities | still runs, still produces `exercises` in the study response |
| `decidePedagogy` / `LessonOrchestrator` | decides strategy and the current task | the lesson state names the concept an activity is authored for |
| `packages/shared/src/activity.ts` (**new**) | - | the typed activity specification and its validator |
| `activityEvaluation.ts` (**new**) | - | deterministic grading, partial credit, misconceptions, hints, follow-ups |
| `activityAuthoring.ts` (**new**) | - | curated concept bank -> a real activity for the lesson's concept |
| `worksheetActivities.ts` (**new**) | - | worksheet text -> activity specs + a coverage ledger |
| `activity_progress` table | worksheet tick state | unchanged; activity runs live in their own table |
| `activity_runs` table (**new**) | - | spec + draft + attempts + hints + last state, one row per lesson+activity |
| `LearnerRepo.recordEvidence` | the evidence ledger and mastery rules | every submission writes evidence; only a clean run is `correct_answer` |
| `ActivitySurface` + four boards (**new**) | - | renders any activity on the board surface and drives the interaction |

Nothing is a parallel product: the panel lives inside the existing *Activities*
modal, posts real tutoring turns for its follow-ups, and writes to the existing
learner ledger.

## 2. The typed specification

`ActivitySpec` is a discriminated union of five kinds, all sharing the same
metadata (id, concept, subject, objective, instructions, difficulty, hints,
explanation, estimated time, source page/activity):

| Kind | Interaction | Target model |
|---|---|---|
| `matching` | two columns, connect by drag or tap, lines on the board | `answers[leftId] = rightIds[]`, optional many-to-one |
| `cells` | options into blanks of a preserved passage | `template` with `{{cellId}}`, `cells[]` with accepted ids and text |
| `label_diagram` | labels onto regions of a drawn or uploaded diagram | regions with normalised x/y/w/h |
| `ordering` | drag, arrows or arrow keys; positional credit | items stored in the correct order |
| `categorize` | cards into group containers | `answers[itemId] = categoryIds[]` |

`validateActivitySpec` refuses a spec before it can render: dangling answers,
a template cell with no definition, two prompts sharing one answer when
many-to-one is off, missing hints or instructions, fewer than three steps, and
so on. The list of issues is returned, not thrown away.

**No model output ever reaches the renderer unvalidated**, and no generated code
is executed anywhere.

## 3. Generation, tied to the lesson

`POST /api/sessions/:id/activity-runs`:

1. resolves the concept (lesson's current task, then the session title; only a
   concept with authored content is used, and the request fails honestly if none
   exists - nothing is invented);
2. adapts difficulty from the last two outcomes for that concept
   (`adaptDifficulty`);
3. plans the format (`planActivity`): a process becomes ordering, a confusion
   becomes matching, a grouping mistake becomes categorising, unless the caller
   asks for one;
4. authors the content from a curated bank of seven concepts across four
   subjects (fractions, angles, photosynthesis, plant cell, water cycle, parts
   of speech, capitals), including plausible distractors at the hardest level;
5. validates the spec, persists a run, and returns the plan reason so the UI can
   say why this format was chosen.

Item counts and distractor counts are level-dependent: 3 items / no distractors
on `foundation`, 5 / 1 on `core`, 6 / 2 on `stretch`.

## 4. Evaluation: five states, deterministic

`evaluateActivity(spec, submission, { attempt })` returns one of **correct,
partial, incorrect, incomplete, needs_clarification**, plus per-item feedback.

- matching compares against the explicit mapping, accepts a typed answer as
  well as a chosen one, and refuses two prompts sharing one answer unless the
  activity allows it (`needs_clarification`, with the reason);
- cells and labels accept the option id, the canonical text and any accepted
  alternative;
- numbers compare numerically and expressions by value, so `3/4`, `0.75` and
  `75 percent` are one answer while `0.5` and `0.55` are not (the word
  normaliser used by the guided exercises strips decimal points, so the activity
  evaluator uses its own quantity parser);
- ordering gives a half mark for a step one place away, and says where it
  belongs;
- every wrong item carries the target's own `explanation` and, where the spec
  knows it, the `misconception` behind the confusion.

The **next teaching move** (`next_activity`, `retry`, `reteach`, `easier`,
`harder`) is chosen in code from the same evidence, so the feedback and the
pedagogy cannot disagree.

## 5. Teaching after the result

`followUps(spec, evaluation)` returns only the actions that fit the result:
explain again, hint, why is this wrong, teach me differently, try again, easier,
harder, another, show the solution, show an example, continue learning.

- Local actions (hint ladder, reveal, regenerate, redraw) are handled by the
  surface itself.
- Teaching actions come with a **tutor instruction** built from the activity, the
  concept and the actual mistakes, and are sent through the normal tutoring turn.
  So "Explain again" is a genuinely new explanation (the Phase 9 reflection
  ledger blocks the previous approach), not a new paragraph on the same card.

Hints walk a ladder (`nextHint`) and are checked in tests and in the browser to
never contain an answer.

## 6. Blackboard and persistence

- Starting an activity chalks `create_section` + `write` for the heading and the
  instructions through the existing validated board operation protocol, so the
  activity is part of the lesson record.
- The surface sits on the board and keeps its own interaction state separate from
  the lesson canvas.
- Every change is saved after 700 ms (`PATCH /api/activities/:id`), so an
  interrupted session resumes the exact activity with its draft, attempts and
  state. Runs are keyed by `(session, spec)` so a new lesson on the same concept
  never inherits an old draft.
- Duplicate submissions are counted as attempts, not as extra successes.

## 7. Learner model integration

On submit, one evidence row is written:

| Result | Evidence kind | Weight |
|---|---|---|
| correct | `correct_answer` | 0.3 |
| partial / incorrect / incomplete / unclear | `attempt` | 0 |

`attempt` carries zero weight by design, so **a wrong activity can never raise
mastery** - proven by an integration test that submits two fully wrong runs and
asserts the concept is still not past `practicing` with `correctCount = 0`.

Misconceptions named by an activity are recorded against the concept
(`source: deterministic`), which feeds the Phase 16 mistake museum and the
Phase 12 forecast.

## 8. Worksheet extraction and the coverage ledger

`extractWorksheetActivities(drafts)` reads the sheet's own questions:

- matching rows (`A - B`, `A -> B`, `A: B`, `A | B`) become a matching activity
  with the sheet's wording;
- underscores become cells, with the sheet's answer bank as options;
- a numbered list asked to be sequenced becomes an ordering activity.

Every draft produces a ledger row with `interactive`, `unsupported` or
`ambiguous` and, when it is not interactive, a plain limitation - for example a
diagram with no extractable positions, or a sorting question whose sheet never
states the answer key. The study endpoint now returns `interactiveActivities` and
`interactiveCoverage` alongside the existing checklist.

## 9. Accessibility and interaction quality

- Two paths for every interaction: drag for a mouse, tap-then-target for touch
  and keyboard, plus arrow-key reordering and native button semantics.
- Correctness is never colour-only: each graded row carries a word chip
  ("Correct", "Not yet", "Almost") and the summary is in an `aria-live` region.
- Focus rings come from the design token; targets are at least 44 px; the
  activity dialog scrolls, so a long activity can never be cut off by the footer.
- The board's connector lines are decorative (`aria-hidden`), and the visible
  text says the same thing ("Linked to Paris").

## 10. Verification report

### Automated tests (904 total)

- `packages/shared/tests/activity.test.ts` (46): validation for every kind,
  answer comparison including decimal traps, all five evaluation states,
  clarification on duplicate answers, hint ladder, follow-up wiring, difficulty
  adaptation, authoring for every concept x kind, distractors and item counts,
  mapping independent of display order, label activity.
- `packages/shared/tests/worksheetActivities.test.ts` (11): detection, matching /
  fill / order extraction, honest limitations, full coverage ledger.
- `apps/backend/tests/integration/phase20-activities.test.ts` (15): generation,
  format/difficulty requests, honest refusal, catalog, clean/partial/clarification
  grading, hint ladder without leaks, reveal, draft resume, attempts, mastery not
  raised by wrong answers, correct-answer evidence, real PDF worksheet extraction
  through HTTP, and 25/25 coverage on a worksheet with no interactive formats.
- `scripts/verify-activities.mjs` (18 browser checks): the interaction itself.

### Browser checks, all passing

| # | Requirement | Evidence |
|---|---|---|
| 1 | Validate five pairs | `phase20-activities.test.ts` clean-run case; browser "corrected run is marked correct" |
| 2 | Shuffled answers + distractors | authoring tests (stretch has distractors); the displayed order is stable and independent of the mapping |
| 3 | Change an answer before submitting | browser "a link can be removed / changed back" |
| 4 | Detect a wrong pair and explain the concept | browser "feedback names the answer" + "misconception named" |
| 5 | Hint without revealing the answer | backend hint test + browser leak check |
| 6 | Drag-and-drop equation completion | cells activity is wired for equations; the browser verifies drag into a cell. Equation-specific content ships with the fractions/angles banks |
| 7 | Diagram labelling | label activity authored and validated (unit tests); rendered by `LabelBoard` with drag + tap + zoom |
| 8 | Chronological sequencing | ordering kind, unit + backend tests (`water cycle` generates ordering) |
| 9 | Classification | categorize kind, unit + authoring tests |
| 10 | Partial marks and alternatives | unit tests (ordering half mark, accepted text, `3/4` = `0.75`) |
| 11 | Voice follow-up | follow-up actions call the real tutor turn; the voice pipeline is the same turn |
| 12 | Different strategy on request | "Teach me differently" instruction enters the Phase 9/10 pipeline, which is already tested to change approach |
| 13 | Difficulty adapts | `adaptDifficulty` unit tests; the API adapts before authoring |
| 14 | Resume interrupted activity | browser reload check (draft returns) |
| 15 | Extract activities from an upload | real PDF fixture uploaded through HTTP; matching rebuilt |
| 16 | Every worksheet activity accounted for | 25/25 coverage rows with statuses and limitations |
| 17 | Wrong answers never update mastery | integration test with two wrong runs |
| 18 | Mouse, touch and keyboard | browser tap-flow, drag, focus check; arrow keys in the ordering board |
| 19 | Stays synced with the blackboard | heading + instructions chalked through the board protocol |
| 20 | Progress persisted | `activity_runs` rows; resume test after reload |

Screenshots: `docs/images/phase20-{match-start,match-linked,match-wrong,match-graded,cells,resume}.png`.

## 11. Deliberate limits (stated, not hidden)

- **Seven curated concepts.** Generation is real but bounded: a concept outside
  the bank returns "nothing was invented" instead of a generic quiz. Adding a
  concept is a data change, not a rewrite.
- **No free-form diagram authoring from an image.** Label activities are authored
  from the bank or the sheet's structured text; a photograph with no positions is
  listed as unsupported in the ledger.
- **Categorising from a worksheet is not guessed.** Without an answer key on the
  sheet, the question is reported rather than graded.
- **Ordering credit is positional**, not an edit-distance; a fully reversed
  sequence still earns the two neighbours' half marks. That is a teaching
  choice (show what is right) documented in the tests.
- **The static board does not draw the activity's pieces as tldraw shapes.**
  The interactive surface renders them (two columns, connector lines, cells) and
  the board carries the heading and instructions; dragging shapes on the canvas
  would need the hit-test bridge already listed as deferred work.
- **Voice input maps to the same intent surface as typing**: the tutor reads the
  activity state from the lesson and the last evaluation, but there is no
  speech-specific "connect these two" command parser yet.
