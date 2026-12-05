# Phase 7 — Activity engine v2

**Goal:** activities come from the material, every activity is attempted and
closed, and a long worksheet resumes where the student stopped.

## What changed

### 1. Five new exercise kinds

The catalog used to hold three shapes (label a diagram, move the numbers, run a
scenario). A worksheet mostly asks for the other five, so they now exist as data
plus deterministic scorers in `packages/shared/src/exercises.ts`:

| Kind | Shape | Scoring |
|---|---|---|
| `matching` | pairs plus optional distractors | every left item must point at its own pair |
| `ordering` | items stored in the correct order | every position must match |
| `fill_blank` | `{{blankId}}` template plus accepted answers | case and punctuation insensitive, synonyms allowed |
| `numeric_steps` | one step per operation, each with its own answer | every step, not just the final answer |
| `short_answer` | rubric criteria plus a minimum word count | one point per criterion evidenced; below the word count nothing scores |

Each has a built-in exercise (`cell-parts-match`, `water-cycle-order`,
`photosynthesis-fill`, `fraction-steps`, `photosynthesis-explain`), a UI
interaction in `features/exercises/NewExerciseKinds.tsx`, and unit tests in
`packages/shared/tests/exercise-kinds.test.ts`.

Display order is deterministic (`deterministicShuffle`), so a reload never
reshuffles an ordering task under the student.

### 2. Exercises generated from the document

`packages/shared/src/activityEngine.ts` reads the structured document and emits
exercises from shapes that are actually there, each labelled with its source:

| Source | Rule | Produces |
|---|---|---|
| `table` | a 2-column table with 3+ body rows (header row skipped) | `matching` |
| `list` | 3-8 lines that are numbered or start with a sequence word | `ordering` |
| `definition` | an "X is/are/means Y" sentence | `fill_blank` |
| `arithmetic` | `a/b + c/d` or `ax + b = c` in the activity text | `numeric_steps` |
| `rubric` | an open question plus 2+ stated objectives or rubric lines | `short_answer` |

Two properties make this honest: a generator whose shape is missing returns
`undefined` (nothing is invented), and every id is derived from the document and
the content (`gen-<title>-<kind>-<seed>`), so the same upload always produces the
same exercises. `GET /api/sessions/:id/activities` now returns them alongside the
activities, and the worksheet tracker shows a **Practise** button on any activity
that has one.

### 3. Coverage: every activity is closed

A task now has three closed states, not one:

- `done` — a correct, reasoned answer;
- `needs_review` — three honest attempts without a correct step (`MAX_TASK_ATTEMPTS`);
- `pending` / `in_progress` remain open.

`planComplete()` and `isClosedTask()` live in shared code, so "are we finished"
has one definition. The orchestrator moves to the next **unclosed** task and
never lets a parked task stall the plan; the briefing lists parked tasks by name
so they are revisited rather than silently dropped.

### 4. Sections and resume points

`lesson_tasks.section` stores the worksheet part a task came from. The plan
snapshot exposes `resumeAt` (1-based), `resumeSection` and `complete`, and the
briefing states them:

```
- Section: Part 2
- Coverage: 1 done, 1 in progress, 1 pending, 1 needing review.
- Resume point: task 3 of 4 (section: Part 2)
- Parked for review (closed, revisit at the end if time allows): "Activity 2"
```

The worksheet tracker marks that row **You are here**, read from the plan on page
load, not only after a turn.

### 5. Oral reasoning rubric

`packages/shared/src/rubric.ts` scores a spoken answer against four criteria:
names the idea, gives the reason, shows the method, adds something. An answer
records `reasoning` evidence only when it meets three of the four and is at least
eight words; otherwise it is `correct_answer` or `attempt`. This replaces the old
"longer than a bare result" heuristic, which let "5/6 because I said so" count.

## Exit tests

| Exit test | Where | Result |
|---|---|---|
| 25-activity worksheet ends with 25 closed | `apps/backend/tests/unit/lesson-coverage.test.ts` (real SQLite) | 25 tasks, 25 closed, `complete: true`, one attempt each |
| Restart resumes at the right activity | same file, fresh `LessonOrchestrator` on the same DB | after 7 closed tasks: `resumeAt 8`, section `Part 2`, current "Activity 8" |
| No auto-solve unless requested | same file | teaching, hint, explanation and diagnostic turns leave the task open |
| A failing task does not stall | same file | after `MAX_TASK_ATTEMPTS` wrong answers: `needs_review`, plan moves on |
| Worksheet exercises exist over HTTP | `apps/backend/tests/integration/phase7-activities.test.ts` | 25 activities, 25 planned tasks, `numeric_steps` generated from `2/3 + 1/4` |
| Scenario J | `pnpm scenarios` | pass |

## Measurements

| Check | Result |
|---|---|
| Typecheck | shared, backend, frontend clean |
| Tests | shared **230**, backend **257**, frontend **108** — all passing |
| Scenarios | `pass 9 | gap 1 | fail 0` (new scenario J; only D voice interruption remains, Phase 8) |
| Placeholder guard | clean |
| 25-activity plan | 25 tasks, 25 distinct ids, resume 1 |
| Generated exercises on worksheet-25 | 1 (`numeric_steps`, from `2/3 + 1/4`) |
| Screenshots | `docs/images/phase7-coverage.png` (vision-checked), `docs/images/phase7-exercise.png` |

## Honest limits

- **Generators are rule-based and narrow.** A table, numbered list, definition
  sentence, arithmetic expression or stated rubric produces an exercise; prose
  without those shapes produces none. No model is asked to invent exercises, and
  a document with no matching shape simply keeps tutor-led activities.
- **PDF tables are not tables.** Text PDFs have no table structure, so `matching`
  comes from DOCX/PPTX table blocks and from tests that build the structured
  document directly.
- **Sections come from the extractor.** A worksheet without headings has one
  section, so the resume point is an activity number rather than a named part.
- **`needs_review` is a parking space, not a scheduler.** Parked tasks are listed
  in the briefing and can be revisited, but nothing automatically returns to them
  and there is no spaced-repetition queue yet.
- **The rubric reads wording, not truth.** It detects the shape of an explanation;
  a fluent wrong explanation still needs the Phase 4 misconception rules to be
  caught.
- **The frontend tracker's tick boxes and the lesson plan are separate records.**
  A task closed by the tutor does not tick the student's worksheet box
  automatically.
