# Phase 17: Living environments and cross-subject connections

The last two unimplemented items of the brief, and the same rule as every phase
before them: the content is seeded and computed, never invented at runtime.

---

## 1. Living environments: a map, a cell, a timeline

`packages/shared/src/environment.ts` defines one object with three kinds:

| Kind | Built from | Grows by |
|---|---|---|
| `cell` | eight real organelles with roles and positions | adding an organelle (or a specific one the lesson needs) |
| `map` | named places with normalized 0..1 coordinates | placing a marker |
| `timeline` | events with a date label | adding an event, re-sorted by date |

Two board ops carry it:

- `create_environment` `{objectId, kind, title, entries[]}` - the frame plus its
  first entries;
- `environment_entry` `{targetObjectId, label, detail?, x?, y?, at?}` - one entry
  appended to an existing environment.

Both are validated members of the same discriminated union as every other op, so
the board stays append-only: the create op survives, and each entry is a new op.
The whiteboard repo refuses an unknown kind, a non-environment target and a
missing one, with the reason.

**Ordering is done in code.** A timeline is sorted by date whether it arrives in
the create op or as a later entry, because order is the entire point of the
object. The sort understands years and ISO dates and falls back to the written
order when nothing parses.

**The panel is honest about what it is.** `EnvironmentPanel` replays the log into
an SVG (cell blob + organelle markers, or a labelled grid for a map) and a
caption says "schematic: organelle positions are illustrative, not to scale" or
"markers are placed by hand, not by a projection". There is no map projection and
no cell simulation, and the UI does not imply one.

## 2. Cross-subject connections

`packages/shared/src/connections.ts` is a seeded map of 18 links, each with the
one sentence a teacher would actually say:

> fractions -> note values (rhythm), music: "A minim is a half note and a
> crotchet a quarter: note values are fractions of a bar, and adding them is the
> same arithmetic."

`connectionsFor(concept)` matches after case and punctuation normalization and
returns **nothing** when nothing is seeded; there is no generated fallback. The
orchestrator adds a briefing line at most once per lesson
(`lesson_state.connection_seen`), and the lesson settings popover shows "Also in
<subject>: <concept>. <why>".

`GET /api/connections?q=` serves the map, so a learner can browse it without
waiting for a lesson to mention one.

## 3. A bug this phase introduced, and how it was caught

The first version of the connection feature saved `connectionSeen` in a second
`saveState` call that used the state snapshot taken *before* the turn's decision.
That write landed after the turn was saved and overwrote it, silently dropping
`prerequisiteFocus` and the turn's strategy. Scenario N caught it (a gap where a
prerequisite redirect should have been), the write was moved into the main save,
and both the scenario and the integration test now cover it.

This is worth stating plainly: adding a small feature broke a guarantee from
Phase 12, and only the scenario suite showed it.

## 4. Verification

| Claim | How it is proven |
|---|---|
| Environments build, grow and order correctly; unknown kinds are refused | `packages/shared/tests/environment.test.ts` (11) |
| Connections are seeded, matched, searchable and never invented | same file |
| A cell grows without redrawing, and the log keeps every step | `phase17-environment.test.ts`, scenario S |
| A timeline written out of order is stored in date order | `phase17-environment.test.ts`, scenario S |
| Unknown kind and missing target are refused | `phase17-environment.test.ts`, scenario S |
| The map is served and matched; a nonsense query returns nothing | `phase17-environment.test.ts`, scenario S |
| A lesson mentions a seeded connection once | `phase17-environment.test.ts` |
| The prerequisite redirect still fires after this phase | scenario N (regression caught here) |

Totals after this phase: shared **392**, backend **318**, frontend **108**;
scenarios `pass 19 | gap 0 | fail 0`.

## 5. Limits (stated, not hidden)

- **No real geography or biology engine.** A map is a schematic grid with
  placed markers, not a projection; a cell is a positioned set of organelles, not
  a simulation. Both say so on screen.
- **Environments do not react.** Nothing recomputes when an entry is added; the
  learner sees the picture grow and the tutor can point at an entry by name.
- **The map is not authoritative.** Coordinates come from the tutor (or a seed);
  a misplaced marker is a teaching mistake, not a data error the system catches.
- **Connections are curated content.** Eighteen links cover the bundled fixture
  subjects; a concept without a seeded link gets no connection rather than a
  plausible one, and the map is not learner-specific.
- **A connection is mentioned once per lesson,** not per concept, so a lesson
  that changes concept will mention at most one link.
