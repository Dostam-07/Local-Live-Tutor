# Phase 16: The mistake museum, reverse teaching and the forecast

Three learner-model capabilities that share one rule: **nothing is claimed
without evidence.** A mistake is retired by an answer, not by time; a
six-axis score does not invent accuracy; a forecast names an unknown
prerequisite as unknown rather than weak.

---

## 1. The mistake museum

Wrong rules were already stored (`misconceptions` with occurrences and the
sessions they appeared in). Phase 16 gives each one a **schedule**:

| Field | Meaning |
|---|---|
| `next_due_at` | when this rule should be tested again |
| `resurfaced_count` | how many times it has been raised since it was recorded |
| `overcome_at` / `overcome_evidence` | the answer that retired it, and when |

`packages/shared/src/museum.ts` owns the arithmetic: `nextDueAt` spaces checks
at **1, 3, 7 and 14 days**, `isDue` compares against the clock, and
`dueForResurfacing` picks the most overdue rule rather than the newest.

When a rule is due and the lesson is teaching (not paused, not detouring, and no
verification pending), the orchestrator adds
`MISTAKE MUSEUM: ... Ask: <question> ... only a correct, reasoned answer can
retire it` to the turn briefing and marks the rule as raised, so it is not
repeated every turn.

**Retiring a rule is guarded twice.** `markOvercome` refuses a wrong answer and
refuses an answer shorter than four words ("5/6" is not evidence), and
`POST /api/learner/museum/:id/overcome` refuses anything the guard rejects with
a 400. The museum cannot be emptied by clicking.

`GET /api/learner/museum` returns the records plus `{active, due, overcome}`.
The progress page shows the open rules, the concept, how many times each was
seen, and the next check date, with retired rules kept as a record rather than
deleted.

## 2. Reverse teaching, six axes

`assessTeachBack` in `rubric.ts` scores the student's own explanation on six
axes: **accuracy, completeness, clarity, structure, example, awareness**. Each
axis returns a verdict (`shown`, `partial`, `missing`, `unverified`) and the
reason in the student's own text.

The honesty rule lives in the accuracy axis: it is `unverified` unless the
caller passes the graded result. A cue-based "accuracy" score would be a guess
dressed as a grade, so the axis says it was not checked instead.

The assessment is attached to the turn response and stored on the lesson
(`lesson_state.teachback`), so a reload still shows what was said. The
workspace renders it as "Your explanation: developing (4 of 6)" with the six
axis lines and one concrete next step, chosen from the weakest missing axis.

## 3. The forecast

`predictNextConcepts` ranks the seeded curriculum for one learner:

- **ready** - every prerequisite is at least proficient (or there is nothing
  before it);
- **practise** - the concept itself has evidence but is not solid yet;
- **needs-prerequisite** - a prerequisite is weaker than proficient *and has
  evidence*, or a prerequisite has never been practiced (named as unknown, not
  weak), with the blocker spelled out.

The result is capped per bucket so the card shows a mix rather than eight
starting points, and `GET /api/learner/forecast` exposes it. The progress page
renders "What to work on next" with a readiness chip and a reason per concept.

This is a rule-based forecast over the learner's own evidence. There is no
trained model behind it, and the docs say so rather than implying prediction.

## 4. Verification

| Claim | How it is proven |
|---|---|
| Scheduling, due selection and the retire guard are pure and tested | `packages/shared/tests/museum.test.ts` (7) |
| A repeated wrong rule gets a record and a due date | `phase16-museum.test.ts`, scenario R `museum-records` |
| A wrong answer and a bare result are both refused | `phase16-museum.test.ts`, scenario R `museum-guard` |
| A correct, reasoned answer retires the rule and keeps the evidence | `phase16-museum.test.ts`, scenario R `museum-retires` |
| A due rule is raised on the next turn and rescheduled | `phase16-museum.test.ts` (due date set directly in the test database) |
| Six axes, with accuracy unverified unless graded | `tests/teachback-forecast.test.ts`, `phase16-museum.test.ts`, scenario R |
| The assessment survives a reload | `lesson_state.teachback`, lesson GET, the workspace card |
| The forecast ranks from evidence and calls unknown unknown | `tests/teachback-forecast.test.ts`, `phase16-museum.test.ts`, scenario R |
| A learner can see both | `docs/images/phase16-mistake-museum.png`, `phase16-forecast.png`, `phase16-teach-back.png` |

Totals after this phase: shared **381**, backend **313**, frontend **108**;
scenarios `pass 18 | gap 0 | fail 0`.

## 5. Limits (stated, not hidden)

- **Resurfacing needs a lesson on the same concept.** The museum is checked
  against the open task's concept, so a due rule about fractions is not raised
  in a poetry lesson.
- **No notification and no dedicated review session.** Nothing says "you have
  three rules due"; the resurfacing happens on the next turn of a matching
  lesson.
- **The six axes read wording, not truth.** Completeness, clarity, structure,
  example and awareness are cue-based; accuracy is only as good as the grader
  that supplied it. A well-written wrong explanation can score 5 of 6 with
  accuracy `unverified`.
- **The forecast is per concept, not per skill,** and it only ranks the seeded
  curriculum (about 40 edges); a concept outside the seed is not forecast.
- **Retired rules stay retired.** There is no "it came back" path: if a
  misconception is recorded again after being retired, it is a new record, and
  the old evidence stays as it was.
