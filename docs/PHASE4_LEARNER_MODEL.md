# Phase 4 — Learner model, misconceptions and mastery

Status: **complete**. Date: 2026-12-06.

## Goal

Remember what the student actually understands, separate from what the session
happened to cover. XP stays motivational; mastery needs evidence.

## What shipped

### 1. Data model (`apps/backend/src/db/schema.ts`)

| Table | Holds |
|---|---|
| `concepts` | one row per concept (stable slug id, name, subject) |
| `concept_state` | per profile+concept: level, evidence kinds, correct/attempt counts, sessions, last practiced, downgrade |
| `evidence` | append-only ledger: kind, weight, correct flag, detail, session |
| `misconceptions` | one row per (profile, concept, rule): occurrences, sessions, first/last seen, status |

Schema + `BOOTSTRAP` + guarded migrations, so existing databases upgrade in
place.

### 2. Policy (`packages/shared/src/learner.ts`)

`computeMastery` is the single definition used by the repo, the API and the UI:

- no evidence → `unseen`
- only wrong attempts → `introduced`
- a correct answer → at most `practicing`
- two evidence kinds across two sessions, or three kinds → `proficient`
- **mastered** requires three kinds, two sessions, at least two correct, and
  reasoning or teach-back
- a failed **delayed recall** sets `downgradedAt`, which caps a mastered concept
  at `proficient`

A wrong answer is recorded as evidence kind `attempt` with weight 0 and never
counts toward mastery.

### 3. Misconceptions

Five deterministic checks fire only when the student's answer demonstrates the
wrong rule:

- adds numerators and denominators (`1/2 + 1/3 = 2/5`)
- compares denominators instead of part sizes (`1/4 > 1/2`)
- drops the second product when distributing (`2(x + 3) = 2x + 3`)
- multiplies exponents instead of adding (`x^2 * x^3 = x^6`)
- keeps the sign of the larger magnitude (`-3 + 5 = -8`)

`mergeDiagnoses` reconciles them with the model's free-text diagnosis: matching
wording marks the record `reconciled`; a model-only claim is stored with source
`model`; the deterministic rule wins when the model is silent.

Recurrence is real: the second occurrence bumps `occurrences` and adds the
session. A recurring misconception makes the pedagogy engine choose
`demonstrate` with a worked example on the next teaching turn.

### 4. Wiring

- Tutoring appends evidence after grading (wrong attempt, correct answer,
  reasoning, teach-back at 20+ words) and before the plan advances.
- A delayed recall (7+ days since last practice) is recorded as
  `delayed_recall` instead of a normal answer, so a forgotten concept downgrades.
- The context pack and the Gemini Live instruction now include the compact
  learner slice (`buildLearnerBrief`): level, evidence, and any active wrong
  rule with its recurrence count and the instruction to confront it.
- `GET /api/learner` and `GET /api/sessions/:id/learner` expose the model.
- The Progress page lists concepts with level, evidence and "Working on: <wrong
  rule>" instead of only XP.

## Measured results

| Check | Before | After |
|---|---|---|
| Repeated fraction error | no record | rule stored, `occurrences` 1 → 2 |
| Next move after recurrence | explain again | **demonstrate (worked example)** |
| One correct answer | treated as success | `practicing`, never `mastered` |
| Mastery path | untracked | 3 kinds across 2 sessions incl. teach-back → `mastered` |
| Delayed recall failure | untracked | `mastered` → `proficient` |
| Scenario C / G | gaps | **PASS / PASS** |

Test totals: shared **165**, backend **236**, frontend **102**, all passing.
Scenarios: `pass 6 | gap 2 | fail 0` (remaining: voice interruption Phase 8,
blackboard writing annotations Phase 5).

## Deliberately not done

- **Model-only science misconceptions.** The deterministic set covers five
  common math rules. Other subjects rely on the model's diagnosis, stored
  honestly as source `model`.
- **Transfer tasks and calibration.** The evidence model supports `transfer`,
  but nothing schedules a transfer item yet; that belongs to Phase 7.
- **Confidence ratings.** Not recorded; asking students to self-rate before an
  answer is a Phase 7 interaction design.

## Verification

```bash
pnpm typecheck
pnpm test
pnpm scenarios
pnpm check:placeholders
node scripts/screenshots-phase4.mjs   # needs backend + vite dev running
```

Screenshot: `docs/images/phase4-mastery.png`.
