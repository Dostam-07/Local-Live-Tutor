# Phase 10: Explanation levels and teaching styles

> Phase 9 gave the tutor seven kinds of explanation and a ledger of which ones
> failed. It always chose them for itself, and it always explained at one
> fixed depth. Phase 10 hands two controls to the learner: how deep the
> explanation goes, and what kind of teaching they want. Both are preferences
> about wording, and the phase is built so that neither can touch a fact, a
> plan, a teaching sequence or a grade.

---

## 1. Explanation levels

`packages/shared/src/levels.ts` defines five depths, simplest first:

| Level | Audience | Sentences | Beats | Vocabulary | Board |
|---|---|---|---|---|---|
| `eli5` | a bright five-year-old | 6 to 10 words | 1 | no subject terms | one drawing, 3 labels |
| `beginner` | starting from zero | 12 words or fewer | 1 | define each term once | labelled diagram, 5 parts |
| `school` | the student's grade level | clear, no clause stacking | 1 | normal subject words | diagram or number line |
| `exam` | must reproduce it under exam conditions | precise, technical welcome | 2 | full subject vocabulary | the standard diagram |
| `advanced` | comfortable, wants the whole picture | no limit, no padding | 2 | vocabulary plus origins | diagram plus the general rule |

Plus three modifiers the brief asks for: real-world examples, no technical
terminology, and "go one level deeper".

### The invariant

Every level directive carries the same sentence, and it is the phase's
strongest claim:

> The explanation level changes WORDING ONLY. The facts, the method, the worked
> result and a quiz's correct answer are fixed at every level: never change them
> to make an explanation simpler, and never call a simplified answer correct when
> the real one is different.

### Choosing a level

`effectiveExplanationLevel` is deterministic and small:

- an explicit learner choice always wins, and is reported as
  `inferred: false` (the same rule as persona and voice: a setting is never
  taken away from the learner);
- with no choice, the level starts at `school` and steps one level simpler for
  each explanation that failed on this concept, stopping at `eli5`.

The count comes from the Phase 9 ledger, so "failed" means the same thing here
as it does there. The API reports the level actually in force, not only the one
that was selected:

```json
"explanationLevel": {
  "selected": null,
  "effective": "beginner",
  "inferred": true,
  "reason": "one explanation did not land; step down one level",
  "twist": "real_world"
}
```

## 2. Teaching styles

The brief separates three axes that are easy to conflate. This phase keeps them
separate in code:

| Axis | Question it answers | Owned by | Can it change a grade? |
|---|---|---|---|
| persona | How does the tutor SOUND? | Phase 6, presentation only | no |
| approach | Which kind of explanation does this turn use? | Phase 9, chosen per turn | no |
| style | How does this learner like to be taught? | Phase 10, their choice | no |

Six styles, plus `balanced`:

| Style | Prefers, in order |
|---|---|
| The storyteller | story, analogy, real-world |
| The explorer | guided discovery, visual, real-world |
| The challenger | step-by-step, direct, visual |
| The patient guide | step-by-step, visual, analogy |
| The visual thinker | visual, step-by-step, analogy |
| The real-world connector | real-world, analogy, story |

A style is only an **ordering over existing Phase 9 approaches**. It cannot add
a teaching behaviour that does not exist, it cannot bypass a banned approach,
and it cannot change the strategy sequence. That is what makes it safe to let a
learner pick one: the benchmark's parity guarantee still holds, and the test
suite proves it (same script, all seven settings, identical strategy sequence).

### Suggesting a style

After two explanations have failed on a concept, the server computes one
suggestion: the first style (in a fixed order) whose preferred approach has not
failed yet, never the style already in use. Nothing changes until the learner
answers:

- **Use it** — `POST /api/sessions/:id/style-suggestion {action: "accept"}` sets
  the style (the server re-computes it; the client cannot name a style);
- **No thanks** — `{action: "dismiss"}` silences suggestions for the lesson.

## 3. Where the settings live

`session` gained four columns (schema, guarded migration):

| Column | Meaning |
|---|---|
| `teaching_style` | the learner's style, or null for balanced |
| `explanation_level` | their explicit depth, or null for inference |
| `explanation_twist` | real-world / no jargon / deeper |
| `style_suggestion_dismissed` | a refusal, remembered for the lesson |

Both are accepted at session creation and by `PATCH /api/sessions/:id`.
`GET /api/sessions/:id/lesson` returns the level in force and the style
suggestion, so the workspace shows what is true rather than what was requested.

![The learner's teaching settings](images/phase10-levels.png)

## 4. Verification

| Claim | Proof |
|---|---|
| Five depths, ordered, with the invariant in every directive | `packages/shared/tests/levels.test.ts` (8) |
| Styles are preferences over existing approaches only | `packages/shared/tests/teaching-style.test.ts` (8) |
| A style never changes the teaching sequence, at engine level | same file, parity cases across all seven settings |
| A style never changes the sequence through the real API | `apps/backend/tests/integration/phase10-levels-styles.test.ts` (9) |
| A depth never changes a grade | same file, fact-invariance case: the same answer is graded the same at `eli5` and `exam` |
| Suggestions appear late, never apply themselves, and respect a refusal | same file plus scenario L |
| The prompt renders depth and style, and stays byte-identical when unset | `packages/shared/tests/prompts.test.ts` (+4) |

Current totals: shared **293**, backend **276**, frontend **108** tests;
scenarios **pass 12, gap 0, fail 0**; benchmark floor and persona parity still
pass; placeholder guard clean; typecheck clean.

## 5. Limits (stated, not hidden)

- **The provider is still the mock in these tests.** Level and style are proven
  at the decision, API and prompt layers; the wording itself is only checked for
  the directives it must contain, not for quality. The real-model row remains
  unverified (see `docs/eval/REAL_MODEL_ATTEMPT.md`).
- **Style is a preference, not a guarantee.** If every approach a style prefers
  has already failed, the engine falls through to another approach rather than
  repeating one. The popover shows the approach actually used.
- **The "challenger" style has no difficulty ladder of its own.** It reorders
  explanations and asks for justification; raising task difficulty remains a
  Phase 15 director concern.
- **No app-wide default yet.** Style and depth are per lesson. A default would
  belong in Settings together with subject defaults; it is not built, and there
  is no control pretending otherwise.
