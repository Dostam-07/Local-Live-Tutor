# Phase 11: Understanding verification

> Every earlier phase could be satisfied by an answer that *looked* right. The
> tutor asked, the student replied, the answer was graded, the task closed. The
> one thing nothing checked was the difference between "I can say the words" and
> "I can use the idea". This phase adds that check, and makes the most common
> false positive in tutoring impossible: a learner saying "I get it".

---

## 1. Six levels, one task each

`packages/shared/src/verification.ts` names what understanding actually looks
like, in the order the brief uses:

| Level | What it means | How it is shown |
|---|---|---|
| recognition | recognises the idea | (a taught step, no check) |
| recall | can remember it | (a correct answer, no check) |
| comprehension | can explain it | explain in own words, spot the wrong explanation, compare two concepts |
| application | can use it | finish a half-done example, predict the next step |
| transfer | uses it somewhere new | a scenario the lesson never covered |
| mastery | consistent across sessions | the learner model's cross-session rule, never a single answer |

Each verifier declares the evidence kind a pass records (`reasoning`,
`correct_answer`, `transfer`), so a check feeds the Phase 4 ledger directly
rather than through a second heuristic.

## 2. Claims are not evidence

`isUnderstandingClaim` recognises the sentence that ends most real tutoring
conversations:

- explicit claims: "I get it", "I understand", "makes sense", "easy", "clear now";
- a bare acknowledgement ("ok", "yes", "sure") **only when the previous turn
  actually taught something**.

When a claim arrives, `decidePedagogy` returns a question with a verification
task attached. The turn's instruction is replaced by
`verificationDirective`, which states the rule in words the model cannot argue
with:

> the student claimed they understood; that claim is not evidence … do NOT say
> "great, you understand it", and do NOT move to another task in this turn.

Two guards keep this from becoming its own loop:

- **Test mode outranks it.** A test is already the assessment; no check is
  appended to an exam answer.
- **Two failed checks drop the ask** from comprehension to application, so a
  learner who cannot explain under pressure is asked to *do* instead of asked
  the same failing question again.

## 3. What a pass is worth

`judgeVerification` is deterministic:

| Verifier | Passes when |
|---|---|
| explain / spot-the-wrong / compare | at least 8 words **and** the Phase 7 reasoning rubric is met |
| complete-the-step / predict-next | the answer shows method and at least 4 words |
| apply-in-a-new-case | method **and** rubric **and** at least 10 words |

A failed check records `attempt`, which `computeMastery` treats as practice:
attempts alone cannot reach `practicing`, let alone `proficient`. A passed check
records the verifier's own evidence kind, so it moves the concept forward by
exactly one honest step.

## 4. Where it lives

- `lesson_state` gains `verification_kind`, `verification_level` and
  `verification_failures` (schema plus guarded migration), so a pending check
  survives a reload and the plan briefing says "Understanding check pending".
- `POST /api/sessions/:id/messages` judges the pending check inside the same
  evidence block that already records quiz and teach-back evidence.
- `GET /api/sessions/:id/lesson` returns the pending check; the lesson popover
  shows "Next check (comprehension): …", so the learner can see what is being
  asked and why.

![A claim turned into a comprehension check](images/phase11-check.png)

## 5. Why a task can still close on a correct answer

Phase 7 decided, deliberately, that a correct graded answer closes the current
**task** (mastery is the concept's business). Changing that now would break the
worksheet coverage guarantee: twenty-five activities must all close, and
requiring an explanation for each would stall a plan on an activity the student
can *do* but cannot yet *say*.

So the phase draws the line where it is honest:

- a **task** closes on a correct graded answer (coverage preserved);
- a **concept** cannot reach proficient or mastered without comprehension
  evidence (the verification path, teach-back, or reasoning on a graded answer);
- a **claim** closes neither.

That deviation is intentional and is recorded in the traceability table rather
than papered over.

## 6. Verification

| Claim | Proof |
|---|---|
| Six levels; a task per level; mastery has no verifier | `packages/shared/tests/verification.test.ts` (13) |
| Claims are classified, including bare acknowledgements after teaching | same file |
| A pass requires the rubric, not length | same file, judging cases |
| Recognition-level evidence can never reach mastery | same file, `computeMastery` cases |
| A claim becomes a check and adds no evidence | `apps/backend/tests/integration/phase11-verification.test.ts` (5) |
| A real explanation clears the check and records comprehension | same file |
| Two failures drop the ask to application | same file plus scenario M |
| Test mode never verifies | `packages/shared/tests/pedagogy.test.ts` (+4) |
| End to end | scenario M (5 checks) |

Current totals: shared **310**, backend **281**, frontend **108** tests;
scenarios **pass 13, gap 0, fail 0**; benchmark floor and persona parity still
pass; typecheck and placeholder guard clean.

## 7. Limits (stated, not hidden)

- **The verifier judges evidence, not truth.** A fluent, wrong explanation that
  satisfies the rubric counts as a pass for comprehension; the misconception
  detector is what catches the wrong rule, and it is arithmetic-specific today.
- **Transfer is proven once, not generally.** One unfamiliar case is evidence of
  transfer, not proof the learner can transfer everywhere.
- **Mastery is still cross-session.** Nothing in this phase speeds that up; a
  single lesson cannot produce it, by design.
- **The mock provider cannot demo real comprehension** in the automated suites.
  The tests assert the decision, the evidence kind and the record, not the
  quality of the student's prose.
