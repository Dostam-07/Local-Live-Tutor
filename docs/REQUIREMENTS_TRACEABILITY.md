# Requirements traceability: Socratic teaching agent brief

Every requirement in the master brief, mapped to what exists, how it is
verified, and which phase owns the remaining work.

Status legend:

- **W** works and is covered by tests
- **P** partially works, or works only for a subset
- **X** absent

Evidence points at the file or test a reviewer can open. `docs/scenarios/latest.md`
is the generated acceptance baseline; it is regenerated, never hand-edited.

> **State of this file.** Sections 1 to 8 below were written in Phase 0 and are
> kept as the historical baseline; several "X" rows have since shipped (see the
> per-phase documents in `docs/PHASE*_*.md`). Section 9 onward is the live
> checklist for the advanced brief and is updated with every phase.

---

## 1. Mission

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 1.1 | Voice-first teaching environment, not a chatbot | W | `features/session/WorkspacePage.tsx`, `useVoiceConversation.ts` | - |
| 1.2 | Agent plans and conducts lessons | X | no lesson plan; see 6.1 | 1 |
| 1.3 | Takes a learner from not understanding to independent mastery | P | evidence-backed mastery (`learner.ts`, `LearnerRepo`); transfer task still Phase 7 | 7 |

## 2. Audit before change

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 2.1 | Architecture assessment produced | W | `docs/IMPLEMENTATION_PLAN.md`, this file | 0 |
| 2.2 | Preserve working functionality | W | same route surface, ADRs kept, no rewrite | ongoing |
| 2.3 | Identify broken pieces | W | PPTX adapter bug found and fixed; placeholder guard added | 0 |

## 3. Core architecture

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 3A.1 | Orchestrator coordinates the session | W | `services/tutoring/orchestrator.ts`, briefing per turn; Gemini Live adapter not yet wired (Phase 3) | - |
| 3A.2 | Structured state, not just conversation history | W | `lesson_state` + `lesson_tasks`, `LessonRepo` | - |
| 3A.3 | Choose explain / ask / demonstrate / challenge / assess | P | `pedagogy.ts` engine; confusion, probe and rephrase policies in code; `challenge` has no signal yet (Phase 4) | 4 |
| 3A.4 | Coordinate voice, board, activities, assessment | P | plan/coverage in context; voice and board already per turn; assessment scheduling in 7 | 7 |
| 3B.1 | Understand PDF, PPTX, DOCX, images | P | page-aware PDF (`pdfText.ts`), PPTX slides, DOCX; scanned pages via vision (`documents.ts`) | - |
| 3B.2 | Understand headings, tables, diagrams, notation | P | `structuredDocument.ts`: heading/list/table blocks, PPTX shape figures with captions; diagram semantics and equations still text | 5 |
| 3B.3 | Structured document representation | W | `StructuredDocument` (sections, blocks, figures, activities) in `packages/shared`; rule-based builder, no LLM refinement | 3 |
| 3B.4 | Source references (page, slide, activity id) | P | real PDF/PPTX page refs per activity and block; `buildDocumentBrief` gives the tutor page ranges | - |
| 3B.5 | Never invent content; distinguish supplements | P | prompt rule 16; no document-grounded verifier | 2, 3 |
| 3C.1 | Adaptive pedagogical engine | P | `decidePedagogy` + `applyGradedOutcome`, persisted rung/rephrase/probe; persona-blind | - |
| 3C.2 | Socratic, constructivist, retrieval, scaffolding | P | assistance ladder enforced in code with a help-level ceiling; strategy prose removed from the prompt | - |
| 3C.3 | Distinguish teaching actions | P | `decision.strategy` is authoritative and overwrites the model's `response_type` choice | - |

## 4. Socratic engine

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 4.1 | Escalating assistance (think → hint → steps → example → explain) | P | `hint_level` 0-5, `MAX_HINT_LEVELS`; advice only | 3 |
| 4.2 | Never frustrate; explain on request | W | `helpLevel`, `forceDirectAnswer`, direct-explain path | - |
| 4.3 | One meaningful question at a time | P | prompt rule 3; quality gate `one_beat` | 3 |
| 4.4 | Recognise partially correct answers | X | only correct/incorrect grading exists | 3 |
| 4.5 | Evaluate reasoning, not just final answers | X | no reasoning evaluation | 3, 4 |
| 4.6 | Distinguish understanding from guessing | X | no probe before evidence | 3, 4 |
| 4.7 | Avoid repetitive questions | P | quality gate catches some defects; no repetition memory | 3 |

## 5. Autonomous blackboard

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 5.1 | Write text, equations, headings | W | `whiteboardOpSchema` write/draw_equation | - |
| 5.2 | Draw diagrams, arrows, shapes, highlights | W | circle, underline, arrow, line, rectangle, highlight | - |
| 5.3 | Tables and graphs | P | `create_table` + `create_graph` (safe expression sampling, data-driven geometry) | - |
| 5.4 | Progressive reveal and highlighting | P | `reveal`/`hide` ops + `payload.step` reveal schedule; per-word speech sync remains approximate | 8 |
| 5.5 | Update or erase individual elements | W | `update_object`, `delete_object` | - |
| 5.6 | Rearrange content | P | `reorder` within a section; append-only log stays intact | - |
| 5.7 | Student writes and draws on the board | P | handwriting grading + verdict annotations anchored to the student's chalk; activity-structure grading still Phase 7 | 7 |
| 5.8 | Subject-aware representations | P | graphs with axes, flow/diagram/timeline/map figure layouts, tables | - |
| 5.9 | Structured action protocol, validated | W | discriminated zod union + `extractValidOps` | - |
| 5.10 | Stable element ids and structured board state | W | `objectId`, snapshots, revision log | - |
| 5.11 | Refer to and modify earlier content | P | `update_object`; no semantic lookup by role | 5 |
| 5.12 | Voice and board synchronised | P | append-only plan emission; no reveal timing | 5 |
| 5.13 | No arbitrary executable code | W | op whitelist, no code eval | - |

## 6. Document to lesson

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 6.1 | Build a teaching plan before the lesson | W | plan from worksheet activities or from the topic; `GET /lesson` | - |
| 6.2 | Extract objectives, concepts, exercises, prerequisites | P | heuristics in `documentProcessor.ts`; exercises now generated from the structured document (`activityEngine.ts`) | - |
| 6.3 | Concept relationships and complexity | X | none | 2, 4 |
| 6.4 | Every activity accounted for (5, 15, 25, 50) | X | 20-activity fixture yields 1 record; see scenario A | 2, 7 |
| 6.5 | Track total, completed, current, remaining, revision | P | plan coverage drives the tutor; revision scheduling is Phase 7 | 7 |
| 6.6 | Do not auto-reveal every solution | W | hint caps + direct-answer request | - |
| 6.7 | Long documents taught in sections | P | sections exist in `StructuredDocument`; the plan still orders by activity | 7 |

## 7. Learner intelligence

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 7.1 | Evolving learner model | P | `concepts` / `concept_state` / `evidence` tables, append-only ledger, per-profile | - |
| 7.2 | Concept-level learning graph | X | none | 4 |
| 7.3 | Track gaps, misconceptions, confidence, retention | P | misconception records with recurrence; delayed-recall downgrade; confidence/calibration still Phase 7 | 7 |
| 7.4 | Personalise from the model | P | per-profile defaults, preferences | 4 |
| 7.5 | Privacy and history controls | W | local SQLite, `DELETE /api/sessions`, delete-all | - |

## 8. Misconception detection

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 8.1 | Recognise conceptual and procedural errors | P | deterministic checks + model diagnosis reconciled; five math rules covered, science rules still model-only | 7 |
| 8.2 | Distinguish one-off from recurring | X | none | 4 |
| 8.3 | Explain and reteach differently | P | prompt instruction only | 3, 4 |
| 8.4 | Demonstrate and re-test | P | tutor can, but no record or requirement | 4 |
| 8.5 | Never merely mark right/wrong | P | feedback text; quality gate checks feedback length | 4 |

## 9. Persona and voice

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 9.1 | Male/female/multiple voices | P | `tutorVoice` 3 options, browser/Piper | - |
| 9.2 | Accents, rate, style | W | `speakingRate` (0.5-1.6) and `voiceAccent` settings feed `SpeechQueue`; accent falls back to the lesson language when the OS has no matching voice | 6 |
| 9.3 | Personality list + combinations + custom text | W | 6 fixed personas plus `customPersonaText` (style notes, 400 chars) injected as presentation-only instructions | 6 |
| 9.4 | Persona separate from pedagogy | W | `decidePedagogy` has no persona input; persona is one prompt block rendered below the decision block | 6 |
| 9.5 | Persona cannot change accuracy/coverage/assessment | P | six-persona parity suite (`packages/shared/tests/persona-parity.test.ts`): identical strategy sequence, stages, rungs and rendered moves; prompts differ only in the persona block. Real-model wording parity is Phase 8 | 8 |

## 10. Voice

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 10.1 | Barge-in and contextual interruption | W | `interruption-audio.test.ts`, `useVoiceConversation` | - |
| 10.2 | Natural turn-taking | W | `endpointing.ts`, local VAD | - |
| 10.3 | Pauses after questions, patient nudge | W | `inactivityNudge.ts`, nudge settings | - |
| 10.4 | Live caption and text/voice switching | W | caption dock, transcript | - |
| 10.5 | Multilingual conversation | W | 13 languages, RTL, language detection | - |
| 10.6 | Resume without losing state | W | auto-save/reopen, per-session style memory | - |
| 10.7 | Clarify uncertain recognition | P | tutor can ask; no dedicated confidence gate | 3 |

## 11. Interactive activities

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 11.1 | Quizzes | W | quiz + server fallback grading | - |
| 11.2 | Drag-drop, matching, fill-blank, puzzles | W | `matching`, `ordering`, `fill_blank` kinds with deterministic scoring and UI; puzzles are ordering | - |
| 11.3 | Simulations and role-play | P | scenario branches only | 8 |
| 11.4 | Activities generated from objectives | W | `activityEngine.ts` generates from table/list/definition/arithmetic/objective shapes; deterministic ids, no invention | - |
| 11.5 | No meaningless gamification | W | XP tied to real marks; quality gate | - |

## 12. Teaching modes

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 12.1 | Learn / practice / review / homework | W | `SessionMode`, help levels | - |
| 12.2 | Test mode (no hints) | W | engine returns `question` with `hintLevel 0`; tenth blocking gate check `mode_compliance`; final clamp after repair | 6 |
| 12.3 | Revision mode from mistakes | P | `revision` uses the recorded misconceptions; a recurring wrong rule still forces `demonstrate`. No spaced-repetition scheduler yet | 7 |
| 12.4 | Teach-me-back mode | W | `teach_back` grades an explanation as reasoning and records `teach_back` evidence | 6 |
| 12.5 | Explore mode | P | `explore` answers a tangent and never grades it; boundedness is prompt guidance, not measured | 7 |
| 12.6 | Shared learner state across modes | W | all eight modes share `lesson_state` and the evidence ledger | 6 |

## 13. Writing teacher

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 13.1 | Diagnose, do not rewrite | W | `packages/shared/src/writing.ts`, `WritingCoachPanel` | - |
| 13.2 | Explain rules and ask for revision | W | findings with question + practice | - |
| 13.3 | Inline blackboard annotations | P | `annotate` op anchors verdicts and writing feedback to the student's own object id | - |
| 13.4 | Preserve intent and voice | W | no replacement prose by construction | - |

## 14. Advanced capabilities

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 14.1 | 3D, labs, simulations, maps, timelines | X | none | post-8 |
| 14.2 | Flashcards and spaced repetition | W | `srs` repo, flashcards modal | - |
| 14.3 | Oral assessment | X | none | 7 |
| 14.4 | Cross-subject connections | P | subject classifier, no concept links | 4, 6 |

## 15. Assessment and mastery

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 15.1 | Mastery states with evidence thresholds | P | five levels; mastery needs 3 evidence kinds across 2 sessions including reasoning/teach-back | - |
| 15.2 | Measure reasoning, transfer, retention, calibration | P | reasoning, teach-back and delayed recall recorded; transfer and calibration still Phase 7 | 7 |
| 15.3 | Meaningful progress view, not points alone | P | Progress page lists concepts with level, evidence and the active wrong rule | - |
| 15.4 | One correct answer cannot mean mastery | P | enforced in `computeMastery`; a correct answer is at most `practicing` | - |

## 16. Teaching quality evaluation

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 16.1 | Automated pedagogy benchmark | W | `pnpm bench`: 12 scripts x 6 personas, seven dimensions, report in `docs/eval/`; mock 100% | - |
| 16.2 | Personality parity | W | identical totals for six personas in the benchmark; real-model wording parity is unverified (`docs/eval/REAL_MODEL_ATTEMPT.md`) | - |
| 16.3 | Regression floor | W | `pnpm eval:floor` against `docs/eval/baseline.json`, run in CI after `bench:fast`; parity break fails the build | - |
| 16.4 | Realistic scenario suite A-J | W | `docs/scenarios/latest.md`, HTTP level: pass 10, gap 0, fail 0 | - |

## 17. UX

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 17.1 | Board-centric lesson, not chat | W | workspace layout, rail, transcript as support | - |
| 17.2 | Visible activity progress | W | `ActivityProgressTracker` | - |
| 17.3 | Accessible, responsive, keyboard | P | WCAG audit doc + focus states; no automated axe gate in CI | 5, 8 |
| 17.4 | Pause, resume, revisit | W | auto-save, history, per-lesson downloads | - |

## 18. Engineering

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 18.1 | Provider-independent LLM layer | W | `llm/registry.ts`, 4 providers | - |
| 18.2 | Structured tool calling and validation | W | zod schemas, repair, quality gate | - |
| 18.3 | Persistent state and recovery | W | SQLite, board revisions | - |
| 18.4 | Error handling and retries | W | repair, provider fallback, safe turns | - |
| 18.5 | Security and key redaction | W | env-only keys, `*Configured` booleans | - |
| 18.6 | No placeholder interfaces | P | guard added; remaining stubs must be reported | ongoing |
| 18.7 | Performance instrumentation | W | latency metrics per stage | - |

## 19. Implementation discipline

| ID | Requirement | Status | Evidence | Phase |
|---|---|---|---|---|
| 19.1 | Traceability checklist | W | this document | 0 |
| 19.2 | No mock data pretending to be a feature | P | real fixtures and runner; mock provider is labelled | 0 |
| 19.3 | Tests and edge cases per subsystem | P | 400+ tests; document/PPTX paths were untested until Phase 0 | ongoing |
| 19.4 | Report dependencies that cannot be verified | W | scenario gaps name the owning phase | 0 |

## 20. Acceptance scenarios

Generated by `apps/backend/scripts/scenario-runner.mts`; see
`docs/scenarios/latest.md` for the current table.

| Scenario | Result | Passing checks | Remaining gap | Phase |
|---|---|---|---|---|
| A complete worksheet | PASS | 25 activities planned 1:1, no-skip coverage, resume point, generated exercises | section-grained teaching (one task per activity) | - |
| B difficult concept | PASS | explanation with board ops, ladder escalation, modality change | - |
| C misconception | PASS | deterministic rule, stored recurrence, next move changes to `demonstrate` | - |
| D voice interruption | PASS | real recorded WAV frames over the runtime WebSocket cancel an in-flight turn | live microphone not verified | - |
| E personality | PASS | six personas teach, equal gate score, identical strategy sequence | real-model wording parity unverified | - |
| F writing lesson | PASS | analysis + no rewrite + annotated board echo of the student's words | - |
| G mastery | PASS | evidence ledger; one correct answer is `practicing`, never `mastered` | - |
| H visual teaching | PASS | slides read in order, figures rendered from data | semantic figure captions | - |
| I teaching modes | PASS | test mode never hints or reveals; teach-back grades reasoning; revision targets the recorded rule; explore does not grade | revision scheduler | - |
| J worksheet coverage | PASS | 25 activities, 25 distinct tasks, resume point moves, exercises generated from the worksheet text | engine closure of all 25 is unit-tested, not driven over HTTP | - |

---

## Fixtures

`apps/backend/tests/fixtures/documents/` (regenerate with
`python scripts/make-fixtures.py`):

| File | Purpose |
|---|---|
| `worksheet-5.pdf` | small text PDF, 2 pages, 5 numbered tasks |
| `worksheet-20.pdf` | 4 pages, 20 numbered tasks (coverage target) |
| `worksheet-3.docx` | DOCX worksheet, 3 tasks |
| `lesson-with-diagram.pptx` | 3 slides, one with ellipse + arrow shapes |
| `scanned-no-text.pdf` | image-only page, no text layer |
| `poor-writing.txt` | writing coach sample |
| `multilingual-hindi.txt` | multilingual sample |

---

## Verification commands

```bash
pnpm --filter @local-live-tutor/shared build
pnpm typecheck
pnpm test
pnpm --filter @local-live-tutor/backend scenarios
node scripts/check-no-placeholder-success.mjs
pnpm --filter @local-live-tutor/backend exec vitest run tests/integration/documents.test.ts
```

Last verified baseline (after Phase 1): shared 131 tests, backend 211 tests,
frontend 102 tests, all passing; scenario runner `fail 0`; placeholder guard
clean; `vite build` succeeds. Phase 1 added 6 shared lesson tests, 21 orchestrator
tests and 3 lesson-plan integration tests.

---

## 9. Advanced brief: reflection, adaptivity and autonomy

Status legend for this section, per the brief: **Fully implemented**,
**Partial**, **Awaiting external credentials**, **Blocked**, **Not implemented**.
Every row names the evidence a reviewer can open, or says plainly that it is
not built.

| ID | Requirement (advanced brief) | Status | Evidence | Phase |
|---|---|---|---|---|
| A1 | Judge whether a delivered explanation actually worked | Fully implemented | `packages/shared/src/reflection.ts` (`reflectOnTurn`), verified by `packages/shared/tests/reflection.test.ts` | 9 |
| A2 | Maintain current strategy, approaches attempted, response, difficulty, effectiveness, next action | Fully implemented (decisions + evidence only, no chain-of-thought) | `reflection_events` table, `db/repos/reflection.ts`; row has approach, strategy, rung, modality, landing, evidence codes, recommendation | 9 |
| A3 | Never repeat the explanation that failed; change analogy, example or representation | Fully implemented | `decidePedagogy` refuses a banned approach (`reflection` input), and the gate's `no_repeat_explanation` check repairs a reworded copy | 9 |
| A4 | Select an approach by subject and need (analogy, story, visual, step-by-step, real-world, guided discovery, direct) | Fully implemented (approach taxonomy + deterministic priority) | `EXPLANATION_APPROACHES`, `PRIORITY_BY_FAILURE`, `approachInstruction` | 9 |
| A5 | Stop explaining and diagnose after repeated failure | Fully implemented | `escalateToDiagnostic` after three distinct approaches; decision becomes a diagnostic question | 9 |
| A6 | Learner model: concepts, prerequisite graph, misconceptions, retention, confidence | Fully implemented | Phase 4 evidence ledger plus `knowledgeGraph.ts`: seeded prerequisite graph, evidence-only root-cause diagnosis, retention decay and confidence calibration; the learner can view and delete it all | 12 |
| A7 | Living interactive blackboard (object manipulation, dynamic feedback) | Fully implemented for declared controls | `interactive.ts` + `create_interactive`/`interact` ops: five object kinds, server-side recompute, refusals with reasons, student change in the tutor's next context. Manipulation is by declared controls (sliders, a switch), not free-form dragging; see `docs/PHASE13_INTERACTIVE_BOARD.md` section 7 | 13 |
| A8 | What-if scenario engine (predict, simulate, compare) | Fully implemented (six registered simulators) | `simulation.ts`: predict → judge → run → compare; `POST /api/what-if/*`; `/what-if` page; a session run chalks the curve. The registry is closed by design, see `docs/PHASE14_WHAT_IF.md` section 7 | 14 |
| A9 | Autonomous experiment generation with validated simulation | Partial | the validated runner exists (`simulation.ts`, six pure simulators, refused invalid params) and a run can be chalked into a lesson; nothing proposes an experiment on its own, and the student picks the simulation and its numbers | 14 |
| A10 | Understanding verification levels (recognition to mastery) | Fully implemented | `verification.ts`: six levels, a verifier per level, claim detection, deterministic judging into the Phase 4 evidence ledger; mastery stays a cross-session rule | 11 |
| A11 | Temporary teaching styles separate from persona, rejectable by the learner | Fully implemented | six styles as approach preferences (`teachingStyle.ts`), learner-selectable per lesson, suggested only after two failures and disabled on refusal; parity proven across all seven settings | 10 |
| A12 | Explanation levels (ELI5 to advanced), inferred when needed | Fully implemented | `levels.ts`: five depths plus three modifiers, a fact-invariance rule in every directive, and a deterministic step-down that never overrides a learner choice | 10 |
| A13 | Cross-subject connections | Fully implemented (curated map) | `connections.ts`: 18 seeded links across six subjects, matched after normalization, briefed once per lesson (`lesson_state.connection_seen`), browsable at `GET /api/connections`, shown in the lesson popover. A concept with no seeded link gets none | 17 |
| A14 | Mistake museum with resurfacing | Fully implemented | `museum.ts`: spaced resurfacing (1/3/7/14 days), due selection, a guarded retire path (correct + reasoned answer only), persistence (`next_due_at`, `resurfaced_count`, `overcome_*`) and a progress card. The resurfacing fires on the next turn of a lesson on the same concept | 16 |
| A15 | Reverse teaching with 6-axis assessment | Fully implemented (assessment and feedback card; no curious-student persona) | `assessTeachBack`: six axes with per-axis verdicts, accuracy `unverified` unless graded, one next step; stored on the lesson and rendered as a card. The tutor still does not act as a student asking naive questions | 16 |
| A16 | Autonomous lesson director over an expanded action space | Fully implemented (14 actions, deterministic director) | `director.ts`: six new actions (`diagnose`, `worked_example`, `compare`, `summarize`, `transfer`, `pause`) added to the Phase 3 eight, each reachable from lesson evidence and each with a purpose and an instruction; the director refines the engine's choice and refuses to override test mode, a pending check or a prerequisite redirect. The brief's own fourteen are not identical to ours; `docs/PHASE15_DIRECTOR.md` section 1 states the mapping | 15 |
| A17 | Learner control (interrupt, pause, skip, change mode, return) | Fully implemented except explicit skip | pause, detour and return are persisted lesson state (`lesson_state.control`), drive the next decision, never move the plan, and are shown in the workspace; interrupt, mode switch, help level and plan resume already existed. Skipping a task outright is still not offered (a task parks after three honest attempts) | 15 |
| A18 | Living lesson environments (map, cell, timeline) | Fully implemented (schematic) | `environment.ts` + ops `create_environment` / `environment_entry`: a cell with real organelles, a schematic map with placed markers and a date-ordered timeline that grow one entry at a time on an append-only board, rendered by `EnvironmentPanel`. Not a projection or a simulation, and both captions say so | 17 |
| A19 | Curiosity trails | Fully implemented for a flat trail | detours are recorded on the lesson (`concept`, start turn, open/closed) and shown as "Explored: ..." beside the plan; nothing proposes a detour and the trail has no tree structure | 15 |
| A20 | Predictive learning from the prerequisite graph | Fully implemented as a rule-based forecast | `predictNextConcepts`: ready / practise / needs-prerequisite per seeded concept, blockers named with their evidence, exposed at `GET /api/learner/forecast` and shown as "What to work on next". It is deterministic rules, not a trained model, and covers only the seeded curriculum | 16 |
| A21 | Layers stay independent; orchestrator coordinates; persona never changes pedagogy | Fully implemented | `decidePedagogy` has no persona input; `persona-parity.test.ts` + benchmark parity; reflection is persona-blind | - |
| A22 | No arbitrary LLM code, validated actions, deterministic maths | Fully implemented | zod board ops, deterministic graders, composed decisions | - |
| A25 | Visual intelligence: choose the right medium, premium 2D plates, real 3D with teaching actions, simulations, asset pipeline and a measured quality gate | Fully implemented for a curated library (7 3D scenes, 13 plates, 11 labs, 21 concepts) | `visual.ts` plans by capability with reasons; `illustrations.ts` draws layered plates whose labels are laid out by arithmetic; `scene.ts` + `sceneRenderer.ts` give real three.js scenes with 15 validated actions, picking, hiding, explosion and camera views; `simulationsLab.ts` adds 5 formula-backed labs with fidelity labels; `assets.ts` records licences and scores ten quality dimensions from measurements only. glTF/GLB loading is wired but no binary model is bundled, and photography needs a configured provider | 21 |
| A24 | Interactive activities: matching, cells, labelling, ordering, categorising with assessment and teaching after the result | Fully implemented for the curated bank (7 concepts, 4 subjects) | `activity.ts` + `activityEvaluation.ts` + `activityAuthoring.ts` + `activity_runs`: five kinds sharing one validated contract, five evaluation states with per-item feedback and named misconceptions, a hint ladder, follow-up actions split local vs tutor, difficulty adaptation, per-lesson drafts that survive a reload, and worksheet extraction with an honest coverage ledger. Generation is bounded: an unknown concept returns a refusal rather than a generic quiz | 20 |
| A23 | Automated verification for each capability | Fully implemented for shipped work | scenarios A to S (19), 962 tests, benchmark floor, plus five measured browser checks: board layout (`scripts/verify-board-layout.mjs`), visual rendering (`scripts/verify-visual-rendering.mjs`, 1456 assertions), activity interaction (`scripts/verify-activities.mjs`, 18 checks), visual intelligence (`scripts/verify-visual-intelligence.mjs`, 96 checks) and the UX/a11y overhaul (`scripts/verify-ux-overhaul.mjs`, 85 checks) | ongoing |

### Phase 22 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| The workspace works at every required viewport | `scripts/verify-ux-overhaul.mjs`: 10 viewports, no horizontal overflow, no reachable control off-screen, every control >= 24px |
| It stays usable at 100/125/150/200 percent zoom | same script, four zoom levels, layout facts asserted |
| The tutor panel never hides what the learner is reading | the dock collapses with a toggle and is collapsible at every size; with it collapsed, nothing is covered (asserted) |
| WCAG 2.2 AA is audited, not assumed | axe-core (wcag2a/2aa/21aa/22aa) on the live workspace: zero critical or serious violations |
| Keyboard works | Tab reaches a visible focus ring on screen; Escape closes the activities dialog; activity interactions have keyboard paths |
| Motion respects the OS | computed transition duration collapses under `prefers-reduced-motion` |
| Visuals are relevant to the lesson | `visualFitsLesson` (tested), enforced on `POST /visuals` (422 with the reason) and in the tutor's op filter; ten lessons verified |
| No mock educational content is shown as real | the visual planner refuses an uncurated concept; the relevance gate refuses an off-topic asset; labs are badged measured or conceptual |
| Nothing regressed | shared 507, backend 347, frontend 108 (962); scenarios 19/0/0; placeholder guard clean; the Phase 21 visual check still passes |
| Deliberate limits | dark identity kept by choice, sticky-composer overlap while scrolling, CSS-zoom emulation, automated-only screen-reader checks - `docs/PHASE22_UX_OVERHAUL.md` section 6 |

### Phase 21 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| A visual medium is chosen by the concept, not by default | `visual-engine.test.ts`: capability scoring, teaching order, goal and level nudges |
| An uncurated concept is refused, not approximated | plan test + HTTP 422 "nothing was invented"; `planVisual().missing` |
| 2D plates are detailed, not primitive | 13 plates, each > 8 shapes, real structure per plate; browser check `>12 shapes` |
| Labels never collide with each other or the artwork | `layoutIllustrationLabels` tested across all 13 plates; 0 collisions measured in the browser |
| 3D is genuinely three dimensional | four models measured in Chrome (3,130 to 39,904 triangles); turning changes the rendered pixels |
| Components can be selected, hidden and separated | reducer tests + browser checks per viewer |
| Every scene action is validated and refusable | 15 actions, `applySceneAction` returns reasons; unknown component/phase/parameter tests |
| No model output executes | actions are zod-parsed then reduced; an arbitrary action type is rejected (HTTP 422) |
| Scene state survives a reload | state folds from the append-only board log; `visualsFromOps` test + reread test |
| Simulations are honest about fidelity | every lab declares a formula; a "measured" lab without one fails a test; the badge is rendered |
| Assets carry a licence and attribution | registry built from the packs; a licence/relevance test per planned asset |
| The quality gate cannot invent a pass | unmeasured dimensions report `not-measured`; the browser run ships with 0 unmeasured |
| Voice and visual agree | the tutor places a visual and highlights a part in the same turn; the log is asserted |
| Works on mobile, tablet, laptop, desktop | four viewports in `verify-visual-intelligence.mjs` |
| Degrades without WebGL | a browser launched with WebGL disabled is told so and gets the labelled drawing |
| Nothing existing regressed | shared 505, backend 347, frontend 108 (960); scenarios 19/0/0; placeholder guard clean |
| Deliberate limits | procedural models, curated libraries, schematic map, provider-gated photography, turn-level sync - `docs/PHASE21_VISUAL_INTELLIGENCE.md` section 11 |

### Phase 20 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Five activity kinds with a validated typed contract | `packages/shared/tests/activity.test.ts` (46): every kind, dangling answers, unknown cells, shared answers, empty regions, too-few items |
| Answers are shuffled and order-independent | `authorActivity` with `stableOrder`; a case asserts the mapping is unaffected by display order and `stretch` carries two distractors |
| An answer can be changed before submitting | browser check: link removed, re-made, changed back |
| A wrong pair is explained, not just marked | browser check names the correct answer; item feedback carries the concept's own explanation |
| Partial marks and alternative answers | unit cases: ordering half mark, accepted text, `3/4` = `0.75` = `75 percent`, and `0.5` != `0.55` |
| Five outcomes, never a silent zero | `evaluateActivity` returns correct / partial / incorrect / incomplete / needs_clarification, asserted per kind |
| A hint never leaks the answer | backend hint-ladder test + browser leak check on the rendered text |
| The next teaching move matches the result | `nextAction` chosen in code from the same evaluation the feedback renders |
| Follow-ups are real tutor turns | `FOLLOW_UP_ACTIONS` with tutor instructions routed through the tutoring turn; scenario K already proves the approach changes |
| Difficulty adapts to the last two outcomes | `adaptDifficulty` cases, and the route adapts before authoring |
| Wrong answers never raise mastery | integration case: two fully wrong runs leave `correctCount = 0`, state `practicing` |
| A clean run records real evidence | integration case: `correct_answer` written once, no duplicate success on resubmission |
| Interrupted work resumes exactly | `activity_runs` draft + attempts, browser reload check restores the filled cell |
| Runs are keyed per lesson | `ActivityRunRepo.runIdFor(session, spec)`; the same concept in a new lesson never inherits a draft |
| Generation is bounded and honest | a concept outside the bank returns 422 "nothing was invented"; `knownConcepts` lists the seven |
| Worksheets are read, not filtered | real PDF through HTTP rebuilt the matching activity; 25/25 coverage rows with statuses and limitation sentences |
| Mouse, touch and keyboard | browser tap-flow and drag; focus check inside the dialog; arrow keys in the ordering board |
| Stays on the blackboard | heading + instructions chalked through the board operation protocol |
| Nothing existing regressed | shared 463, backend 333, frontend 108 (904); scenarios 19 / 0 / 0; placeholder guard clean |
| Deliberate limits | seven curated concepts, no diagram authoring from a photograph, no categorise guess without a key, positional ordering credit, static pieces not canvas shapes - `docs/PHASE20_INTERACTIVE_ACTIVITIES.md` section 11 |

### Phase 19 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| No educational visual is clipped, at any viewport or zoom | `scripts/verify-visual-rendering.mjs`: 1456 checks over 7 viewports x 4 zoom levels, all passing |
| Pictures keep their intrinsic aspect ratio and are never stretched | per-image ratio compared with `naturalWidth/naturalHeight` (within 2%) in the same run |
| Every picture decodes before it counts as rendered | `decoded` assertion per image, per viewport |
| Diagrams are sized to what they draw | cell frame `906x604` with an `890x535` drawing inside it; `packages/shared/tests/boardLayout.test.ts` ceiling/floor cases |
| Charts are complete: axes, ticks, labels, curve | `drawChart` + `packages/shared/tests/graph-charts.test.ts`, `apps/frontend/tests/opsFigures.test.ts` |
| A tutor-style expression plots | implicit multiplication in `evaluateExpression`, 80/80 samples in the same tests |
| Panels sit inside their block and never cover other content | `useBoardAnchors`, `getObjectScreenRect`, `drawing inside its frame` assertions |
| A late-decoding image cannot leave blocks overlapping | `onRelayoutRequest` after decode; overlap count 0 in both board checks |
| Nothing existing regressed | shared 415, backend 318, frontend 108; scenarios 19/0/0; `verify-board-layout.mjs` still passes |
| Deliberate limits | whole-first/zoom-second scaling, fixed chat dock overlay, closed function set - `docs/PHASE19_VISUAL_RENDERING.md` section 6 |

### Phase 18 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| One engine owns every board position; prose keeps a measure and media uses the width | `packages/shared/tests/boardLayout.test.ts` (9) |
| Nothing overlaps on the real board at four widths | `scripts/verify-board-layout.mjs`: block rectangles 0 overlaps, shape rectangles 0 overlaps across blocks |
| Content fills the width and the lesson is one document | width share 0.78 / 0.88 / 0.88 / 0.75, screenshots `docs/images/board-layout-*-{top,bottom}.png` |
| The board scrolls continuously and the camera stops at the lesson ends | camera-start and camera-end assertions in the same script |
| Panels sit inside their block; no duplicated titles or cropped diagrams | `useBoardAnchors`, `getObjectScreenRect`, `EnvironmentPanel` / `InteractiveBoardPanel` |
| Nothing existing regressed | shared 401, backend 318, frontend 108; scenarios 19 / 0 / 0; placeholder guard clean |
| Deliberate limits | no free-form reflow of a dragged shape, dock is a fixed overlay, text width fixed at creation, mobile toolbar overflow - all in `docs/PHASE18_BOARD_LAYOUT.md` section 6 |

### Phase 17 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Environments build, grow and order; unknown kinds refused | `packages/shared/tests/environment.test.ts` (11) |
| Connections seeded, matched and never invented | same file |
| Growth is append-only and readable from the board | `phase17-environment.test.ts`, scenario S |
| Timelines are ordered in code | `phase17-environment.test.ts`, scenario S |
| A lesson mentions a seeded connection once | `phase17-environment.test.ts` |
| Phase 12's prerequisite redirect still holds | scenario N (the regression this phase introduced was caught here) |
| Limits: schematic map, no simulation, curated links | `docs/PHASE17_ENVIRONMENTS_AND_CONNECTIONS.md` section 5 |

### Phase 16 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Spaced resurfacing, due selection and the retire guard | `packages/shared/tests/museum.test.ts` (7) |
| A repeated wrong rule is recorded with a due date | `phase16-museum.test.ts`, scenario R |
| Wrong and bare answers cannot retire a rule | `phase16-museum.test.ts`, scenario R `museum-guard` |
| A due rule is raised next turn and rescheduled | `phase16-museum.test.ts` |
| Six axes, and accuracy never invented | `tests/teachback-forecast.test.ts`, `phase16-museum.test.ts`, scenario R `accuracy-not-faked` |
| The assessment survives a reload | `lesson_state.teachback` plus the lesson read |
| Forecast ranks from evidence; unknown stays unknown | `tests/teachback-forecast.test.ts`, scenario R |
| A learner can see all three | `docs/images/phase16-mistake-museum.png`, `phase16-forecast.png`, `phase16-teach-back.png` |
| Limits: same-concept resurfacing, wording-based axes, seeded curriculum only | `docs/PHASE16_MUSEUM_AND_FORECAST.md` section 5 |

### Phase 15 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Fourteen actions, each with a purpose and an instruction | `packages/shared/tests/director.test.ts` (14) |
| Pause holds and the plan does not move | director tests, `phase15-director.test.ts`, scenario Q |
| A detour answers the tangent and leaves the plan intact | `phase15-director.test.ts`, scenario Q `detour-keeps-plan` |
| Return closes the trail and keeps it | director tests, `phase15-director.test.ts`, scenario Q |
| Control persists with the lesson and survives later turns | `phase15-director.test.ts` persistence case |
| Test mode still wins after pause and resume | `phase15-director.test.ts` |
| The Phase 3 ladder and Phase 9 ledger are untouched | the existing suites pass unmodified |
| A learner can operate it | `docs/images/phase15-lesson-control.png` |
| Limits: flat trail, one-turn detours, no proposal, no pause timer | `docs/PHASE15_DIRECTOR.md` section 6 |

### Phase 14 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Six simulators with controls, defaults and a prediction each | `packages/shared/tests/simulation.test.ts` (13) |
| Every run is deterministic and every rule is real arithmetic | same file: cooling never crosses room temperature, range quadruples with double speed, period ratio is root two, salt is conserved, a longer lever needs less force |
| A prediction is judged from the arithmetic, before the curve | same file plus `phase14-whatif.test.ts` |
| Impossible parameters are refused with the control's name | shared tests, `phase14-whatif.test.ts`, scenario P |
| A session run chalks its curve and hands the tutor a "not from you" line | `phase14-whatif.test.ts`, scenario P |
| A learner can operate it | `docs/images/phase14-what-if.png` |
| Limit recorded: closed registry, no autonomous experiment generation | `docs/PHASE14_WHAT_IF.md` section 7; A9 stays partial |

### Phase 13 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Five interactive kinds, each with controls, recompute and a summary | `packages/shared/tests/interactive.test.ts` (9) |
| Maths is deterministic and computed server-side, never by the model | same file; whiteboard repo calls `createInteractive`/`applyInteraction` |
| An unknown property, an out-of-range value or a contradiction is refused with a reason | shared tests plus `phase13-interactive.test.ts` |
| The change is a new student op; the create op survives | `phase13-interactive.test.ts`, scenario O `append-only-log` |
| The tutor's next turn carries the new values and credits the rule | `phase13-interactive.test.ts`, scenario O `tutor-reads-new-values` |
| The scripted tutor teaches the topic the student named, not a fractions script | `phase13-interactive.test.ts` topic-coherence test |
| A learner can actually operate it | `docs/images/phase13-interactive-board.png` |
| Limit recorded: declared controls, not free-form canvas dragging | `docs/PHASE13_INTERACTIVE_BOARD.md` section 7 |

### Phase 12 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Seeded graph, cycle-safe walk, deepest weak prerequisite | `packages/shared/tests/knowledge-graph.test.ts` (13) |
| No evidence means unknown, never weak | same file plus scenario N `no-invented-gap` |
| The prerequisite is taught before the advanced concept | `phase12-knowledge-graph.test.ts`, scenario N |
| Retention decays and is capped after a failed recall | knowledge-graph tests |
| Confidence needs two claims and is compared with evidence | knowledge-graph tests |
| The learner can view the graph and delete their history | graph API, confirmed delete, ProgressPage card (`docs/images/phase12-prerequisites.png`) |
| Deviation recorded: graph is seeded in code, not a table | `docs/PHASE12_KNOWLEDGE_GRAPH.md` section 1 |

### Phase 11 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Six levels with a task each; no verifier can grant mastery | `packages/shared/tests/verification.test.ts` (13) |
| A claim buys a check and records nothing | `phase11-verification.test.ts`, scenario M `claim-is-not-evidence` |
| A pass needs the reasoning rubric, not length | verification tests, judging cases |
| A failed check records an attempt, which cannot reach proficiency | `computeMastery` cases in the same file |
| The check survives a reload and is visible | `lesson_state.verification_*`, `docs/images/phase11-check.png` |
| Deliberate deviation: a task still closes on a correct answer | documented in `docs/PHASE11_VERIFICATION.md` section 5 |

### Phase 10 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Five depths with the fact-invariance rule | `packages/shared/tests/levels.test.ts` (8) |
| Styles are preferences over existing approaches, never new behaviour | `packages/shared/tests/teaching-style.test.ts` (8) |
| A style cannot move the teaching sequence | engine parity across seven settings + `phase10-levels-styles.test.ts` parity case |
| A depth cannot move a grade | `phase10-levels-styles.test.ts` fact-invariance case at `eli5` and `exam` |
| Suggestions are late, never self-applying, and a refusal sticks | integration tests + scenario L |
| The UI shows what is in force, not just what was picked | `docs/images/phase10-levels.png`, `GET /api/sessions/:id/lesson` |

### Phase 9 verification (this phase's exit)

| Claim | How it is proven |
|---|---|
| Reflection judges a move and stores evidence, not reasoning | `packages/shared/tests/reflection.test.ts` (19), `apps/backend/tests/unit/reflection-ledger.test.ts` |
| The tutor changes approach instead of repeating | scenario K, `apps/backend/tests/integration/phase9-reflection.test.ts` |
| A reworded repeat is caught | `no_repeat_explanation` in `packages/shared/tests/quality.test.ts` |
| The Phase 3 ladder is unchanged | scenario K `ladder-intact`, existing pedagogy suites |
| The workspace shows the verdict | `docs/images/phase9-reflection.png`, `GET /api/sessions/:id/lesson` returns `reflection` |

