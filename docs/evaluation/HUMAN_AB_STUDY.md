# Human A/B Study Protocol (Phase 5)

## Purpose

Measure whether the Phase 1–5 live conversational runtime (`B_live_runtime`: continuous WebRTC capture, local VAD + semantic endpointing, interruption classification, versioned object-ID blackboard, and streaming TTS) improves student-perceived naturalness, responsiveness, interruption handling, blackboard clarity, and timing over the Phase 0 baseline (`A_baseline`: Web Speech turn timer + sentence-by-sentence browser TTS).

No synthetic participants are used. All study scores are recorded from real human participants via `POST /api/eval/ab-study` and summarized via `GET /api/eval/ab-study/summary`.

## Design

- **Study type**: Within-subjects crossover A/B study with counterbalanced order (`A -> B` for even participant IDs, `B -> A` for odd participant IDs), single-blind to condition labels.
- **Target sample**: `n >= 20` participants across varied ages/grade levels and subjects.
- **Session length**: Two 12-minute tutoring blocks (one per condition) plus a 5-minute post-study preference debrief.

## Standard Task Scenarios (Both Conditions)

1. Concept explanation + follow-up check-in (e.g., photosynthesis or linear equations).
2. Mid-explanation interruption with a correction ("Wait, I meant four, not five").
3. Thinking pause mid-equation ("two x plus ... [1s pause] ... five equals fifteen").
4. Listener backchannel during explanation ("mm-hmm", "got it") verifying non-cancellation.
5. Reference to an existing board item ("Look at that step" / updating an earlier board step).

## Quantitative Likert Measures (1–5)

Each condition block is rated immediately after completion:

1. **Naturalness** (1–5): How natural did the conversation feel?
2. **Responsiveness** (1–5): Did you feel heard and understood?
3. **Interruption handling** (1–5): When you interrupted or paused, how naturally did the tutor respond?
4. **Blackboard usefulness** (1–5): Did the board updates stay clear, accurate, and aligned with speech?
5. **Speech quality** (1–5): How natural and well-paced did the tutor's voice sound?
6. **Timing** (1–5): Did the tutor wait when you were thinking and reply promptly when you finished?
7. **Overall preference** (`A_baseline` | `B_live_runtime` | `no_preference`).

## Recording & Analysis

Submit each block's ratings to `POST /api/eval/ab-study` and fetch aggregate counts, per-condition Likert means, and preference rates from `GET /api/eval/ab-study/summary`. Compare paired Likert differences using a two-sided Wilcoxon signed-rank test and check stage-level telemetry from `GET /api/metrics/latency`.
