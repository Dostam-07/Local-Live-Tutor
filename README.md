<div align="center">

# 🧑‍🏫 AI Teacher — the chalkboard tutor

### Your own live tutor. On a real chalkboard. In any subject.

**It talks. It writes with chalk while it talks. You just answer out loud — like a real lesson.**

[![Node](https://img.shields.io/badge/node%20%3E%3D-20-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![WCAG 2.1 AA](https://img.shields.io/badge/WCAG-2.1%20AA-4A90D2)](#-privacy--safety)
[![No mock data](https://img.shields.io/badge/mock%20data-never-red)](#-contributing)
[![MIT License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![CI](https://github.com/Dostam-07/Local-Live-Tutor/actions/workflows/ci.yml/badge.svg)](https://github.com/Dostam-07/Local-Live-Tutor/actions/workflows/ci.yml)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Free models only](https://img.shields.io/badge/LLM-100%25%20free%20models-success)](#-quick-start-2-minutes)

**Math · Science · English · History · Geography · CS · Languages — anything you're studying**

*[Quick start](#-quick-start-2-minutes) · [Screenshots](#-see-it-in-action) · [How a lesson works](#-how-a-lesson-works) · [Why it's different](#-why-its-different)*

</div>

---

<div align="center">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/01-welcome.png"/>
  <img src="docs/screenshots/hero.gif" alt="AI Teacher in action: the full-screen welcome board with four starter topics, then a live photosynthesis lesson with violet tutor writing, a diagram, the right action rail and floating chat" width="800"/>
</picture>
<p><em>▲ The new full-screen lesson stage: pick a starter topic, then the tutor talks, writes in color-coded chalk, and illustrates. <sub>(Static fallback shown if your OS requests reduced motion.)</sub></em></p>
</div>

No sign-up. No forms. You open the app and a chalkboard asks:

> **"What are we learning today?"**

You *say* it, *type* it, or *upload a photo/PDF* of your homework — and the tutor starts teaching. That's the whole onboarding.

**New Session is the home screen.** Every visit opens on the full-screen welcome board with four ready-to-start topics (and more under *More ideas*) — nothing is created until you pick a topic, speak, type, or upload. The board fills the whole window; voice and every action sit in a glass rail on the right, while the conversation floats in a translucent dock at the bottom left. Your lessons live one click away under *My learning*.

---

## The interface at a glance

- **Full-screen chalkboard.** No stacked toolbars eating the lesson. The board fills the viewport on both the welcome page and every lesson.
- **Every visual renders whole.** A picture, a diagram, a chart or a worksheet is never cropped: images keep their intrinsic aspect ratio and use the full media column, the cell/map panel and the interactive card are sized to their block, charts draw both axes with numbered ticks, axis names and the plotted curve, and a visual taller than the reading area is scaled down rather than cut. Measured at 7 viewports and 4 zoom levels (1456 assertions): `scripts/verify-visual-rendering.mjs`.
- **The lesson is one document.** Headings, prose, diagrams, tables, equations and live widgets are laid out by a single engine (`packages/shared/src/boardLayout.ts`): prose keeps a readable measure, media uses up to 1240 units of width, a diagram can sit beside the explanation that follows it, and a narrow screen falls back to one column. The board scrolls continuously, earlier work stays put, and nothing ever overlaps. Measured at four widths: zero collisions, 75-88% of the viewport width in use (`scripts/verify-board-layout.mjs`).
- **One action rail.** Voice, Hint, Explain, Quiz, Cards, Write, Upload, Save and Clear live in a vertical glass dock on the right (a scrollable strip on phones).
- **Floating conversation.** The tutor's live caption, full transcript link and the ask-anything input sit in a translucent dock, so the board stays visible while you talk.
- **Five ways in.** The welcome board opens with four starter topics (eight more under *More ideas*), plus voice, typing, photo/PDF upload and study-link import.
- **Color-coded chalk.** Questions in blue, facts in white, answers in green, AI explanations in violet, your own words in pink — so you can scan a lesson at a glance.

---

## Document intelligence

A worksheet is not a blob of text. Upload a 4-page PDF and the tutor reads it page by page, splits it into the actual questions, keeps tables and diagrams as their own blocks, and remembers where every question lives.

<div align="center">
<table>
<tr>
<td width="50%">

**Every question, with its page.**
The 20-question fixture comes back as 20 activities spread across pages 1 to 4; the tracker names the source shape (pages, sections, blocks).

<img src="docs/images/phase2-activities.png" alt="The worksheet activity tracker showing 20 activities and the source summary line" width="100%"/>

</td>
<td width="50%">

**Read once, then cached.**
The structured document is written next to the upload and reused, so reopening a lesson does not re-parse the file.

<img src="docs/images/phase2-workspace.png" alt="A lesson workspace opened on an uploaded fractions worksheet" width="100%"/>

</td>
</tr>
</table>
</div>

- **Page-aware PDF text.** Line breaks survive extraction, so question markers stay at the start of a line.
- **Question-level segmentation.** `3.`, `12)`, `Q4:` and `Activity 5.` split into separate activities with page numbers; prose handouts still fall back to paragraphs.
- **Blocks, not walls of text.** Headings, lists, tables (with rows), equations and question groups live in a `StructuredDocument`.
- **Diagrams are figures.** A slide with real shapes produces a figure block with a caption; a text box does not count as a diagram.
- **Scanned PDFs are read, not rejected.** The first four page images go through the configured vision model.
- **The tutor gets a brief, not the whole document.** Sections with page ranges, figures and the activity count are injected before each turn, which is what makes "activity 7 on page 2" possible.

Measured on the fixtures in `apps/backend/tests/fixtures/documents/`: 20 of 20 activities (was 1), 5 of 5, 3 of 3, one figure block, and a scanned PDF that uploads instead of returning 422. Details: [`docs/PHASE2_DOCUMENT_INTELLIGENCE.md`](docs/PHASE2_DOCUMENT_INTELLIGENCE.md).

---

## Teaching decisions are code

What the tutor does next is decided before the model writes a word. A deterministic engine picks the move, and the model's job is to say it well.

<div align="center">
<img src="docs/images/phase3-strategy.png" alt="Lesson dock showing the Move chip: demonstrate, similar example" width="70%"/>
</div>

- **Explain, hint, question, correct, demonstrate, assess, recap.** One action per turn, chosen from the student's signal and the plan.
- **An assistance ladder, not a vibe.** Encourage, guiding question, contextual hint, smaller steps, similar example, explain, capped by the session's help level.
- **Two rephrasings, then a different representation.** The third "I still don't get it" arrives as a diagram, a worked example or an analogy, never the same paragraph again.
- **Bare answers get probed.** "5/12" with no working does not close the task; the tutor asks how the student got there first.
- **Personality never changes the teaching.** Six personas produce the identical strategy sequence for the same learner script; only the wording differs.
- **The dock shows the move.** `Move: demonstrate · similar example`, read back from the plan, not from the model's own claim.

Details: [`docs/PHASE3_PEDAGOGY.md`](docs/PHASE3_PEDAGOGY.md).

---

## What the student actually understands

XP is motivation. Mastery is evidence, and the two are now separate.

<div align="center">
<img src="docs/images/phase4-mastery.png" alt="Progress page listing concepts with mastery levels, evidence counts and an active misconception" width="80%"/>
</div>

- **A learner model, not a score.** Concepts, per-student state and an append-only evidence ledger live in the database.
- **A lucky answer cannot master anything.** One correct answer is `practicing`; mastery needs three kinds of evidence across two sessions, including reasoning or a teach-back.
- **Misconceptions are records, not adjectives.** `1/2 + 1/3 = 2/5` is stored as "adds numerators and denominators", with a recurrence count and the sessions where it appeared.
- **The next lesson changes because of it.** A wrong rule seen twice switches the teaching move to a worked counter-example.
- **Forgetting downgrades.** A failed recall after a week drops a mastered concept back to proficient.
- **The tutor sees the slice.** Level, evidence and the active wrong rule ride in the context pack and in live voice, not just in the UI.
- **Progress reads the model.** The page lists concepts with level, evidence and "Working on: ..." instead of a bigger XP number.

Details: [`docs/PHASE4_LEARNER_MODEL.md`](docs/PHASE4_LEARNER_MODEL.md).

---

## A board that can show, not just say

The tutor now describes what to draw as data, and the board renders it: sections, tables, graphs, labelled figures, and notes anchored to the student's own words.

<div align="center">
<img src="docs/images/phase5-board.png" alt="A lesson board with a section title, a three-step flow diagram, a graph with axes and a table, plus an annotation on the student's line" width="85%"/>
</div>

- **Data-first figures.** A graph is an expression and a range, sampled with the same safe parser the exercises use; a table is cells; a flow is parts in order.
- **Stable ids and sections.** Every object has an id and a section, so the tutor can say "the diagram from page 2" and mean a real object.
- **Speech-synchronised reveals.** A step appears when it is spoken; five-step examples no longer land all at once.
- **Annotate, do not overwrite.** Verdicts and writing feedback attach to the student's own chalk object instead of floating separately.
- **Rearrange without rewriting history.** `reorder` moves an item inside its section while the append-only log keeps every revision.
- **No arbitrary code on the board.** Every op is a validated shape in one discriminated union; unknown ops are dropped, not executed.

<div align="center">
<img src="docs/images/phase13-interactive-board.png" alt="A force diagram on the chalkboard with Mass and Force sliders and server-computed acceleration and weight" width="85%"/>
</div>

- **Interactive objects.** Five kinds (`triangle`, `number_line`, `fraction_model`, `force_diagram`, `circuit`) with declared controls. The student moves a control; the server recomputes and appends an ordinary `interact` op; the tutor's next turn is told the new values and forbidden from inventing its own.
- **Refusals with a reason.** Out-of-range values, unknown properties and contradictions ("you cannot shade 6 of 4 parts") are rejected, not snapped.

Details: [`docs/PHASE5_BLACKBOARD.md`](docs/PHASE5_BLACKBOARD.md), [`docs/PHASE13_INTERACTIVE_BOARD.md`](docs/PHASE13_INTERACTIVE_BOARD.md).

---

## How the tutor sounds is not how it teaches

Style and pedagogy are now separate systems. Six personas, your own style notes,
a speaking rate and a voice accent change *delivery*. They cannot change a teaching
decision, a hint ceiling or a grade.

<div align="center">
<img src="docs/images/phase6-modes.png" alt="The lesson settings panel open over the board, showing subject, grade level, help style and a Mode dropdown set to Revision" width="85%"/>
</div>

- **Eight modes, one engine.** `learn`, `homework`, `practice`, `review`, `test`,
  `revision`, `teach_back` and `explore` all share the lesson plan and the learner
  model. A mode constrains what is allowed; it never gets its own teaching logic.
- **Test mode cannot leak.** The engine returns a question with hint level 0, the
  quality gate fails a hint as a blocking error, and a final clamp strips one if a
  repair still produced it. Asking for the answer three times changes nothing.
- **Teach it back.** An explanation is graded as reasoning and recorded as
  `teach_back` evidence, so explaining earns mastery credit that guessing does not.
- **Persona parity is measured, not claimed.** The same eight-message script, run
  for all six personas, produces an identical strategy sequence, and the system
  prompt they receive differs only inside the persona block.
- **Yours to tune.** Style notes, speaking rate and accent live in Settings; per
  subject defaults (persona, help level, mode) apply to new lessons.

<div align="center">
<img src="docs/images/phase6-persona.png" alt="Settings showing the tutor persona panel with teaching style, read-the-room, own style notes, speaking rate and voice accent" width="85%"/>
</div>

Details: [`docs/PHASE6_PERSONA_AND_MODES.md`](docs/PHASE6_PERSONA_AND_MODES.md).

---

## Every worksheet activity gets taught, and none is skipped

A 25-activity worksheet becomes a 25-task plan. Activities can now become real
exercises generated from the worksheet's own text, and a reload resumes exactly
where the student stopped.

<div align="center">
<img src="docs/images/phase7-coverage.png" alt="Worksheet activity tracker showing 25 activities, a You are here resume marker on activity 3, and a Practise button on an activity with a generated exercise" width="85%"/>
</div>

- **Eight exercise kinds.** Matching, ordering, fill in the blank, multi-step
  numeric and rubric-scored short answer join the three original interactions.
  Every one is scored in shared code, never by a model.
- **Exercises from the material.** A two-column table becomes matching, a numbered
  list becomes ordering, a definition sentence becomes fill-in-the-blank, an
  expression like `2/3 + 1/4` becomes a four-step numeric walk, and a stated
  objective becomes a writing rubric. If the shape is not in the document, nothing
  is invented.
- **Closed means closed.** A task ends `done` or, after three honest attempts,
  `needs_review`. A parked task is listed in the plan briefing rather than
  silently dropped, so the lesson never stalls on one activity.
- **Resume, not restart.** The plan stores the section and the resume point, and
  the tracker marks the row with "You are here" before the student types anything.
- **Reasoning is graded as reasoning.** A four-criterion rubric decides whether an
  answer earns reasoning evidence, so "5/6 because I said so" no longer counts.

Details: [`docs/PHASE7_ACTIVITY_ENGINE.md`](docs/PHASE7_ACTIVITY_ENGINE.md).

---

## Practise by moving pieces, not by guessing

Connecting ideas, filling cells, labelling a diagram, putting steps in order and
sorting cards into groups: five interactive activity kinds, each graded in
TypeScript from the activity's own answer key, each followed by real teaching.

<div align="center">
<img src="docs/images/phase20-match-linked.png" alt="A match-the-following activity on the plant cell: two columns of cards connected by lines, each labelled Linked to, with a Change control per answer" width="85%"/>
</div>

- **Built for the concept being taught, not a stock quiz.** The lesson's current
  concept picks the format and the content: a process becomes ordering, a
  confusion becomes matching, a grouping mistake becomes sorting. Seven concepts
  across four subjects are authored today, and a concept outside that bank returns
  "nothing was invented" rather than a generic worksheet.
- **Five outcomes, never a silent zero.** Correct, partial, incorrect, incomplete
  or "I need you to clarify" - with per-item feedback that names the concept behind
  the confusion ("What this shows: confuses cell wall with another part").
- **The teaching continues after the grade.** Every result offers only the moves
  that fit it: explain again, give me a hint, why is this wrong, teach me
  differently, try again, easier or harder, show the solution. The teaching ones
  are real tutor turns, so a different approach is a different explanation.
- **Wrong answers cannot raise mastery.** Only a clean run writes correct-answer
  evidence to the learner model; a wrong run records a zero-weight attempt. A test
  submits two fully wrong runs and asserts the concept has not moved.
- **Interrupted work comes back.** The draft, attempts and hint count are saved
  as the learner works, keyed per lesson, so closing the laptop does not close the
  activity.
- **Mouse, finger or keyboard.** Drag, or tap a card and then its answer; reorder
  with arrow buttons or arrow keys. Correctness is never colour alone.

Verified in a real browser end to end: `node scripts/verify-activities.mjs`
(18 checks, `ACTIVITY CHECK PASSED`).

Details: [`docs/PHASE20_INTERACTIVE_ACTIVITIES.md`](docs/PHASE20_INTERACTIVE_ACTIVITIES.md).

---

## Every screen, every size, every learner

The workspace is measured, not eyeballed: ten viewports from 320 to 2560 px and
four zoom levels, with automated accessibility checks, at every run.

<div align="center">
<img src="docs/assets/workspace-mobile.png" alt="The teaching workspace on a phone: the board keeps the screen, the tutor panel collapses to a sheet with one tap" width="32%"/>
<img src="docs/assets/workspace-tablet-portrait.png" alt="Tablet portrait: the same lesson, the same board, a dock that leaves the chalk visible" width="32%"/>
<img src="docs/assets/workspace-desktop.png" alt="Desktop: the board uses the width to the right of the tutor panel, which can be collapsed" width="32%"/>
</div>

- **The tutor panel never owns the screen.** It collapses to a sheet with a
  visible toggle, scrolls internally, and on wide screens the lesson's content
  column starts to the right of it.
- **Nothing leaves the viewport.** The toolbar snaps and pads so its last control
  is reachable; no reachable control is off-screen at any tested size; every
  control is at least 24 px, primary ones 44 px.
- **Zoom holds up.** 100, 125, 150 and 200 percent: no horizontal page overflow,
  no control lost, no text clipped by a fixed height.
- **Accessibility is asserted, not claimed.** axe-core on the live workspace
  reports zero critical or serious WCAG 2.2 AA violations; `Tab` lands on a
  visible focus ring, `Escape` closes dialogs, and `prefers-reduced-motion`
  collapses every transition.
- **A visual must belong to the lesson.** `visualFitsLesson` refuses a plant-cell
  plate in a heart lesson and a quadratic chart in a fractions lesson, on the API
  and inside the tutor's own op filter.

Verified: `node scripts/verify-ux-overhaul.mjs` - **85/85 checks** across the ten
viewports, the four zoom levels, axe, keyboard, reduced motion and ten
topic-relevance lessons (`docs/ux-overhaul-report.json`).

Details: [`docs/PHASE22_UX_OVERHAUL.md`](docs/PHASE22_UX_OVERHAUL.md).

---

## Visuals that teach, not decorate

Some things cannot be taught with chalk. The tutor now chooses the medium - a
detailed plate, a real 3D model you can turn, or a lab you can push - and says
why.

<div align="center">
<img src="docs/images/visual21-cell-3d.png" alt="A 3D plant cell on the blackboard with camera views, a part list, hide and separate controls, and the honest caption underneath" width="85%"/>
</div>

- **The engine picks by capability, not by habit.** Structure you must turn over
  gets a 3D model; layered anatomy gets an illustration with depth; a relationship
  gets a lab. A concept with no authored visual is refused by name rather than
  filled with boxes.
- **Thirteen drawn plates.** A plant cell with grana and cristae, a heart with four
  chambers and valve cusps, a leaf cross-section, a water cycle with five stages,
  a world map, skin layers, Earth's interior, solids, a measured triangle. Every
  label is placed by arithmetic, so no label lands on the artwork or on another
  label - a test asserts it for all thirteen.
- **Seven real 3D models.** Plant and animal cells, the heart, molecules at their
  measured bond angles (water 104.45, methane 109.47), the solar system, Earth's
  layers, and solids. Drag to turn, scroll to zoom, click a part to select it,
  hide the wall to look inside, separate the parts, jump to a named view.
- **The tutor drives the scene.** Fifteen validated actions - zoom, highlight,
  hide, separate, annotate, animate - are applied by a reducer that refuses an
  unknown part with a reason and records every move on the append-only board log,
  so a reload shows the same scene.
- **Eleven labs, each with its formula.** The inclined plane prints
  a = g(sin θ − μ cos θ), the lamp prints I = P/4πr², and each lab is badged
  **measured** or **conceptual**. A lab cannot claim "measured" without a formula;
  a test fails the build if it tries.
- **A gate that cannot invent a pass.** Ten quality dimensions are scored from
  measurements - overlaps, clipped shapes, label collisions, smallest label,
  width share, keyboard reach, first frame, frame rate, relevance, pieces
  rendered. What nobody measured reports "not measured".
- **It degrades honestly.** No WebGL means the labelled drawing and a sentence
  saying why, not an empty box.

Verified in Chrome: `node scripts/verify-visual-intelligence.mjs` builds the
ten-visual test lesson and measures it - 96/96 checks, `VISUAL CHECK PASSED`
(`docs/visual-intelligence-report.json`).

Details: [`docs/PHASE21_VISUAL_INTELLIGENCE.md`](docs/PHASE21_VISUAL_INTELLIGENCE.md).

---

## Measured, not asserted

Twelve scripted lessons run against the real API for all six personas, every turn
scored on seven dimensions, and a floor that fails the build when quality or
persona parity drops.

<div align="center">
<img src="docs/images/phase8-benchmark.png" alt="The pedagogy benchmark dashboard: 100% overall, persona parity identical, floor passed, seven dimension rows and a personas table" width="85%"/>
</div>

- **Seven dimensions that can fail.** Accuracy (grading agrees with the expected
  answer), clarity (speakable prose, short), strategy fit (the written rule,
  where one exists), coverage (tasks actually closed), hint quality (no leaks, no
  reveals), misconception handling (a repeated wrong answer does not get the same
  move), and board/voice sync (teaching and quiz turns chalk something).
- **A committed floor.** `pnpm eval:floor` compares the last run with
  `docs/eval/baseline.json`; a persona-parity break fails the build.
- **The last acceptance gap is closed with real audio.** Recorded barge-in frames
  over the runtime socket cancel a turn that is actually streaming.
- **Honest about the mock.** The mock is a scripted provider, so 100% means the
  product rules hold, not that teaching quality is proven. The real-model attempt
  and its measured timings live in `docs/eval/REAL_MODEL_ATTEMPT.md`.

Details: [`docs/PHASE8_EVALUATION.md`](docs/PHASE8_EVALUATION.md).

---

## 🎬 See it in action

<div align="center">
<table>
<tr>
<td width="50%">

**Live lesson: the tutor talks and chalks.**
Every key point is written on the board while it's spoken, in color-coded chalk: questions in blue, facts in white, answers in green, AI explanations in violet, your own words in pink.

<img src="docs/screenshots/02-lesson.png" alt="A full-screen photosynthesis lesson with violet tutor writing, a labeled diagram, the right action rail and the floating chat dock" width="100%"/>

</td>
<td width="50%">

**Study notes you can keep.**
Download a compact but complete printable page of everything explained, with the worked problem, key ideas, quiz feedback and visuals. Print it or save it as PDF from the browser.

<img src="docs/screenshots/03-notes.png" alt="A printable study-notes page with key ideas, step-by-step explanations and a lesson diagram" width="100%"/>

</td>
</tr>
<tr>
<td width="50%">

**A quiz you answer out loud.**
The tutor asks, chalks the question, and the answer card appears with its choices — speak, type or tap. Hints, explanations and the final answer stay locked until you have had a real attempt.

<img src="docs/screenshots/03-quiz.png" alt="A live quiz on the chalkboard with the answer card showing four choices and the engine move chip" width="100%"/>

</td>
<td width="50%">

**A tutor with personality.**
Friendly, calm, sweet, sarcastic, Gen-Z, or strict-teacher — same teaching decisions, the tone you learn best with. Add your own style notes, set the speaking rate and the accent, and pick the voice: **female, male, or auto**.

<img src="docs/screenshots/04-settings.png" alt="Settings with the Tutor persona panel: teaching style, read the room, your own style notes, speaking rate and voice accent" width="100%"/>

</td>
</tr>
<tr>
<td colspan="2">

**My learning — everything you've studied.**
Pick up where you left off, see the topics where questions were missed, revisit uploaded worksheets, and open any finished lesson or its transcript. Progress, not a chat log.

<img src="docs/screenshots/05-history.png" alt="My learning page: continue where you left off, topics with missed questions, uploaded study materials and completed sessions" width="100%"/>

</td>
</tr>
</table>
</div>

---

## 🤔 Why it's different

Most AI study tools are chat boxes. **AI Teacher is a classroom.**

| | Typical chatbot tutor | 🧑‍🏫 AI Teacher |
|---|---|---|
| **Interaction** | Type messages, read walls of text | **Talk out loud** — continuous voice conversation, like a real lesson |
| **Memory of the lesson** | Scroll back through chat | A **chalkboard**: the tutor writes each step while speaking; it's the lesson's persistent memory |
| **When you forget the question** | Re-scroll | It's **still on the board** |
| **Your thinking** | Buried in the log | Your words are **chalked in pink** — right or wrong — with a why line under them |
| **Pictures** | Rarely | The tutor **draws diagrams** when a picture helps you understand |
| **Motivation** | None | **XP, levels, streaks, badges** — earned with real quiz marks |
| **The ending** | …nothing | The tutor **erases the board, chalks a recap, and signs off** — then hands you the lesson as a **PDF** |

And the core principle, always: **it guides you to the answer — it doesn't hand it to you.** Hints escalate step by step, it quizzes before revealing, and it explains fully only when you ask.

---

## ✨ What it does

- 🗣️ **Talk it out** — continuous voice conversation with automatic turn detection (~1.2s of silence sends your turn), live captions, echo control (the mic pauses while the tutor speaks), and barge-in (interrupt anytime). Interject with questions mid-explanation — it's a conversation, not messages.
- 🖍️ **A chalkboard that remembers** — every question, fact, answer, and explanation is chalked in its own color. Text wraps and scrolls like a real blackboard. Your words land in pink before the tutor responds, with a ✓/✗ why-line when graded.
- 🖐️ **Objects you can change, not just read** — ask about forces, fractions, angles, number lines or circuits and the board carries a live object: drag a slider and the value is recomputed on the server (20 N on 5 kg is 4 m/s²; double the force and the tutor talks about 8). The model picks the object, never the result, an impossible value is refused with a reason, and the change lands in the append-only board log so the next turn explains the same number you just saw.
- 📸 **Photo & PDF homework** — snap your worksheet, upload it, confirm what the tutor read (nothing starts without your OK), and learn from it. Free vision models do the reading.
- 📚 **Worksheets read as worksheets** — a 4-page PDF becomes 20 question-level activities with page references, plus tables, headings and figures as their own blocks. A scanned PDF is read page by page with vision instead of being rejected.
- ✅ **Every activity gets attempted and closed** — the plan runs the worksheet 1:1, parks a task after three honest attempts instead of stalling, and a reload resumes at the exact activity and section you stopped on.
- 🎮 **Exercises, not just questions** — eight kinds (label a diagram, move the numbers, run a scenario, matching, ordering, fill in the blank, multi-step numeric, rubric-scored writing), five of them generated from the worksheet's own text.
- 🔁 **It notices when its own explanation failed.** Each teaching turn is judged on what the student actually did next, the approach that was used (direct, step-by-step, analogy, story, drawing, real-world, guided discovery) is recorded, and a failed one is never reused on that concept. After three different explanations fail, it stops explaining and asks a diagnostic question instead.
- 🎚️ **It explains at the depth you ask for.** Five levels from "explain like I'm five" to advanced, three example styles, and six teaching styles (storyteller, explorer, challenger, patient guide, visual thinker, real-world connector). Choosing one never changes a fact, a plan or a grade, and a style is only ever suggested, never switched on for you.
- ⏸️ **You steer the lesson** — pause it, ask something off the plan, then come back. A pause really holds (no hints, no quiz), a detour is answered in one turn with the plan left exactly where it was, and the trail of what you explored sits beside the plan instead of replacing it. The tutor also has fourteen moves now, not eight: when a wrong rule survives a counter-example it asks what rule you are using, when your attempts are spent it solves one complete example, and at the end of a section it summarizes before moving on.
- 🕸️ **It knows what your learning builds on.** Concepts have prerequisites (fractions before equivalent fractions before fraction addition), and a gap is only ever called a gap when your own work shows it: an untouched prerequisite stays "unknown", never "weak". If an earlier idea is missing, the tutor checks that first instead of re-teaching the harder one.
- 🧪 **What if you changed it?** — six real simulations (cooling, projectile, pendulum, population, dilution, lever). Predict first, then run: every curve comes from a fixed rule in code, so your prediction is checked against arithmetic rather than a stored answer key. Run it inside a lesson and the curve lands on the chalkboard for the tutor to talk about.
- ✅ **"I get it" is not proof.** Saying you understand earns a check, not a tick: explain it in your own words, spot the wrong explanation, finish a half-done step, or use it somewhere the lesson never went. Nothing is recorded as understanding until an answer shows it, and claims never add up to mastery.
- 🧾 **A mistake museum, and an honest way out of it** — every wrong rule your work exposes is recorded with a date and scheduled to come back (a day, three days, a week, a fortnight). It is only retired by a correct answer that shows the reasoning; there is no "clear" button. Progress shows the open rules, the retired ones, and the evidence that closed them.
- 🪞 **Explain it back and get six things, not a mark** — accuracy, completeness, clarity, structure, an example, and whether you know where the idea stops working. Accuracy is only claimed when it was actually graded; otherwise the card says so and gives you one next step.
- 🗺️ **Places, cells and timelines that grow** — the tutor can build a plant cell, a sketch map or a dated timeline on the board and add to it one part at a time, instead of redrawing the picture each turn. Markers carry a name and a role, timelines are sorted by date in code, and the caption says plainly that the map is schematic and the cell is not to scale.
- 🔗 **Subjects that point at each other** — eighteen curated links (fractions to musical note values, photosynthesis to the agricultural revolution, coordinates to graph axes) with the sentence a teacher would say. A lesson mentions one at most once, and a concept with no real link gets none rather than a plausible-sounding guess.
- 🧭 **A forecast you can check** — "what to work on next" ranks concepts as ready, worth another pass, or blocked by a named earlier idea, using your own evidence. An idea nobody has practiced is called unknown, never weak.
- 🧠 **A learner model, not a score** — mastery needs evidence of the right kinds across sessions (including a teach-back and a delayed recall), and a repeated wrong rule is stored, counted, and answered with a worked counter-example next time.
- 🎯 **Self-driving lessons** — the tutor decides the moment to quiz, hint, explain fully, or deal flashcards. It classifies the subject itself (photosynthesis → Science, WWII → History) and updates the pill live.
- 🃏 **Quizzes, flashcards & marks** — multiple-choice or spoken, graded honestly with a server-side fallback so an answer is never lost. Voice-driven flashcards with mastery tracking across sessions.
- 🏆 **Gamified** — XP, levels every 50 XP, answer streaks, daily streaks, six badges, and encouragement notes that escalate from "🎉 You're doing great!" to "⚡ UNSTOPPABLE!"
- 🎭 **Six personas, three voices** — friendly, calm, sweet, sarcastic, genz, or strict; female, male, or auto voice. Change it mid-lesson from the 📖 pill.
- 🧭 **Reads the room** — with adaptive persona on, a struggling stretch drops the jokes and slows down; a cruising stretch celebrates and raises the challenge. Tone flexes, teaching never does.
- ⏰ **Patient, like a real tutor** — step away or think for a while and the tutor gently checks in after a quiet spell ("Take your time — I'm here when you're ready"), spoken like a person, never a timeout. It never marks you wrong, never spoils the answer, and fires at most once until you're back. Tunable in Settings (1–5 minutes, or off).
- 🌍 **Multilingual lessons** — 13 languages including Spanish, French, German, Hindi, Chinese, Japanese, Arabic, and Hebrew. "Match my language" mirrors whatever you speak or type; pin a language from the 📖 pill (or Settings) to lock the whole lesson in it — teaching, board chalk, quizzes, flashcards, and the tutor's voice all switch. Hindi lessons speak Hindi math ("जमा", "बराबर"), split sentences on the danda (।), and the mic listens in that language from the very first word on the welcome board. No OS voice pack for your language? Install a Piper voice model (below) and lessons speak it **fully offline**.
- ↔️ **Right-to-left lessons** — Arabic and Hebrew get a mirrored chalkboard: the chalk column flows right-to-left, text is right-aligned, and every text surface (captions, quiz card, answer box) renders bidi correctly with `dir=auto`. The tutor is prompted to write naturally RTL, punctuation on the left.
- 🔊 **Offline voices (Piper)** — run a local [Piper](https://github.com/rhasspy/piper) HTTP server, drop voice models in the voices folder, and languages your OS has no voice for (Arabic, Hebrew, Hindi…) are spoken by Piper — no internet, no cloud TTS. Settings shows exactly which languages have offline voices installed.
- 👨‍👩‍👧 **Multi-student profiles** — everyone at the chalkboard keeps their own defaults, lessons, XP, and streaks. Switch learners from the header; no accounts needed.
- 📊 **Engagement patterns for parents** — the Parent view shows when each student goes quiet (and for how long), when they come back, and how that differs per subject — real data from the tutor's gentle check-ins, framed as thinking time, not trouble.
- 🧠 **Lessons remember how they were taught** — persona, voice, and language are saved *per lesson*, so reopening an old session picks up exactly the tutor you left.
- 🖼️ **Illustrations on demand** — the tutor pins generated diagrams and portraits into the chalk flow wherever a picture genuinely helps.
- 📄 **PDF export** — one click downloads the full lesson: question overview → answers with verdicts → step-by-step explanation → color-coded board log → conversation → quiz results → study journey.
- 🧹 **A real ending** — say *"I'm done"* and the tutor erases the board, chalks a compact recap while speaking the sign-off, then reveals the download. No Finish button needed.
- ⏸️ **Auto-saved when life happens** — walk away mid-lesson and after ~10 quiet minutes the lesson gently closes itself: the History tab gets a "⏸ paused" badge, the board gains a friendly "we paused here — your board is saved" chalk note, and **nothing is lost**. Come back, say anything, and the lesson reopens exactly where you left off — the tutor even recaps the last board step first.
- 🔒 **Private by default** — no accounts, no analytics, everything in one local SQLite file, one-click *Delete all local data*. Or go fully offline with Ollama.

---

## 🚀 Quick start (2 minutes)

```bash
# 1. Get the code & install
git clone https://github.com/Dostam-07/Local-Live-Tutor.git && cd Local-Live-Tutor
pnpm install

# 2. Add a free OpenRouter key (no credit card, real free models)
echo "OPENROUTER_API_KEY=sk-or-..." > apps/backend/.env

# 3. Run
pnpm dev
```

Open **http://localhost:5173** → the chalkboard asks what you're learning → start talking. 🎉

> **Requires:** Node.js ≥ 20 and pnpm 11 (`corepack enable` reads the pinned `packageManager`, or `npm i -g pnpm@11`).
> A free API key: [openrouter.ai/keys](https://openrouter.ai/keys)

<details>
<summary><b>🌀 Fully offline alternative (Ollama)</b></summary>

```bash
ollama serve
ollama pull qwen2.5:7b          # tutoring model
ollama pull qwen2.5vl:7b        # vision model for photo homework
```

Then in `apps/backend/.env`:

```env
LLM_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:7b
OLLAMA_VISION_MODEL=qwen2.5vl:7b
```

Nothing leaves your machine. Settings shows a warning whenever a remote provider is active.

</details>

<details>
<summary><b>🔊 Offline voices for any language (Piper)</b></summary>

Browser voice packs don't cover every language. [Piper](https://github.com/rhasspy/piper) is a fast, local neural TTS — download a voice model for your language and the tutor speaks it fully offline:

```bash
# 1. Run the Piper HTTP server with any installed voice
pip install piper-tts
python -m piper.http_server -m ar_JO-kareem.onnx   # or he_IL, hi_IN, …

# 2. Point the tutor at it (apps/backend/.env)
echo "PIPER_TTS_URL=http://localhost:8080" >> apps/backend/.env
```

Voice models go in `apps/backend/data/piper-voices/` (one `.onnx` + `.onnx.json` per voice). The app scans that folder, lists exactly which languages have offline voices in **Settings → Voice**, and automatically speaks a pinned lesson through Piper whenever the browser has no native voice for it — browser voices stay first-choice, Piper fills the gap, and nothing ever falls back to fake audio.

</details>

<details>
<summary><b>⚙️ All configuration options</b></summary>

`apps/backend/.env` (all optional — sensible defaults):

| Variable | Default | What it does |
|---|---|---|
| `LLM_PROVIDER` | `openrouter` | `openrouter`, `ollama` or `nvidia` (`mock` exists for automated suites only) |
| `OPENROUTER_API_KEY` | — | Server-side only; the browser never sees it |
| `OPENROUTER_MODEL` | auto | Pin one model instead of the free pool |
| `OPENROUTER_FREE_MODELS` | auto | Comma-separated allowlist; order = preference |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama endpoint |
| `OLLAMA_MODEL` / `OLLAMA_VISION_MODEL` | — | Pinned local models |
| `NVIDIA_API_KEY` / `NVIDIA_MODEL` | — | NVIDIA NIM (OpenAI-compatible) as a third provider |
| `DIALOGUE_MODE` | `local_cascade` | `gemini_live` for the realtime speech-to-speech adapter |
| `GEMINI_API_KEY` / `GEMINI_LIVE_MODEL` | — | Only needed for `gemini_live` |
| `PORT` | `8787` | Backend port |
| `DATABASE_URL` | `./data/tutor.sqlite` | All data lives here |
| `SWEEP_ABANDONED_MINUTES` | `60` | Auto-cleanup for sessions that never started; `0` disables |
| `PIPER_TTS_URL` | — | Local Piper HTTP server for offline TTS voices; unset = off |
| `PIPER_VOICES_DIR` | `./data/piper-voices` | Voice-model folder scanned for per-language availability |

Persona, voice, and lesson language are set in the app (Settings or the 📖 pill — including on the welcome board *before* the first word) and persist in the database — per profile as defaults, per lesson as memory.

</details>

---

## 🎓 How a lesson works

```mermaid
flowchart LR
    A["👋 Welcome board<br/>What are we learning today?"] -->|"you speak / type / upload"| B["👀 Confirm<br/>(photos & PDFs)"]
    B --> C["🧑‍🏫 Teach<br/>chalk + voice, diagrams"]
    C --> D["🎯 Quiz<br/>marks + XP"]
    D -->|"struggling"| E["💡 Hint ladder<br/>nudge → guide → step"]
    E --> C
    D -->|"topic done"| F["🃏 Flashcards"]
    F --> C
    C -->|"I'm done"| G["🧽 Recap ritual<br/>erase → chalk → sign-off"]
    G --> H["📄 PDF in hand"]
```

1. **The greeting is free.** Nothing is created until you actually say, type, or upload something — idle visits leave no trace.
2. **You steer by talking.** Ask anything at any moment; the answer bar and mic are always live.
3. **The board is the lesson.** Questions, facts, steps, verdicts — chalked in color as they're spoken, and referenced naturally ("look at the second line on the board…").
4. **Honest marks.** Quizzes are graded against the exact question asked; a deterministic fallback grader means your answer is never swallowed by a model hiccup.
5. **It finishes like a teacher, not a chat.** Erase → recap card → spoken sign-off → PDF.

Behind the conversation, an orchestrator holds the plan: which activity is open, what the next teaching move is (explain, ask, hint, demonstrate, assess, recap), and how much help is allowed. The model renders that decision — it does not choose it — which is why "do not skip an activity", "change the representation after three tries" and "a test mode cannot leak an answer" are rules, not hopes. Mastery is evidence, not points: a concept needs the right kinds of evidence across sessions before it is called learned.

---

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript + Vite · Tailwind CSS · Zustand · **tldraw** chalkboard · KaTeX |
| Backend | Node.js + TypeScript · Fastify · **SSE streaming** |
| Database | SQLite (WAL) via Drizzle ORM |
| Validation | Zod — the same schemas validate the API, the DB, **and the model's output** |
| AI | OpenRouter **free-model pool** (auto-resolved from the live catalog, rotated with cooldowns, dedicated free vision pool), local Ollama, or NVIDIA NIM; optional Gemini Live speech-to-speech adapter |
| Testing | Vitest (unit + integration) · Playwright (E2E) · acceptance scenarios A to J · a seven-dimension pedagogy benchmark with a committed floor |

**Architecture in one sentence:** every model reply is streamed, schema-validated, repaired once if malformed, and reduced to typed whiteboard operations — the model can *never* emit code or touch your DOM; it can only chalk.

<details>
<summary><b>📖 Architecture decisions (ADRs)</b></summary>

- [ADR-0001](docs/adr/ADR-0001-monorepo-and-contracts.md) — Monorepo split
- [ADR-0002](docs/adr/ADR-0002-whiteboard-op-log.md) — Store-owned whiteboard operation log
- [ADR-0003](docs/adr/ADR-0003-structured-output-pipeline.md) — Validation/repair pipeline
- [ADR-0004](docs/adr/ADR-0004-provider-seam-and-privacy.md) — Provider seam (`LLMProvider` interface)
- [ADR-0005](docs/adr/ADR-0005-chalkboard-voice-ux.md) — Chalkboard-first voice UX
- [ADR-0006](docs/adr/ADR-0006-free-model-pool-and-mockup-ui.md) — Free-model pool + mockup UI
- [ADR-0007](docs/adr/ADR-0007-gamified-study-stats.md) — Gamified study stats
- [ADR-0008](docs/adr/ADR-0008-photo-of-homework-entry.md) — Photo-of-homework entry
- [ADR-0011](docs/adr/0011-tutor-persona-and-voice.md) — Tutor persona & voice selection

The key seam: tutoring logic never knows which provider is in use. The bundled mock exists **only** behind that seam for the automated suites.

</details>

---

## ✅ Development

```bash
pnpm test        # all unit + integration tests (deterministic mock, no key needed)
pnpm typecheck   # strict TypeScript across the monorepo
pnpm e2e         # Playwright E2E (boots isolated servers on test ports)
pnpm build       # build every package

pnpm check:placeholders   # no route may return success while admitting it is a stub
pnpm scenarios            # acceptance scenarios A to N over the real HTTP API
pnpm bench:fast           # pedagogy benchmark, 12 scripts x 1 persona (about 40 turns)
pnpm eval:floor           # fail when any benchmark dimension regresses
```

Every push and pull request runs these gates in CI — **typecheck**, **323 shared + 287 backend + 108 frontend tests**, the placeholder guard, **scenarios A to N**, the **benchmark floor** (persona parity included) and **Playwright E2E** — so the badges above always reflect a verified state.

The README's own imagery is regenerable, with the dev servers running:

```bash
pnpm --filter @local-live-tutor/frontend shots      # re-capture the README screenshots
pnpm --filter @local-live-tutor/frontend hero-gif   # re-capture the animated hero (needs ffmpeg on PATH)
node scripts/screenshots-readme.mjs                  # seeded quiz, settings and My learning shots
```

## 🤝 Contributing

PRs are very welcome! The bar: `pnpm typecheck && pnpm test && pnpm e2e` green, no runtime mock data, free models only, and the key stays server-side. **Start with [CONTRIBUTING.md](CONTRIBUTING.md)** — it covers setup, the hard product rules, the test gates, and where tests live. Licensed under [MIT](LICENSE).

CI (`.github/workflows/ci.yml`) runs the same gates on every push and PR — **typecheck**, **unit and integration tests**, the **placeholder guard**, the **acceptance scenarios**, the **benchmark floor** (a persona-parity break fails the build) and **E2E** (Playwright boots its own mock-provider servers, so no secrets live in CI) — with the scenario report and the Playwright report uploaded as artifacts.

The suites are fully offline and deterministic. **The mock provider is test-only infrastructure** — it cannot be selected in Settings, and no user-facing session is ever faked.

---

## 🔐 Privacy & safety

- 🗄️ All data in one local file: `apps/backend/data/tutor.sqlite` — deleted with one click.
- 🔑 API keys live server-side only; the API exposes a boolean, never the key.
- 🚫 No accounts, no ads, no analytics, no sharing features.
- 🛡️ The system prompt enforces age-appropriateness, no shaming, no medical/legal certainty, crisis → trusted adult, and academic-integrity behavior (never "I won't tell you" then telling you anyway).

---

## 🗺️ Roadmap

**Shipped**

- [x] Adaptive persona — the tutor reads the room (encouraging when you're stuck, playful when you're cruising)
- [x] Multilingual lessons — 13 languages with matching STT/TTS, native math speech (जमा/बराबर in Hindi), danda/CJK sentence splitting, and language-first voice resolution
- [x] Language-accurate offline voices — bundled-Piper integration: per-language voice models speak lessons fully offline when no OS voice pack exists
- [x] RTL board layout — right-to-left chalk flow for Arabic/Hebrew lessons (mirrored column, right-aligned text, bidi-safe UI)
- [x] Append-only chalkboard — the full session stays on the board; wrong answers keep their ✗ and can be retried (both attempts remain)
- [x] Inactivity nudge — a gentle, spoken "still there?" after a configurable quiet spell; never rushes, never reveals, fires once until the student returns
- [x] Natural speech layer — math notation becomes spoken words, markup/UI labels never reach TTS, breath-pause pacing
- [x] Per-session persona & voice memory when reopening old lessons
- [x] Multi-student local profiles
- [x] Handwriting practice — the student chalks the answer on the board themselves and the tutor grades the handwriting
- [x] Spaced-repetition review — due flashcards resurface as a warm-up at the start of a new lesson
- [x] Homework import from Google Classroom / Moodle links
- [x] Parent view — a weekly summary of what each student studied, with accuracy per subject
- [x] Engagement patterns — quiet spells, resume times, and per-subject comparisons recorded from the tutor's inactivity check-ins
- [x] Ollama vision parity — photo-of-homework reading fully offline
- [x] Idle auto-save — lessons silent ~10 minutes close gently with a friendly board note; reopening resumes exactly where you left off (nothing deleted, History stays tidy)
- [x] Structured document intelligence — page-aware PDF text, question-level activity segmentation, table and figure blocks, per-session cache, and scanned PDFs read with vision
- [x] Teaching engine — the strategy, assistance ladder, reasoning probe and rephrase policy are decided in code, persisted per session, and independent of persona
- [x] Learner model — evidence-backed mastery across sessions, misconception records with recurrence, delayed-recall downgrades, and a progress page that reads the model instead of XP
- [x] Blackboard v2 — sections, tables, graphs and labelled figures from data, speech-synced reveals, reorder, and annotations anchored to the student's own work
- [x] Delivery and modes — six personas plus your own style notes, speaking rate, voice accent, per-subject defaults, and eight lesson modes including a test mode that cannot leak an answer
- [x] Activity engine v2 — eight exercise kinds, exercises generated from the worksheet's own text, and a plan where every activity is attempted and closed with a resume point
- [x] Quality measurement — a seven-dimension benchmark over 12 scripts and 6 personas, a committed floor that blocks regressions, and a real-recording barge-in acceptance test

**Next up**

- [ ] More offline voice models — one-command downloads for the full Piper catalog (currently: point PIPER_VOICES_DIR at your models)
- [ ] RTL handwriting practice — right-to-left pen strokes graded with the same RTL-aware layout

---

<div align="center">

**Stop scrolling through chat logs. Stand at the chalkboard.**

```bash
pnpm install && pnpm dev
```

⭐ Star the repo if it helped you learn something today.

</div>

---

<div align="center">

Made with 💖 and ☕, by **Dostam**

</div>
