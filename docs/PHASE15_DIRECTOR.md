# Phase 15: The lesson director and learner control

Two changes, one file each way. The action space grows from eight to fourteen,
and pause, detour and return become state the lesson actually holds rather than
a convention inside a prompt.

The rule that keeps it honest: **the director refines, it never overrides a
safety rule.** Test mode, a pending understanding check and a prerequisite
redirect are returned untouched. Every new action is reachable from evidence
the tutor already has, and each is proved by a test that shows the action it
replaces.

---

## 1. Fourteen actions, each with a purpose

`LESSON_STRATEGIES` in `packages/shared/src/lesson.ts` now names fourteen
actions; `STRATEGY_PURPOSE` in `director.ts` states what each one is for, and
`strategyInstruction` says how to do it.

| Action | Chosen when | Replaces |
|---|---|---|
| `diagnose` | a wrong rule survived a counter-example and the task has two attempts | `demonstrate` again |
| `worked_example` | the student is stuck, the assistance ladder is at its ceiling and two attempts are spent | another `hint` |
| `compare` | three attempts and a hint have not closed the task | a fourth `hint` |
| `summarize` | a section ended and the plan continues, with two tasks already done | asking the next question cold |
| `transfer` | the plan is covered and the engine wanted one more question | one more question in the same shape |
| `pause` | the learner paused | teaching through the pause |

The eight from Phase 3 are unchanged and are still chosen first; the director
only sees the result. That is why the Phase 3 ladder, the Phase 6 test-mode
clamp and the Phase 11 verification gate keep their tests: the director's
earlier drafts broke them, the rules were narrowed, and the narrowing is what
the tests now pin down.

## 2. Pause, detour and return as lesson state

`LessonControlState` lives on `LessonState.control` and is stored in one JSON
column (`lesson_state.control`):

```
{ status: "running" | "paused" | "exploring",
  topic?, sinceTurn, trail: [{ concept, startedAtTurn, status: "open" | "closed" }] }
```

- `pause` → `status: "paused"`, and the next decision is `pause` with the
  briefing line `LEARNER CONTROL: PAUSED. Do not teach, hint, quiz or reveal`.
- `explore` → `status: "exploring"` with the topic; the next decision is
  `explain` with the reason `curiosity trail: <topic>`, and the briefing says to
  answer in one turn and hand the task back.
- `return` → every open entry becomes `closed`, `status` returns to `running`,
  and the briefing names what was explored so it is not re-taught.

Starting a second detour closes the first rather than erasing it: the trail is
the record of what was explored off the plan, capped at 30 entries.

**The plan never moves under a control action.** There is no path in
`applyControl` that touches `lesson_tasks`; the tests assert the current task id
and the coverage counts are identical before and after a detour.

## 3. What the learner sees

The lesson settings popover gains a **Lesson control** block:

- running: `Pause lesson`, and an input plus `Detour` button;
- paused: `Resume lesson`;
- exploring: "Off the plan: <topic>", `Back to the plan`, and the last three
  explored topics.

The header shows an "Off the plan: <topic>" / "Paused" chip while the state is
not running. The popover's height was raised after a vision check found the
control block pushed the Style select out of view.

Screenshot: `docs/images/phase15-lesson-control.png`.

## 4. A fixture bug this phase exposed

The scripted provider answered every "teach me X" with a hardcoded
photosynthesis explanation, so a fractions lesson chalked
`sunlight + water + CO2 -> glucose + O2`. A scripted provider cannot know the
facts of an arbitrary topic, so it now teaches the *structure* of an
explanation and names the topic, without inventing subject content. This is the
same class of defect as Phase 13's fractions answer to "explain
photosynthesis": the fallback is what the screenshots and the scenarios show, so
it must not claim knowledge it does not have.

## 5. Verification

| Claim | How it is proven |
|---|---|
| Fourteen actions, each with a purpose and an instruction | `packages/shared/tests/director.test.ts` (14) |
| Pause holds; the engine cannot teach through it | director tests, `phase15-director.test.ts`, scenario Q |
| A detour is answered and the plan is untouched | `phase15-director.test.ts`, scenario Q `detour-keeps-plan` |
| Return closes the trail and keeps the record | director tests, `phase15-director.test.ts`, scenario Q |
| Control survives later turns and a reload | `phase15-director.test.ts` persistence case |
| Test mode still wins after pause and resume | `phase15-director.test.ts` |
| A malformed stored control value cannot break a lesson | `parseControl` falls back to `undefined` |
| The Phase 3 ladder and Phase 9 ledger are unchanged | the pre-existing suites still pass unmodified |

Totals after this phase: shared **363**, backend **307**, frontend **108**;
scenarios `pass 17 | gap 0 | fail 0`.

## 6. Limits (stated, not hidden)

- **The trail is a flat list, not a tree.** Each detour names a topic and when it
  started; there is no parent/child structure and no visual map. A19 is
  implemented for "explored versus planned", not for a navigable curiosity graph.
- **A detour is one turn deep.** The tutor answers the tangent in the turn that
  follows; nothing keeps exploring a tangent across turns unless the learner
  asks again.
- **Nothing proposes a detour.** The learner names it. There is no
  "you seemed curious about X" suggestion.
- **The new actions are chosen from lesson evidence, not from a model.** There is
  no learned policy and no measurement of whether `transfer` teaches better than
  one more question; the evaluation harness measures the scripted baseline only.
- **No pause timer.** A paused lesson stays paused until the learner resumes; the
  inactivity nudge from the earlier work is a separate mechanism.
- **The brief's fourteen are not the fourteen here.** Two of ours (`diagnose`,
  `pause`) and two of the brief's (map/cell/timeline environments, cross-subject
  links) are not comparable items; the mapping is stated in the traceability
  file rather than implied.
