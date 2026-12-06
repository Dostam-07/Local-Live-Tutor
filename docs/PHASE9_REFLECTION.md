# Phase 9: Teaching reflection

> Phase 3 gave the tutor a ladder: after two failed rephrasings it changes the
> representation. That policy had no memory. It knew the current turn's signal,
> not which *kind* of explanation had already been tried on this concept. A model
> could therefore explain something, watch it fail, and explain it again with
> different words: technically a new turn, pedagogically the same failure.
>
> Phase 9 adds the missing loop. Before deciding the next action, the tutor
> judges its own last teaching move from signals it already has, records the
> verdict, and is then forbidden from reusing an approach that failed.

---

## 1. What it decides

`reflectOnTurn` (`packages/shared/src/reflection.ts`) is pure, deterministic and
persona-blind. Inputs are the student's message, the teaching move being judged
(the last turn's approach, strategy, rung and modality), earlier failed attempts
on the same concept, and, when the turn is generated, the grading result.

Outputs:

| Field | Meaning |
|---|---|
| `landed` | `landed` (the task closed), `partial` (right answer, no reasoning), `failed`, `unknown` |
| `evidence` | codes only: `answer_correct`, `answer_wrong`, `answer_unsupported`, `confusion_expressed`, `repeat_requested`, `probe_answered`, `probe_missing`, `task_closed` |
| `failureLikely` | `representation`, `wording`, `prerequisite`, `attention` |
| `tried` | approaches already attempted on this concept |
| `nextApproach` | the approach that must be used now |
| `mustChange` | the last move failed, so the same approach may not be reused |
| `escalateToDiagnostic` | three distinct approaches failed: stop explaining, isolate the prerequisite |

No private reasoning is produced, stored or shown. The ledger row is a decision,
the evidence codes that justified it, and the recommendation.

### The seven approaches

`direct`, `step_by_step`, `analogy`, `story`, `visual`, `real_world`,
`guided_discovery`. Each maps to a board representation
(`approachModality`) and to one instruction the model receives
(`approachInstruction`), so an approach cannot be added without a way to render
it.

The next approach is chosen by a priority list that depends on why the last one
failed: confusion after words goes to a drawing first, "explain it another way"
goes to a different frame, and after three distinct failures nothing is offered
at all.

## 2. What it refuses to do

The verdict can only **ban**. `decidePedagogy` still chooses the strategy, and
`decideFromSnapshot` still owns the task. This matters:

- reflection never picks "ask a question" or "skip the task";
- an explicit "just tell me the answer" outranks an escalation to diagnosis;
- test mode outranks every reflection rule (its hint clamp runs later, still);
- a bare "hint again" with no pending explanation is not a failed explanation, so
  the Phase 3 ladder (two rephrasings, then a representation change) is
  untouched. Scenario K asserts exactly that.

## 3. Storage

`reflection_events` (schema, bootstrap DDL and guarded migration):

| Column | Purpose |
|---|---|
| `session_id`, `profile_id`, `concept_key`, `task_id`, `turn_index` | where the move happened |
| `approach`, `strategy`, `modality`, `rung` | what was actually done |
| `landed`, `evidence`, `failure_likely` | what happened next |
| `repeat_blocked`, `recommended`, `summary` | what the tutor must do now |

`ReflectionRepo.failedApproaches` walks newest to oldest and **stops at the first
`landed` row**: progress resets the ban list. A row is also written when a task
closes, so a concept that was eventually solved does not keep a stale ban.

## 4. Enforcement

Three layers, each doing a different job:

1. **Decision layer (authoritative).** `decidePedagogy` will not return a banned
   approach; after three failures it returns a diagnostic question instead of an
   explanation.
2. **Prompt layer.** `renderReflectionBrief` adds at most 400 characters:
   the verdict, the ban list, the approach to use, and "do not restate the
   explanation that failed, in any wording".
3. **Gate layer (repair, not block).** The eleventh quality check,
   `no_repeat_explanation`, compares the new explanation with the one that failed
   (Jaccard over word bigrams, threshold 0.85) and asks for one repair when a
   reworded copy slips through. It is repair-severity on purpose: a text
   similarity threshold is evidence, not proof, and it must never replace a
   lesson with a fallback turn.

## 5. API and interface

`GET /api/sessions/:id/lesson` now returns `reflection`:

```json
{
  "landed": "failed",
  "summary": "the board drawing (turn 2) did not land (the student said they are confused); switch to analogy",
  "tried": ["visual", "direct"],
  "nextApproach": "analogy",
  "attempts": 2
}
```

- The move chip reads `Move: demonstrate · analogy · similar example`.
- The lesson popover gains a read-only "How the last move went" block: the
  approach, the verdict in words, and the approaches that will not be reused.
- Both survive a reload: the workspace reads the plan once on open, so a student
  returning to a lesson sees what has already been tried.

![The reflection verdict on the board](images/phase9-reflection.png)

## 6. Verification

| Claim | Proof |
|---|---|
| Verdicts are correct and repeatable | `packages/shared/tests/reflection.test.ts` (19 cases incl. determinism) |
| Bans, clearing and escalation on a real database | `apps/backend/tests/unit/reflection-ledger.test.ts` (6) |
| The API reports it and the approach really changes per turn | `apps/backend/tests/integration/phase9-reflection.test.ts` (4) |
| A reworded repeat is caught, a new approach is not | `packages/shared/tests/quality.test.ts` (+4) |
| The Phase 3 ladder is unchanged | scenario K `ladder-intact` |
| End to end, with a board | scenario K (5 checks) |

Current totals after this phase: shared **273**, backend **267**, frontend
**108** tests; scenarios **pass 11, gap 0, fail 0**; placeholder guard clean;
typecheck clean.

## 7. Limits (stated, not hidden)

- **No prerequisite graph yet.** After three failed approaches the tutor asks a
  diagnostic question, but it cannot look up *which* earlier concept is missing.
  That is Phase 12.
- **Approaches are chosen per turn, not per learner.** A student cannot yet pick
  "teach me like a storyteller" and have it persist; that is Phase 10.
- **The ledger is keyed on the concept title** (or the task's concept field), not
  on a normalised concept id. Two differently worded titles for the same idea are
  two ledgers. Phase 12's graph is the fix.
- **Similarity is lexical.** A genuinely different explanation that reuses the
  failed one's sentences will be caught; a paraphrase that shares no wording will
  not be. The decision layer, not the gate, is the guarantee.
- **Hints and questions are not reflected on.** The ladder already covers them;
  only explanation turns enter the ledger.
