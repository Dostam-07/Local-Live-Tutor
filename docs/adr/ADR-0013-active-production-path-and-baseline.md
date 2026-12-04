# ADR-0013: Active Production Path, Prototype Quarantine, and Truthful Baseline

Date: 2026-12-04
Status: Accepted (Phase 0 Baseline)

## Context

Prior to Phase 0, the repository contained both the working tutoring application and a set of disconnected real-time prototypes (unwired WebRTC signaling routes with browser globals inside Node, incomplete Silero/Whisper/Piper/reasoner/blackboard prototypes, and synthetic benchmark scripts using `sleep()` and sine waves). Those prototypes caused `tsc` typecheck and integration test failures and obscured what actually ran in production.

## Decision

1. **Active production path (verified baseline):**
   - **Frontend entry**: `WelcomeBoardPage.tsx` (local welcome board; creates a session on first input and stashes the first message via `firstMessage.ts`).
   - **Lesson workspace**: `WorkspacePage.tsx` streams turns over HTTP SSE (`lib/sse.ts`) to `/api/sessions/:id/open`, `/api/sessions/:id/messages/stream`, and `/api/sessions/:id/recap`.
   - **Voice I/O (baseline before Phase 1)**: `useVoiceConversation.ts` (Web Speech API) -> `LiveSpeechExtractor` (`lib/liveSpeech.ts`) -> `toSpeechChunks` (`lib/speechText.ts`) -> `SpeechQueue` (`lib/speechQueue.ts`, browser `speechSynthesis` with Piper HTTP fallback via `/api/tts`).
   - **Backend orchestration**: `routes/tutoring.ts` -> `TutoringService` (`services/tutoring/tutoring.ts`) -> `ProviderRegistry` (`services/llm/registry.ts`: Ollama / OpenRouter / test-only Mock) -> `validateOrRepair` -> `WhiteboardRepo` (`db/repos/whiteboard.ts` in SQLite via Drizzle).
   - **Whiteboard rendering**: `useWhiteboardStore` (`stores/whiteboardStore.ts`) owns the persisted operation log; `WhiteboardPanel.tsx` renders operations into tldraw via `opsBridge.ts` and `chalkSequencer.ts`.

2. **Prototype quarantine:**
   - Unwired prototype modules and synthetic benchmark scripts were moved to `archive/disconnected-prototypes/` so they cannot break builds or be mistaken for active code or empirical quality evidence.

3. **Real stage-level latency instrumentation:**
   - Every server turn (`message`, `open`, `recap`) is timed with `performance.now()` via `TurnLatencyTimer` (`apps/backend/src/services/metrics/latency.ts`) across `contextBuildMs`, `providerResolveMs`, `llmFirstTokenMs`, `llmTotalMs`, `validationRepairMs`, `imageResolveMs`, `dbPersistMs`, and `totalServerMs`.
   - Server samples are stored in an in-memory ring buffer (`GET /api/metrics/latency`), emitted on SSE (`event: metrics`), and returned on `TutorTurnResult.latency`.
   - Client timings (`submitToFirstDeltaMs`, `submitToDoneMs`, `submitToFirstAudioMs`, `doneToBoardAppliedMs`) are recorded in `apps/frontend/src/lib/latencyMetrics.ts`.

## Consequences

- `pnpm typecheck`, `pnpm --filter @local-live-tutor/shared build`, and `pnpm test` operate strictly on real, wired code.
- Performance and quality claims are backed only by measured instrumentation and real tests (Phases 1–5).
