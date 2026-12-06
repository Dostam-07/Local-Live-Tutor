# Acceptance scenario baseline (Phase 0)

Generated: 2026-12-06T20:54:07.976Z

Scenarios: **19** | pass **19** | gap **0** | fail **0**

A `gap` is a capability the master brief requires that the baseline does not have yet.
It is not a pass. It names the phase that owns the work.

## Scenario A: Complete worksheet teaching (PASS)

Owning phase(s): 1, 2, 7

| Check | Status | Detail |
|---|---|---|
| upload | pass | PDF accepted; 20 activity record(s), checklist total 20 |
| full-coverage | pass | 20 of 20 numbered activities extracted |
| structured-document | pass | 32 block(s) across 1 section(s) and 4 page(s) |
| lesson-plan | pass | plan built with 20 task(s); current: "Calculate 2/3 + 1/4." |
| teaches | pass | tutor produced a teaching turn |
| orchestrated-action | pass | explain/explain: the student asked to be taught or had something explained |
| no-skip | pass | decision is pinned to the open task "Calculate 2/3 + 1/4." |
| quality-gate | pass | quality 11/11 recorded on the turn |
| tracker-persists | pass | activity completion survives a reload |
| plan-and-coverage | pass | coverage tracked: 0 done, 1 in progress, 19 pending |

## Scenario B: Difficult concept (PASS)

Owning phase(s): 1, 3, 5

| Check | Status | Detail |
|---|---|---|
| explains | pass | 135 chars, 5 board ops |
| uses-board | pass | chalked 5 op(s) |
| strategy-change | pass | third confusion request switched to demonstrate via visual (rung similar_example) |
| stays-in-lesson | pass | every hint turn returned to the same plan task |

## Scenario C: Misconception handling (PASS)

Owning phase(s): 4

| Check | Status | Detail |
|---|---|---|
| poses-quiz | pass | quiz posed: "1/2 + 1/3" |
| grades-and-retries | pass | wrong answer graded, quiz stays pending for another attempt |
| misconception-recorded | pass | recorded: "Adds numerators and denominators instead of finding a common denominat" |
| misconception-changes-strategy | pass | recurrence 2x switched the next move to demonstrate (worked example) |

## Scenario D: Voice interruption (PASS)

Owning phase(s): 8

| Check | Status | Detail |
|---|---|---|
| voice-stack | pass | voice routes and runtime are mounted |
| recorded-clip | pass | real recorded clip: 20524 bytes, ~0.64s of PCM16 at 16 kHz |
| interruption-classified | pass | 20 real audio frames plus barge-in speech classified as correction |
| generation-cancelled | pass | the in-flight tutor generation was cancelled |
| runtime-state | pass | runtime is interrupted with 1 interruption(s) |
| stream-handled | pass | the dialogue stream was served while the barge-in arrived |

## Scenario E: Teacher personality (PASS)

Owning phase(s): 3, 6

| Check | Status | Detail |
|---|---|---|
| all-personas-teach | pass | all 6 personas produced a teaching turn |
| persona-quality-parity | pass | all 6 personas scored 11/10 on the quality gate |
| persona-strategy-parity | pass | 6 personas produced the same sequence ["hint","hint","demonstrate"] (mock provider; real-model wording parity is Phase 8) |

## Scenario F: Writing lesson (PASS)

Owning phase(s): 2, 5, 6

| Check | Status | Detail |
|---|---|---|
| diagnosis | pass | 4 findings with explanations |
| next-steps | pass | student gets concrete revision moves |
| no-rewrite | pass | response contains no replacement prose |
| writing-mode | pass | tutor accepted a writing-coaching turn |
| board-annotations | pass | the student's own words are echoed and annotated (One sentence runs 41 words — Around 28 words a rea...) |

## Scenario G: Learning mastery (PASS)

Owning phase(s): 4

| Check | Status | Detail |
|---|---|---|
| poses | pass | quiz posed with a gradeable answer |
| grades | pass | correct answer graded and recorded |
| stats | pass | stats updated: totalCorrect=1, xp=14 |
| lucky-answer-not-mastered | pass | one correct answer is "practicing" (evidence: correct_answer) |
| concept-tracked | pass | tracked concept: "Lesson concept" |

## Scenario H: Visual teaching (PASS)

Owning phase(s): 2, 5

| Check | Status | Detail |
|---|---|---|
| slides-read | pass | PPTX text extracted; 3 activity record(s) |
| teaches-slide | pass | tutor produced a slide-based turn |
| diagram-understanding | pass | 1 figure block(s) with a shape-based caption; semantic redraw is Phase 5 |

## Scenario I: Teaching modes (PASS)

Owning phase(s): 6

| Check | Status | Detail |
|---|---|---|
| test-mode-no-leak | pass | three direct requests in test mode returned no hint and no reveal |
| test-mode-strategy | pass | the lesson stayed on asking, not explaining |
| teach-back-grades-reasoning | pass | the student's explanation was graded as reasoning |
| revision-targets-misconception | pass | revision changed the representation for the recorded wrong rule |
| explore-not-graded | pass | the tangent turn was answered without grading |

## Scenario J: Worksheet coverage and resume (PASS)

Owning phase(s): 7

| Check | Status | Detail |
|---|---|---|
| upload-25 | pass | a 25-activity worksheet was accepted |
| activities-25 | pass | all 25 activities were extracted |
| plan-25 | pass | the plan has one distinct task per activity |
| resume-start | pass | a fresh plan resumes at activity 1 |
| generated-exercises | pass | 1 exercise(s) generated from the worksheet text (numeric_steps) |
| resume-advances | pass | 1 activity closed, resume point now 2 of 25 (the engine closes all 25 in the coverage unit test) |

## Scenario K: Teaching adaptation (PASS)

Owning phase(s): 9

| Check | Status | Detail |
|---|---|---|
| states-approach | pass | first explanation used the direct approach |
| verdict-failed | pass | reflection recorded the explanation as failed (1 tried) |
| different-approach | pass | changed direct -> visual |
| never-repeats | pass | third explanation used analogy; 2 approaches are now banned |
| still-teaches | pass | the changed explanation chalked 4 op(s) |
| ladder-intact | pass | hint, hint, then a representation change (Phase 3 policy) |

## Scenario L: Explanation level and style (PASS)

Owning phase(s): 10

| Check | Status | Detail |
|---|---|---|
| settings-applied | pass | eli5 + storyteller stored and reported as chosen by the learner |
| level-steps-down | pass | one failed explanation dropped the inferred level to beginner |
| facts-invariant | pass | the wrong choice is graded wrong at both eli5 and exam depth |
| suggests-style | pass | one failure: no suggestion; two: offered "storyteller" |
| refusal-honoured | pass | the suggestion disappeared and stayed gone |
| style-parity | pass | both styles produced the same teaching sequence |
| style-changes-approach | pass | only the explanation approach differed, as designed |

## Scenario M: Understanding verification (PASS)

Owning phase(s): 11

| Check | Status | Detail |
|---|---|---|
| claim-becomes-check | pass | claim answered with a comprehension check (explain_own_words) |
| claim-is-not-evidence | pass | the claim added no evidence to the learner model |
| check-cleared | pass | answering the check cleared it |
| explanation-counts | pass | the explanation recorded comprehension evidence |
| no-mastery-by-claim | pass | six claims left the concept at "introduced" |

## Scenario N: Learner knowledge model (PASS)

Owning phase(s): 12

| Check | Status | Detail |
|---|---|---|
| prerequisite-first | pass | redirected to "Equivalent fractions" before teaching fraction addition |
| reason-recorded | pass | the decision records why the earlier concept came first |
| checks-not-lectures | pass | the turn asks about the earlier idea instead of teaching over the gap |
| no-invented-gap | pass | an untouched prerequisite produced no redirect |
| graph-has-evidence | pass | equivalent fractions: level introduced, 100% retained |
| graph-separates-unknown | pass | untouched prerequisites are marked unknown, not weak |

## Scenario O: Interactive blackboard (PASS)

Owning phase(s): 13

| Check | Status | Detail |
|---|---|---|
| object-placed | pass | the tutor placed a force diagram |
| computed-on-server | pass | 20 N on 5 kg gives 4 m/s squared, computed by the server |
| student-change-recomputes | pass | doubling the force to 40 N doubled the acceleration to 8 |
| append-only-log | pass | the change is a new student op; the original object is untouched |
| refuses-impossible-value | pass | 5000 kg is refused and the object keeps its value |
| tutor-reads-new-values | pass | the tutor explains the recomputed value, crediting the rule |

## Scenario P: What-if simulation (PASS)

Owning phase(s): 14

| Check | Status | Detail |
|---|---|---|
| simulators-registered | pass | 11 registered simulators |
| prediction-tested | pass | a wrong prediction is corrected with the rule, not a stored key |
| prediction-confirmed | pass | the correct prediction is confirmed |
| run-and-compare | pass | period 2.01 s now versus 2.84 s at double the length |
| chalked-on-board | pass | the run's curve is on the board for the next tutor turn |
| numbers-not-invented | pass | the tutor is told the numbers come from the simulation |
| refuses-impossible-parameter | pass | 5000 C is refused and the control is named |

## Scenario Q: Lesson director and learner control (PASS)

Owning phase(s): 15

| Check | Status | Detail |
|---|---|---|
| action-space | pass | 14 actions, each with a stated purpose |
| pause-holds | pass | a paused lesson holds instead of teaching |
| pause-leaves-plan | pass | the task and its attempts are untouched |
| detour-answers | pass | the detour is answered as an explanation, named in the decision |
| detour-keeps-plan | pass | the plan's place and coverage are unchanged by the tangent |
| return-keeps-trail | pass | returning closes the detour and keeps it on the record |
| control-validated | pass | a detour without a topic is refused |

## Scenario R: Mistake museum, reverse teaching and forecast (PASS)

Owning phase(s): 16

| Check | Status | Detail |
|---|---|---|
| museum-records | pass | "Adds numerators and denominators instead of find..." is open, seen 2 time(s) |
| museum-guard | pass | a wrong answer and a bare result are both refused |
| museum-retires | pass | a correct, reasoned answer retires the rule and keeps the evidence |
| forecast-ranked | pass | 8 concepts ranked, next readiness "ready" |
| teach-back-axes | pass | 6 axes scored and kept on the lesson |
| accuracy-not-faked | pass | accuracy is "unverified" when nothing graded it |

## Scenario S: Living environments and cross-subject connections (PASS)

Owning phase(s): 17

| Check | Status | Detail |
|---|---|---|
| environment-grows | pass | the cell grew to 3 organelles without a redraw |
| timeline-ordered | pass | a timeline written out of order is stored in date order |
| environment-validated | pass | an unknown environment kind is refused |
| connections-seeded | pass | 18 links, none invented |
| connection-in-lesson | pass | photosynthesis connects to history: "the agricultural revolution" |
