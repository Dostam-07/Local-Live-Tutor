# Phase 12: The learner twin, prerequisites and controls

> Phase 4 recorded what a learner showed, one concept at a time. It could say
> "fraction addition is at *practicing*", but not the thing a tutor actually
> needs before teaching: **is the idea underneath this one there?** Phase 12
> adds that layer and, just as importantly, the line between "we know" and "we
> are guessing".

---

## 1. The prerequisite graph

`packages/shared/src/knowledgeGraph.ts` seeds about forty edges across maths,
science, English, history and geography, for example:

```
fractions -> numerator and denominator -> equivalent fractions -> fraction addition
                                                                 -> fraction word problems
multiplication -> equivalent fractions        (supporting)
percentages -> percentage change
forces -> newtons laws -> momentum
```

Edges are curriculum content, so they live in code where they can be reviewed
and diffed. The graph is walked breadth-first, nearest prerequisite first,
depth-capped and cycle-safe (`prerequisitesOf`).

**Deliberate deviation from the plan.** The plan proposed a `concept_edges`
table. It is not built: the graph is static curriculum content, not learner
data, and a table would imply editable rows nobody edits. What *is*
learner-specific is derived, not stored: whether each prerequisite has evidence
for this student, and how strong that evidence is.

## 2. Only evidence can call a prerequisite weak

`diagnoseRootCause` walks the chain against the learner's own record and returns
the **deepest** weak prerequisite, with the chain and the evidence that
justified it. Two rules keep it honest:

- a prerequisite with **no evidence at all is "unknown", never weak** — the
  system does not get to invent a gap;
- "weak" means the learner's own work shows it: zero correct attempts, an active
  misconception, or a level at or below `practicing`.

The orchestrator runs this before teaching a task for the first time. When it
finds a weak prerequisite, the turn becomes a question about the earlier idea
instead of an explanation of the advanced one, and the reason is written into
the lesson state:

```
the learner's record shows "Equivalent fractions" is weak; check that before teaching this task
```

A generic "teach me X" cannot skip this. An explicit "just tell me the answer"
still can, and the plan is never rewritten: the redirect lasts one turn and the
open task stays open.

## 3. Retention and confidence

Both are derived from the ledger, not asked of a model:

- **Retention** (`retentionEstimate`) is exponential decay with a 14-day
  half-life from the last recall, capped at 0.3 when a delayed recall failed
  since. It reports `dueForReview` and whether it is based on a recall, a
  practice, or nothing.
- **Confidence calibration** compares claims of understanding (counted by Phase
  11, never as evidence) with checks that actually demonstrated it. It says
  nothing until there are two claims, and it never gates progress.

## 4. What the learner sees and controls

`GET /api/learner/graph` returns, per concept, its prerequisite chain with
levels, evidence flags and retention, plus the calibration rows.

The progress page gains **What this builds on**: each tracked concept, its
prerequisites as chips (green when mastered, amber when evidenced and weak,
grey and labelled *unknown* when there is no evidence), any root-cause sentence,
the confidence line, and a **Forget my learning history** control that requires a
second, explicit confirmation.

`DELETE /api/learner/history?confirm=true` erases the profile's evidence, derived
state, misconceptions and concepts. Without `confirm=true` it refuses.

![What this builds on](images/phase12-prerequisites.png)

## 5. Verification

| Claim | Proof |
|---|---|
| The graph is a real, cycle-safe, depth-capped structure | `packages/shared/tests/knowledge-graph.test.ts` (13) |
| A prerequisite with no evidence is never called weak | same file; integration test; scenario N `no-invented-gap` |
| The deepest weak prerequisite is chosen, with its chain | same file, diagnosis cases |
| Retention decays and is capped after a failed recall | same file |
| Calibration needs at least two claims and compares them with evidence | same file |
| A weak prerequisite is taught first, through the real API | `apps/backend/tests/integration/phase12-knowledge-graph.test.ts` (6), scenario N |
| History deletion requires confirmation and is complete | integration test, two cases |
| The UI shows unknown vs weak honestly | `docs/images/phase12-prerequisites.png` (vision-checked) |

Current totals: shared **323**, backend **287**, frontend **108** tests;
scenarios **pass 14, gap 0, fail 0**; benchmark floor and persona parity still
pass; typecheck and placeholder guard clean.

## 6. Limits (stated, not hidden)

- **The graph is seeded by hand.** It covers the concepts in the bundled
  fixtures and the four core subjects; a topic outside it simply has no
  prerequisites, and the tutor teaches it as before.
- **Prerequisite names must match.** The lookup normalises case and punctuation,
  but "equivalent fractions" written as "equivalent fraction" is a different
  node. A concept-id map is the next step if this becomes a nuisance.
- **A redirect is one turn.** The engine checks the prerequisite before teaching,
  not before every turn; if the learner ignores it, the lesson continues.
- **Calibration is a comparison, not a judgement.** It is never shown as a
  ranking, never blocks progress, and needs two claims before it says anything.
- **No automatic graph promotion.** Repeated co-failure does not create new
  edges; that would be inventing curriculum from statistics, and it is not built.
