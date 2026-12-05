# Phase 3 — Pedagogy engine and Socratic policy

Status: **complete**. Date: 2026-12-06.

## Goal

Move the teaching decision out of prompt prose and into deterministic code, so
the strategy sequence is testable, cannot be re-planned by the model, and cannot
change when the persona changes.

## What shipped

### 1. `packages/shared/src/pedagogy.ts` — the engine

- `decidePedagogy(state, signals)` returns one action: `explain`, `demonstrate`,
  `question`, `hint`, `challenge`, `correct`, `assess` or `recap`, plus the
  assistance rung, hint level, modality, and a reason.
- Assistance ladder, enforced in code:
  `encourage -> guiding_question -> contextual_hint -> smaller_steps ->
  similar_example -> explain`, capped per help level
  (socratic: contextual hint, hints: smaller steps, step-by-step: similar
  example, direct: explain).
- `applyGradedOutcome(state, outcome)` updates the ladder after grading, kept
  separate because grading happens after the turn is generated.

### 2. Two policies that used to be prompt advice

- **Correct-answer probe.** A correct answer that is a bare result ("5/12",
  "twelve", "2+2") does not close the task. The next turn asks for the reasoning
  (`probe: true`, `state.probeCount = 1`). One probe only; a second unsupported
  answer is accepted so the loop cannot spin.
  `classifyAnswerSupport` decides this from the student's own words.
- **Rephrase policy.** Each confusion or "say that again" increments the
  rephrase counter. The third request changes the representation (visual,
  worked example, or analogy) instead of repeating the same explanation.
  `changeModality` is recorded so the UI and tests can see it.

### 3. Persistence

`lesson_state` gained `assistance_rung`, `rephrase_count`, `probe_count` and
`modality` (schema + guarded column migrations), so a page reload resumes the
ladder where it was instead of starting over.

### 4. Orchestrator, prompts, voice

- `decideFromSnapshot` now delegates the action to the engine and only resolves
  which plan task it applies to. The model's `strategy` field is overwritten with
  the decision, not merged.
- The briefing renders the rung instruction (`assistanceInstruction`), the probe
  requirement, and the representation, so the model is told what to DO rather
  than what sequence to choose.
- The system prompt no longer prescribes the ladder: `ESCALATION_BY_HELP_LEVEL`
  now states the ceiling only and says the action comes from the decision block.
  Rule 4 states that the decision wins over the intent heuristics.
- The Gemini Live adapter now receives the same plan briefing and document brief
  as the text path (the Phase 1 known limit).

### 5. UI

The tutor dock shows the move chosen in code for the last turn
(`Move: demonstrate · similar example`), read from `GET /lesson` so it reflects
the engine even when the reply was streamed.

## Measured results

| Check | Before | After |
|---|---|---|
| Confusion x3 | same advice repeated | hint, hint, **demonstrate via visual** |
| Correct bare answer | task closed | task stays open, **probe** asks for reasoning |
| Persona changes strategy | untested | identical sequence (6 personas, engine test; 2 personas, API test) |
| Scenario B (`strategy-change`) | gap | **PASS** |
| Scenario E (`persona-strategy-parity`) | gap | **PASS** |

Test totals: shared **147**, backend **225**, frontend **102**, all passing.
Scenarios: `pass 4 | gap 4 | fail 0` (remaining gaps: misconceptions Phase 4,
voice interruption Phase 8, writing annotations Phase 5, mastery Phase 4).

## Deliberately not done

- **A separate `challenge` trigger.** The strategy exists and the model can be
  told to raise difficulty, but no signal selects it yet. It is driven by the
  learner model in Phase 4 (mastery + difficulty).
- **Socratic probing of every answer.** Only unsupported answers are probed;
  probing supported answers would tax students who already showed their work.
- **Real-model persona parity.** The engine is persona-blind by construction and
  the mock path proves the sequence; wording parity across real models is the
  Phase 8 benchmark.

## Verification

```bash
pnpm typecheck
pnpm test
pnpm scenarios
pnpm check:placeholders
node scripts/screenshots-phase3.mjs   # needs backend + vite dev running
```

Screenshot: `docs/images/phase3-strategy.png`.
