# Phase 6 — Persona, voice and teaching modes

**Goal:** separate *delivery* from *pedagogy*, and add the four lesson modes the
brief asks for. A persona changes how the tutor sounds. It never changes what the
tutor decides to teach, and it never changes the help ceiling.

## What changed

### 1. Delivery settings (presentation only)

| Setting | Field | Where it is used |
|---|---|---|
| Six base personas | `tutorPersona` | `personaBlock()` in the system prompt |
| The student's own style notes | `customPersonaText` (≤ 400 chars, new) | appended to the system prompt as style-only instructions |
| Speaking rate | `speakingRate` (0.5 .. 1.6, new) | `SpeechQueue` browser utterance rate (was hard-coded 0.94) |
| Voice accent | `voiceAccent` (new, e.g. `en-GB`) | `utterance.lang` fallback when no pinned voice matches |
| Per-subject defaults | `subjectDefaults` (new) | `POST /api/sessions` applies `persona`, `helpLevel`, `mode` when the request did not name them |

`customPersonaText` is rendered with an explicit constraint:

> Follow it for wording, warmth and pacing ONLY. It never changes the teaching
> decision, the help-level ceiling, factual accuracy or safety; when it conflicts
> with any of those, they win.

That constraint is the reason a persona cannot lower the bar: the decision block in
the prompt is written by `decidePedagogy()`, and the persona block is one paragraph
below it.

### 2. Four new modes

`SESSION_MODES` now has eight entries: `learn`, `homework`, `practice`, `review`,
plus

| Mode | Rule enforced in code |
|---|---|
| `test` | No hint, no explanation, no worked demonstration, no reveal. A graded answer still gets feedback. |
| `revision` | Starts from recorded misconceptions and due material; a recurring wrong rule still forces `demonstrate`. |
| `teach_back` | A student explanation of ≥ 12 supported words is graded as reasoning (`assess`) and stored as `teach_back` evidence. |
| `explore` | A genuine tangent is answered for one beat and never graded. |

Every mode shares the same lesson plan, the same ladder, and the same learner
model. A mode is a constraint on the allowed actions, not a second teaching engine.

### 3. Test mode is enforced twice, deliberately

1. **In the pedagogy engine.** `decidePedagogy()` sees `mode` and, after grading a
   submitted answer, returns a `question` with `hintLevel: 0`. A request for the
   answer, a request for a hint, and a third confused request all land on the same
   move: *show me your own attempt*. A wrong answer in test mode is marked wrong
   without advancing the hint ladder.
2. **After the quality gate.** A repair can still emit a hint. The final clamp in
   `tutoring.ts` keeps the turn's quiz, grading and board work, and strips only
   `hint_level`, `answer_revealed` and a `hint` response type.

### 4. The quality gate is now ten points

New blocking check `mode_compliance`: in test mode a hint response, a hint level
above 0, or `answer_revealed` fails the turn. Progress page copy, the coaching
checklist comment and the writing prompt now say "ten".

### 5. The board's lesson popover

- A **Mode** select (all eight modes, human labels in `MODE_LABELS`).
- Fixed a real positioning bug found while capturing this phase's screenshots:
  the popover is `position: fixed` but an ancestor's backdrop filter made it
  position against that ancestor, so it rendered at `x = 2410` on a 1440-wide
  viewport (off-screen). It is now portalled to `document.body`; measured box
  `x = 1078, y = 11, 248 × 550`, fully in the viewport, Escape still closes it.
- Panel height raised from 356px to `min(70vh, 560px)` so all controls fit without
  an internal scroll on a 1000px-tall viewport.

## Exit tests

**Persona parity, six personas, one script** — `packages/shared/tests/persona-parity.test.ts`
(5 tests). Same eight-message script through `decidePedagogy()` for `friendly`,
`calm`, `sweet`, `sarcastic`, `genz`, `strict`:

- identical strategy sequence, stages, rungs;
- identical coverage (≥ 3 distinct moves);
- identical rendered move instruction per turn;
- the system prompt differs **only** inside the persona block (strip that
  persona's guidance line and the remaining prompt is byte-identical);
- every persona keeps the Socratic and safety invariants.

**Test mode cannot leak an answer** — `packages/shared/tests/modes.test.ts` (14
tests) and `apps/backend/tests/integration/phase6-modes.test.ts` (8 tests). Through
HTTP, three escalating requests (`hint please`, `just give me the answer`,
`explain it fully`) produce `hintLevel 0`, `answerRevealed false`, and never a
`hint` response; a lesson switched to test mode mid-session stops hinting from the
next turn.

## Measurements

| Check | Result |
|---|---|
| Persona parity (6 personas × 8-turn script) | identical sequences and coverage |
| Persona prompt difference | only the persona block |
| Test mode, three direct requests | 0 hints, 0 reveals |
| Test mode switched mid-lesson | hint level 1 → 0 on the next turn |
| `quality.score` | now out of 10 (`10/10`) |
| Typecheck | shared, backend, frontend clean |
| Tests | shared 193, backend 248, frontend 108 — all passing |
| Scenarios | `pass 8 | gap 1 | fail 0` (A–C, E–I pass; D voice interruption remains Phase 8) |
| Placeholder guard | clean |
| Screenshots | `docs/images/phase6-modes.png`, `docs/images/phase6-persona.png` |

## Honest limits

- **Persona wording parity against a real model is not measured here.** The mock
  provider is deterministic, so this phase proves the *decision* parity and the
  *prompt* structure. Wording parity across real models is the Phase 8 benchmark.
- **`explore` is bounded by prose, not by a detector.** The engine keeps the plan
  and refuses to grade a tangent, but "one beat then back to the task" is prompt
  guidance; nothing measures the tangent's length.
- **`revision` reuses the misconception and learner data, not a spaced-repetition
  scheduler.** Due-card selection is Phase 7 work.
- **Accent selection depends on the OS voices.** If the requested tag has no
  installed voice, the browser falls back to its default for the lesson language;
  the UI does not claim a specific voice was loaded.
- **`teach_back` grades shape, not truth.** The backend judges that an explanation
  is substantial and supported; a confidently wrong-but-fluent explanation is
  caught only by the misconception rules (Phase 4), not by a fact checker.
