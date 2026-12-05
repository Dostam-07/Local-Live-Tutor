# Quarantined Disconnected Prototypes

These files were moved here during **Phase 0 (establish a truthful baseline)** because they were not wired into the active production runtime, contained TypeScript syntax/type errors, or simulated metrics using `sleep()` / synthetic sine waves / placeholder functions instead of real implementations.

Nothing in `apps/` or `packages/` imports from this directory.

## Quarantined items

- `apps/backend/src/routes/webrtc.ts` — referenced browser-only globals (`AudioContext`, `RTCPeerConnection`) in Node and contained a Zod syntax error.
- `apps/backend/src/services/audio/sileroVad.ts` — disconnected Silero VAD prototype with syntax errors.
- `apps/backend/src/services/audio/whisperAsr.ts` — disconnected Whisper.cpp subprocess prototype.
- `apps/backend/src/services/blackboard/streamingBlackboard.ts` — disconnected optimistic blackboard prototype.
- `apps/backend/src/services/conversation/backchannel.ts` — disconnected template backchannel prototype.
- `apps/backend/src/services/conversation/orchestrator.ts` — disconnected orchestrator with commented-out TTS/reasoner.
- `apps/backend/src/services/llm/streamingReasoner.ts` — disconnected incremental parser prototype.
- `apps/backend/src/services/tts/streamingTts.ts` — disconnected Piper/cloud TTS stub.
- `apps/frontend/src/features/whiteboard/StreamingBlackboardPanel.tsx` — imported backend files directly across workspace boundary.
- `apps/frontend/src/hooks/useConversationOrchestrator.ts` — prototype hook with duplicate type imports.
- `apps/frontend/src/lib/audioTransport.ts` — unwired WebRTC prototype.
- `apps/frontend/src/lib/conversationOrchestrator.ts` — unwired orchestrator prototype.
- `apps/frontend/src/scripts/*` — synthetic benchmark scripts (`benchmark-*.mts`, `test-webrtc.mts`) that used `sleep()`/sine waves and did not measure real runtime quality.
- `apps/frontend/public/*-processor.js` — unwired prototype AudioWorklet processors.
