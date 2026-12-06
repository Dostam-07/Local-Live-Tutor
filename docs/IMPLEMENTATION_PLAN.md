# Implementation plan: from chalkboard tutor to teaching agent

This plan turns the master brief into dependency-ordered phases. It is based on
the Phase 0 audit (see `docs/REQUIREMENTS_TRACEABILITY.md` and
`docs/scenarios/latest.md`).

Assumption: one experienced full-stack engineer. Estimates are working ranges,
not commitments. Every phase ends with tests and a demo, and no phase requires a
later one to be meaningful.

**Phase status:** Phases 0 and 1 complete. Phases 2 to 8 not started.

---

## Phase 0: Baseline and harness (complete)

**Goal:** make the plan falsifiable before changing teaching behaviour.

Delivered:

- `docs/REQUIREMENTS_TRACEABILITY.md`: every brief requirement mapped to a
  component, a status and a phase.
- Real document fixtures in `apps/backend/tests/fixtures/documents/`
  (5-activity and 20-activity PDFs, DOCX, PPTX with a diagram, scanned PDF
  without a text layer, poor-writing sample, Hindi sample), regenerable with
  `python scripts/make-fixtures.py`.
- `apps/backend/tests/integration/documents.test.ts`: 9 tests pinning the real
  document pipeline, including the scanned-PDF error path and activity
  persistence.
- `apps/backend/scripts/scenario-runner.mts`: boots the real app with the mock
  provider, runs acceptance scenarios A to H, writes
  `docs/scenarios/latest.md` and `.json`, and distinguishes `pass`, `gap`
  (required capability missing, names its phase) and `fail`.
- `scripts/check-no-placeholder-success.mjs`: fails CI when a route returns
  success while admitting it does nothing.
- CI step for the scenario runner and the placeholder guard.

Bugs found and fixed during Phase 0:

- PPTX uploads always failed: `pptx2json` was called as a function instead of a
  class, and its return shape was mis-declared. New adapter:
  `apps/backend/src/services/documents/pptx.ts`.
- The `GET /activities` comment claimed activity tracking was unimplemented; it
  now documents the merge with `activity_progress`.

Known baseline gaps recorded by the runner (not hidden):

- A 20-activity worksheet yields 1 activity record (no question segmentation).
- The tutor is never given the worksheet plan or the current activity.
- No orchestrator, learner model, misconception engine or mastery evidence.
- Diagrams are extracted as text only.
- No scripted audio interruption scenario.

**Exit (verified):** scenarios report `fail 0`; the runner and guard run in CI;
every brief section has an owner in the traceability matrix.

---

## Phase 1: Teaching orchestrator and lesson plan (complete)

**Goal:** structured lesson state instead of inferring everything from history.

Delivered:

- Shared contract in `packages/shared/src/lesson.ts`: stages
  (`warmup`, `explain`, `check`, `practice`, `assess`, `recap`), strategies
  (`explain`, `demonstrate`, `question`, `hint`, `challenge`, `correct`,
  `assess`, `recap`), `LessonState`, `LessonTask`, coverage, and the authoritative
  briefing renderer.
- Tables `lesson_state` and `lesson_tasks` (`db/client.ts`, `db/schema.ts`) with
  `LessonRepo` (`db/repos/lesson.ts`). Worksheet thinking becomes one task per
  activity, with stable ids that survive a re-upload and progress that survives
  a reload.
- `LessonOrchestrator` (`services/tutoring/orchestrator.ts`): a pure
  `decideFromSnapshot` rule table plus persistence. Teach before test, grade a
  pending answer before moving on, hint when asked, demonstrate after repeated
  failure, recap when the plan is closed. There is no branch that selects a task
  beyond the current one.
- The briefing is injected as its own system message after the context pack, so
  the model renders the decision instead of re-planning the lesson.
- The tutor response carries `strategy` and `plan_step_id`; a missing or
  invented plan step is corrected to the orchestrator's task.
- `GET /api/sessions/:id/lesson` exposes the plan and coverage. Document upload
  builds the plan; older sessions get it lazily. A worksheet-free lesson gets a
  one-task concept plan from its topic, and a new topic resets that task.
- `TutorTurnResult` and the API client expose `lesson` and `decision`.

Known limitation: the Gemini Live dialogue adapter builds its own prompt and does
not yet receive the plan briefing; the default local cascade does. Wiring the
orchestrator into that adapter is tracked in Phase 3.

**Verified:** 6 shared lesson tests and 21 orchestrator tests, plus 3 integration
tests over HTTP. Scenario A now passes `lesson-plan`, `orchestrated-action`,
`no-skip` and `plan-and-coverage`; its only remaining gap is Phase 2 coverage.
Determinism, teach-before-test, no-skip, wrong-answer retry, reload stability and
topic replacement are all asserted.

---

## Phase 2: Document intelligence v2 (3 to 4 weeks)

**Goal:** understand material instead of scraping text.

- `StructuredDocument`: chapters, sections, blocks (heading, paragraph, list,
  table, figure, equation, question group) with page/slide refs and confidence.
- PDF: text pages via text extraction; figure and slide pages via vision.
  Scanned PDFs stop being an error.
- Tables stored structurally, from layout or vision.
- Activity segmentation: rule-based question splitting first, LLM refinement
  with strict JSON and page refs second. Stable IDs preserved.
- Cache the processed document per session; `GET /activities` stops re-parsing.
- Keep the legacy `ProcessedDocument` output so the tracker keeps working.

**Exit tests:** the 20-activity fixture yields all 20 with page refs; the scanned
fixture yields activities; a diagram slide produces a figure block with a
caption; no hallucinated activity ids. Scenario A `full-coverage` and scenario H
`diagram-understanding` move to pass.

**Status: complete (rule-based path).** See `docs/PHASE2_DOCUMENT_INTELLIGENCE.md`.

- 20/20 activities with page refs, 5/5 and 3/3 on the other fixtures.
- Scanned PDFs upload via vision (first 4 page images); no longer a 422.
- One figure block on the diagram slide; cache with a size+mtime guard.
- Decisions: vision budget = 4 page images per scanned upload, one call each,
  no retries; no LLM refinement of segmentation until a fixture defeats the
  rules; figure semantics stay in Phase 5.
- Still open: multi-column PDF order, figure captions inside text PDFs.

---

## Phase 3: Pedagogical engine and Socratic policy (2 weeks)

**Goal:** strategy in code, with the current quality preserved.

- `PedagogyEngine.decide(state, signal)` returns explain, demonstrate, question,
  hint(level), challenge, correct, assess or recap.
- Assistance ladder enforced in code: encourage → guiding question → contextual
  hint → smaller steps → similar example → explain.
- Correct-answer probe when the answer is short and unsupported, before any
  mastery evidence is recorded.
- Rephrase policy: after two failed rephrasings, change modality, do not repeat.
- Remove the strategic instructions from the system prompt that the engine now
  owns, to stop double-control.

**Exit tests:** a fixed learner script yields a defensible strategy sequence;
persona changes do not change the sequence.

**Status: complete.** See `docs/PHASE3_PEDAGOGY.md`.

- `packages/shared/src/pedagogy.ts` owns the action, the ladder, the probe and
  the rephrase-to-modality switch; the orchestrator only resolves the task.
- Ladder state persists (`assistance_rung`, `rephrase_count`, `probe_count`,
  `modality`) and survives reload.
- Strategy prose removed from the system prompt; the decision block is
  authoritative. Gemini Live now receives the plan briefing too.
- Fixed learner script: explain -> hint -> hint -> demonstrate (visual).
  Persona parity asserted for six personas at the engine level and two through
  the API. Scenario B and E move to pass.

---

## Phase 4: Learner model, misconceptions and mastery (3 weeks)

**Goal:** remember what this student actually understands.

- Tables: `concepts`, `concept_state`, `evidence`, `misconceptions`.
- Mastery requires evidence from at least three contexts across two sessions,
  including one teach-back or reasoning explanation. A single correct answer
  cannot reach mastered.
- Misconception records: concept, wrong rule, evidence, first seen, recurrence.
  Deterministic checks for common cases plus the model diagnosis, reconciled.
- Context pack receives a compact concept slice and active misconceptions.
- Progress UI reads the real model. XP stays motivational, never mastery.

**Exit tests:** repeated error raises recurrence and changes the next strategy;
a lucky correct answer does not master; delayed recall can downgrade. Scenarios
C and G move to pass.

**Status: complete.** See `docs/PHASE4_LEARNER_MODEL.md`.

- Tables `concepts`, `concept_state`, `evidence` (append-only), `misconceptions`;
  `LearnerRepo` recomputes mastery from the ledger.
- Policy: 3 evidence kinds across 2 sessions including reasoning or teach-back;
  a wrong attempt is `attempt` and never counts as mastery evidence.
- Five deterministic misconception rules (fraction addition/comparison,
  distribution, exponents, signed integers) reconciled with the model diagnosis;
  recurrence is counted per session.
- A recurring misconception switches the next move to `demonstrate` with a
  worked example; the learner slice and active wrong rule ride in the context.
- Scenarios C and G pass. Remaining gaps: voice interruption (Phase 8) and
  blackboard writing annotations (Phase 5).

---

## Phase 5: Blackboard protocol v2 (3 weeks)

**Goal:** a real teaching surface, not a text log.

- New versioned ops: `create_section`, `create_table`, `create_graph`,
  `create_figure`, `reveal`/`hide`, `annotate`, `reorder`. Keep existing ops and
  the append-only log.
- Every object has a stable id, parent section and semantic role, so the tutor
  can refer to "the diagram from page 2".
- Speech-synchronised reveal markers: a step appears when it is spoken.
- Subject renderers: math axes and graphs, science labelled diagrams and process
  flows, language annotations, history timelines, geography maps.
- Student-created work on the board, graded against the activity structure
  (tldraw is already a dependency).
- Keep the versioned transaction path. No arbitrary executable code.

**Exit tests:** a graph renders from data; a five-step example reveals in sync; an
`update_object` changes one element; concurrent speech and board plans still ack.

**Status: complete (protocol + renderers), with a known spatial limit.**

- New validated ops: `create_section`, `create_table`, `create_graph`,
  `create_figure`, `reveal`, `hide`, `annotate`, `reorder` (old ops kept).
- Board objects carry `sectionId`, `role`, `hidden`, `revealStep`, `data` and
  `annotations`; the context lists section/object ids so "the diagram from page
  2" resolves to a real id.
- Data-first geometry in `packages/shared/src/figures.ts` (graph sampling, table
  widths, flow/diagram/timeline/map layouts), rendered by `opsBridge`.
- `payload.step` drives speech-synchronised reveals (five-step test).
- Student verdicts and writing feedback are `annotate` ops anchored to the
  student's own chalk object.
- Scenario F moves to pass; only voice interruption (Phase 8) remains.
- Known limit: panels are stacked with a per-editor panel cursor and are not
  re-flowed when a section is reordered; a hand-authored mixed board can still
  look tight. Free drag-and-drop layout is Phase 7.

---

## Phase 6: Persona, voice and teaching modes (1.5 weeks)

**Goal:** delivery separated from pedagogy, plus the missing modes.

- Settings: custom personality text, speaking rate, accent/voice selection where
  supported, per-subject defaults.
- Persona is presentation-only: wording, warmth and pacing only.
- Modes: `test` (no hints or reveals), `revision` (targets misconceptions and
  SRS), `teach_back` (student explains, engine scores reasoning), `explore`
  (bounded curiosity). All share lesson state and the learner model.
- Gate additions: a hint or reveal in test mode is a blocking failure.

**Exit tests:** persona parity suite (same script, six personas, identical
strategy sequence and coverage); test mode cannot leak an answer.

**Status: complete.** See `docs/PHASE6_PERSONA_AND_MODES.md`.

- Settings: `customPersonaText`, `speakingRate` (0.94 was hard-coded),
  `voiceAccent`, and per-subject `subjectDefaults` (persona, help level, mode).
- Persona remains presentation-only: `decidePedagogy()` has no persona input, and
  the six-persona parity suite proves only the persona block of the prompt differs.
- Modes `test`, `revision`, `teach_back`, `explore` added to `SESSION_MODES`,
  `MODE_GUIDANCE`, the session schema and the board's lesson popover; all share the
  lesson plan and learner model.
- Quality gate gained a tenth, blocking check (`mode_compliance`), plus a final
  clamp in `tutoring.ts` so even a repaired turn cannot carry a hint or reveal in
  test mode.
- Fixed a real popover bug found by this phase's screenshots: the lesson panel
  rendered off-screen (x = 2410 on a 1440 viewport) because an ancestor's backdrop
  filter changed the containing block; it is now portalled to `document.body`.
- Scenarios: new scenario I (teaching modes); E now covers six personas.
  `pass 8 | gap 1 | fail 0`.

---

## Phase 7: Activity engine v2 (2 weeks)

**Goal:** activities generated from objectives, with complete coverage.

- Generators from the structured document and concept graph: extend the current
  three exercise kinds with matching, ordering, fill-blank, multi-step numeric
  and rubric-scored short answer.
- Oral assessment with a reasoning rubric feeding evidence.
- Coverage enforcement in the orchestrator: every extracted activity is
  attempted and closed (done, needs review, follow-up assigned). Skipped is not
  a valid state.
- Long worksheets become sections with explicit resume points.

**Exit tests:** 25-activity fixture ends with 25 closed; restart resumes at the
right activity; no auto-solve unless requested.

**Status: complete.** See `docs/PHASE7_ACTIVITY_ENGINE.md`.

- Five new exercise kinds (`matching`, `ordering`, `fill_blank`,
  `numeric_steps`, `short_answer`) with deterministic scorers, built-ins and UI.
- `activityEngine.ts` generates exercises from table, list, definition, arithmetic
  and rubric shapes in the structured document; nothing is invented when the
  shape is absent.
- Coverage: `needs_review` is a closed state after `MAX_TASK_ATTEMPTS`, so a plan
  cannot stall; `planComplete` is one shared definition of finished.
- Sections and resume points: `lesson_tasks.section`, `resumeAt`,
  `resumeSection`, `complete`, and a "You are here" marker in the tracker.
- Oral reasoning rubric (`rubric.ts`) decides whether an answer counts as
  `reasoning` evidence instead of trusting length.
- New fixture `worksheet-25.pdf` and scenario J. `pass 9 | gap 1 | fail 0`.

---

## Phase 8: Quality evaluation and acceptance (2 weeks)

**Goal:** prove teaching quality across configurations.

- Pedagogy benchmark: 12 scenario scripts × 6 personas × mock plus two real
  providers when keys exist, scored on accuracy, clarity, strategy fit,
  coverage, hint quality, misconception handling and board/voice sync.
- Acceptance scenarios A to H with assertions on state, board ops, coverage and
  mastery transitions. Real recorded clips for interruption.
- Regression floor: no configuration may drop below the benchmark, and persona
  parity failures block a release.
- Report committed under `docs/eval/`.

**Exit:** all eight acceptance scenarios pass on mock and one real free model.

**Status: complete on mock; the real-model row is recorded as unverified.**

- Deterministic seven-dimension evaluator (`packages/shared/src/evaluation.ts`)
  with 14 unit tests.
- `pnpm bench`: 12 scripts x 6 personas against the real HTTP API, report in
  `docs/eval/` (json, md, html). Mock: 72 scripts, 240 turns, 100% on every
  dimension, persona parity identical, floor passed.
- `pnpm eval:floor` + `docs/eval/baseline.json`, wired into CI after the fast
  benchmark; a persona-parity break fails the build.
- Scenario D closed with the real `speech-barge-in.wav` clip over the runtime
  WebSocket plus an in-flight SSE turn. Acceptance scenarios: **pass 10, gap 0,
  fail 0**.
- Real free model attempted (`llama3.2`, `qwen2.5:1.5b` via local Ollama) and not
  feasible on this CPU-only machine: one turn exceeded the 300 s provider timeout.
  Timings in `docs/eval/REAL_MODEL_ATTEMPT.md`; the harness is ready.

---

## Sequencing and milestones

| Milestone | Phases | What it proves |
|---|---|---|
| M1 Structured lesson | 1 | The tutor knows the plan and the current activity |
| M2 Understands material | 2 | A full worksheet and a scanned page are usable |
| M3 Teaches on purpose | 3 | Strategy is deliberate and persona-independent |
| M4 Knows the learner | 4 | Misconceptions recur, mastery needs evidence |
| M5 Teaches visually | 5 | Graphs, tables, sections and synced reveals |
| M6 Complete modes | 6, 7 | Test, revert, teach-back, explore, coverage |
| M7 Proven quality | 8 | Acceptance A to H with a regression floor |

Critical path: 1 → 2 → 4 → 7 → 8. Phase 5 can run in parallel with 4 by a second
engineer; Phase 6 depends on 3.


---

## Phase 9: Teaching reflection (shipped)

**Goal.** Stop the tutor repeating an explanation that already failed, and make
"did that land?" a stored decision rather than an assumption.

- `packages/shared/src/reflection.ts`: seven approaches, a deterministic
  `reflectOnTurn` verdict (landed / partial / failed / unknown) built from
  signals the system already has, a ban list, an escalation to diagnosis after
  three distinct failures, and a 400-character briefing block.
- `reflection_events`: the ledger (approach, strategy, rung, modality, landing,
  evidence codes, recommendation). No chain-of-thought is stored.
- `decidePedagogy` accepts the verdict but only as a BAN: it may not choose the
  turn's strategy, so the orchestrator stays the single decision authority.
- `no_repeat_explanation`: an eleventh quality check (repair severity) that
  catches a reworded copy of the failed explanation.
- API + UI: `GET /api/sessions/:id/lesson` returns `reflection`; the move chip
  names the approach, and the lesson popover shows what was tried.
- Proof: scenario K, 19 shared reflection tests, 6 ledger tests, 4 HTTP tests,
  4 gate tests; ladder behaviour unchanged (scenario K `ladder-intact`).

**Deliberately not in this phase.** A learner-selectable style axis (Phase 10),
explanation levels (10), the six-level verification ladder (11) and the
prerequisite graph (12). Reflection records WHAT was tried; it does not yet know
WHY the concept is hard.


---

## Phase 10: Explanation levels and teaching styles (shipped)

**Goal.** Let the learner choose how deep the explanation goes and what kind of
teaching they want, without letting either control change a fact, a plan or a
grade.

- `levels.ts`: five depths, three modifiers, one fact-invariance sentence in
  every directive, and a deterministic step-down that never overrides an
  explicit choice.
- `teachingStyle.ts`: six styles expressed only as orderings over the Phase 9
  approaches, a conservative suggestion rule (two failures, never the current
  style, silenced by a refusal) and the parity rule in writing.
- Session columns `teaching_style`, `explanation_level`, `explanation_twist`,
  `style_suggestion_dismissed`; creation and PATCH accept them; the lesson route
  reports the level in force and any suggestion.
- `POST /api/sessions/:id/style-suggestion` accepts or refuses; the server
  computes the suggestion, so the client cannot name one.
- Interface: three new selects in the lesson popover, plus the suggestion card.
- Proof: scenario L, 16 shared tests, 9 HTTP tests, 4 prompt tests, engine parity
  across all seven settings.

**Deliberately not in this phase.** An app-wide default (belongs with subject
defaults), and the challenger style's difficulty ladder (a Phase 15 director
concern).


---

## Phase 11: Understanding verification (shipped)

**Goal.** Stop treating "I get it" as evidence, and make a concept's progress
depend on demonstrated understanding rather than on a fluent answer.

- `verification.ts`: six levels, six verifier kinds (explain, spot the wrong
  explanation, compare, complete the step, predict the next step, apply in a new
  case), deterministic judging into the Phase 4 evidence kinds, and the
  cross-session line mastery still has to cross.
- `decidePedagogy` answers a claim with a check and never with an assessment;
  test mode outranks it; two failed checks drop the ask to application.
- `lesson_state` carries the pending check so it survives a reload and appears
  in the briefing; the API returns it and the popover shows it.
- Proof: scenario M, 13 shared tests, 5 HTTP tests, 4 pedagogy tests.

**Deliberate deviation.** Task closure still happens on a correct graded answer
(the Phase 7 coverage guarantee); the verification gate applies to the concept's
mastery, and a self-report closes neither. See the phase document, section 5.


---

## Phase 12: Learner twin, prerequisites and controls (shipped)

**Goal.** Answer "is the idea underneath this one there?" before teaching the
hard one, and give the learner control over the record.

- `knowledgeGraph.ts`: ~40 seeded prerequisite edges across four subjects, a
  cycle-safe walk, `diagnoseRootCause` that picks the deepest weak prerequisite
  and cites the evidence, retention decay and confidence calibration.
- The orchestrator runs the diagnosis before a task is first taught; a weak,
  evidenced prerequisite turns the turn into a check about the earlier idea and
  records why. An explicit "just tell me" still overrides; the plan is untouched.
- `claims` is counted separately from evidence (Phase 11), so confidence can be
  compared with what the learner could show.
- API: `GET /api/learner/graph`, `DELETE /api/learner/history?confirm=true`.
- UI: "What this builds on" card with unknown-vs-weak chips, and a two-step
  forget control.
- Proof: scenario N, 13 shared tests, 6 HTTP tests.

**Deliberate deviation.** No `concept_edges` table: the graph is curriculum
content versioned in code, and learner-specific strength is derived, not stored.

---

## Phase 13: Interactive blackboard (shipped)

**Goal.** Let the student change something on the board and have the tutor see a
correct, server-computed result.

- `interactive.ts`: five kinds (`triangle`, `number_line`, `fraction_model`,
  `force_diagram`, `circuit`), declared controls, deterministic `recompute`,
  `applyInteraction` with visible refusals, `interactiveObjectsFromOps`.
- Ops `create_interactive` and `interact` in the shared schema; the whiteboard
  repo computes and stores the spec, and a student change is an ordinary
  append-only op.
- `POST /api/sessions/:id/board/interaction`; the tutor's next context carries
  the new values with an instruction not to recompute them.
- UI: `InteractiveBoardPanel` overlay with readouts, sliders and a series
  switch; optimistic change replaced by the server's answer.
- The scripted provider now answers the named topic instead of the fractions
  fallback, which is what made "Explain photosynthesis" show denominators.
- Proof: scenario O, 13 shared tests, 6 HTTP tests.

**Deliberate limit.** Manipulation is by declared controls, not free-form
dragging on the canvas; free drag needs a hit-test bridge and a different
conflict model, and is not built.

---

## Phase 14: What-if simulation (shipped)

**Goal.** Make the student commit to a prediction, then show them the curve the
code produced.

- `simulation.ts`: six registered pure simulators (`cooling`, `projectile`,
  `pendulum`, `population`, `dilution`, `lever`) with declared controls, refused
  invalid parameters, a prediction whose correct option is derived from the
  arithmetic, and a comparison of two runs.
- Routes `GET /api/what-if`, `POST /api/what-if/predict`,
  `POST /api/what-if/run`, and `POST /api/sessions/:id/what-if`, which also
  chalks the curve as a `create_graph` op.
- `/what-if` page: predict → check → run → chart, readings, summary, and a Now
  versus Doubled table.
- Proof: scenario P, 13 shared tests, 7 HTTP tests.

**Deliberate limits.** The registry is closed (no runtime simulation authoring),
a prediction is not mastery evidence, and nothing generates an experiment on its
own, so brief item A9 stays partial.

---

## Phase 15: Lesson director and learner control (shipped)

**Goal.** Let the lesson be steered by the learner, and let the tutor choose
from more than eight moves without inventing its own plan.

- `director.ts`: `LessonControlState` (running / paused / exploring, with a
  curiosity trail), the control functions, the briefing lines, and `directAction`
  which refines the pedagogy engine's action from lesson evidence. Six new
  actions with rules that name the action they replace.
- `LessonState.control` persisted in `lesson_state.control` (one JSON column,
  malformed values ignored); `POST /api/sessions/:id/lesson/control`; the lesson
  read returns the control state.
- UI: Pause / Detour / Back to the plan in the lesson settings popover, plus an
  "Off the plan" or "Paused" chip in the header.
- Fixture fix: the scripted provider no longer answers every "teach me X" with a
  photosynthesis explanation.
- Proof: scenario Q, 14 shared tests, 7 HTTP tests.

**Deliberate limits.** The trail is flat, a detour lasts one turn, nothing
proposes a detour, and there is no pause timer.

---

## Phase 16: Mistake museum, reverse teaching and forecast (shipped)

**Goal.** Make the learner model usable: what to fix, what the student can
explain, and what to take on next.

- `museum.ts`: spaced resurfacing (1/3/7/14 days), due selection, a retire path
  that only accepts a correct answer with reasoning, and briefing lines.
- `assessTeachBack` in `rubric.ts`: six axes with verdicts and evidence, one
  concrete next step, accuracy `unverified` unless the grader supplied it.
- `predictNextConcepts` in `knowledgeGraph.ts`: ready / practise /
  needs-prerequisite, blockers named from evidence, capped per bucket.
- Persistence: `next_due_at`, `resurfaced_count`, `overcome_at`,
  `overcome_evidence`; `lesson_state.teachback`. Routes
  `GET /api/learner/museum`, `POST /api/learner/museum/:id/overcome`,
  `GET /api/learner/forecast`.
- UI: mistake museum and "What to work on next" on Progress, "Your
  explanation" card in the workspace.
- Proof: scenario R, 18 shared tests, 6 HTTP tests.

**Deliberate limits.** Resurfacing only fires on a lesson about the same
concept, the axes read wording rather than truth, and the forecast covers the
seeded curriculum only.

---

## Phase 17: Living environments and cross-subject connections (shipped)

**Goal.** Finish the brief: a lesson object that grows, and honest links between
subjects.

- `environment.ts`: map / cell / timeline builders, date ordering in code, an
  append-only entry model and a validation guard.
- Ops `create_environment` and `environment_entry`; the whiteboard repo stores
  the environment as data and refuses an unknown kind or a bad target.
- `connections.ts`: 18 seeded cross-subject links with reasons; matched after
  normalization, briefed once per lesson, browsable at `GET /api/connections`.
- UI: `EnvironmentPanel` (SVG for cell and map, an ordered list for a timeline,
  with a caption saying it is schematic) and a connection line in the lesson
  popover.
- Proof: scenario S, 11 shared tests, 5 HTTP tests.

**Deliberate limits.** No map projection, no cell simulation, curated links only.

---

## Non-goals until Phase 8

3D models, virtual labs, maps, timelines and story lessons are deliberately
deferred. They are the easiest way to spend weeks without moving teaching
quality. Build them on top of the orchestrator, not beside it.

---

## Open decisions

1. Maximum model calls per turn (recommend 2 plus 1 repair) and document
   processing budget.
2. Vision cost for scanned PDFs.
3. Mastery strictness (recommend three evidence types across two sessions).
4. Whether Phase 5 extends the current board renderer or replaces it.
5. The measurable definition of persona parity (recommend identical strategy
   sequence, coverage and assessment outcomes).
