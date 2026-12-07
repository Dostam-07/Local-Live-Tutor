# Phase 22: responsive, accessible, honest

This phase is an implementation pass over the whole product, not a proposal: the
workspace, the tutor panel, the toolbar, the dialogs, the accessibility
behaviour and the relevance of what the tutor puts on screen.

Verification is `scripts/verify-ux-overhaul.mjs`: **85 checks, all passing**,
measured in Chrome against the mock backend.

---

## 1. What was wrong (audit)

| Reported problem | What the code showed | Fix |
|---|---|---|
| Layouts break at other sizes | the tutor panel is a fixed overlay; on a phone it was a full-width card covering the bottom of the board with no way to shrink it | the dock is a sheet that collapses, with a visible toggle, safe-area padding and its own scroll |
| Controls outside the screen | the action rail scrolled horizontally with a hidden scrollbar and no trailing padding, so the last icon sat off-screen | scroll snap, trailing padding, 44 px targets, centre-snap items |
| Content behind the panel | the dock sat over the lesson with no reserved space | content columns are inset by the dock's measured width on screens ≥ 1024 px; on smaller screens the dock starts collapsed |
| 100% zoom did not look right | the dock had no maximum height and no scroll, so a long caption pushed controls off-screen | `max-height: min(72vh, 34rem)`, `overflow-y: auto`, `overscroll-behavior: contain` |
| Accessibility unverified | no automated audit had ever been run on the workspace | axe-core in the verification script: zero critical or serious WCAG 2.2 AA violations |
| Escape did nothing in the activity dialog | no key handler existed | document-level Escape handler for the modal |
| Motion ignored the OS setting | no reduced-motion rule | a global `prefers-reduced-motion` block collapses animation and transition durations |
| Focus could land behind persistent UI | no scroll padding | `scroll-padding` for the header and dock, visible focus rings everywhere |
| Visuals unrelated to the lesson | the model could name any asset id and it was shown | `visualFitsLesson()` refuses a visual that does not belong to the lesson, enforced on the route **and** in the tutor's op filter |

## 2. Design system applied

The `ui-ux-pro-max` skill was read and queried for this product
(`"education tutoring blackboard workspace accessible dark"`, then targeted
`ux` queries for focus-not-obscured, touch targets and horizontal scroll). Its
guidance that shaped the work:

- **contrast and states over decoration** — the product keeps its dark
  chalkboard identity (its metaphor, and the ADRs) but uses the skill's rule set:
  semantic tokens, 4.5:1 body text, 3:1 for controls, no state by colour alone;
- **icons over emoji** — a single 38-icon SVG family already lived in
  `components/Icons.tsx`; the rail and toolbars use it, with `aria-label` on every
  icon-only control;
- **touch** — 44 px on primary controls, ≥ 24 px minimum everywhere (asserted);
- **focus not obscured** — scroll padding plus the dock inset;
- **no horizontal scroll** — asserted at ten viewports.

The skill's suggested light education palette was **not** adopted: the product's
identity is a chalkboard on a dark green board, and repainting it would have
fought its own metaphor. The rules were taken; the palette was not.

## 3. Responsive behaviour, measured

Ten viewports (320×568 to 2560×1080) and four zoom levels (100/125/150/200%).
At every one:

- no horizontal page overflow (`scrollWidth - clientWidth <= 1`);
- no reachable control outside the viewport (hit-test based, so off-canvas
  drawers and the skip link are not miscounted);
- every control at least 24×24 CSS px;
- with the dock collapsed, nothing the learner is reading is hidden;
- the dock never takes more than 60% of the viewport height.

Screenshots of all fourteen states: `docs/assets/workspace-*.png`.

## 4. Accessibility

Automated (axe-core, WCAG 2.0/2.1/2.2 A and AA rule set) on the live workspace:
**no critical or serious violations**. Manual checks in the same run:

- `Tab` moves into the workspace and the focused control has a visible ring and
  is on screen;
- `Escape` closes the activities dialog;
- reduced motion collapses every transition (measured computed style);
- a full keyboard path exists for the activity interactions (tap-then-target,
  arrow-key ordering) from Phase 20;
- every icon-only control has an accessible name;
- correctness is never colour-only: graded rows carry words.

## 5. Relevance, enforced

`visualFitsLesson(assetId, lessonText)` is a pure rule with tests:

- a plant-cell plate in a photosynthesis lesson: allowed (the packs share the
  concept and its vocabulary);
- a plant-cell plate in a heart lesson: refused, with the reason;
- a quadratic chart in a fractions lesson: refused, with the reason.

It is enforced twice: `POST /api/sessions/:id/visuals` returns 422 with "that
visual does not belong to this lesson", and `TutoringService.extractValidOps`
drops a `create_visual` op that fails the rule, so a model cannot slip an
unrelated visual onto the board even if it names one.

Ten lessons were tested (photosynthesis, plant cell, human heart, fractions,
algebra, gravity, solar system, water cycle, electricity, world geography): each
plan stayed on topic, and where no visual is authored the plan is empty and says
so rather than inventing one.

## 6. Honest limits

- **The dark identity is kept.** The skill's palette suggestion was declined on
  purpose; the rules were applied.
- **A block scrolling past the collapsed dock is still momentarily behind it.**
  That is the behaviour of a sticky composer everywhere; the guarantee asserted is
  that nothing is hidden while the dock is collapsed, and the dock is collapsible
  at every size.
- **Zoom is emulated with CSS `zoom`** in the verification, which matches
  browser zoom for layout purposes in Chromium but is not identical to the real
  zoom control; the 200% case was additionally checked by reading layout facts
  rather than pixels.
- **Screen-reader testing is automated only.** No human NVDA/VoiceOver session
  was run, so "screen-reader verified" would be an overclaim; the structural
  checks (landmarks, names, live regions) pass axe.
- **Emoji remain in some content strings** (not in the icon system). Removing
  them from lesson text is a copy task, not a UI defect, and is listed rather than
  silently done.
