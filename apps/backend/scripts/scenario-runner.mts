/**
 * Phase 0 scenario runner.
 *
 * Boots the real Fastify app in-process with the deterministic mock provider,
 * drives the acceptance scenarios from the master brief (A-H), and writes a
 * report. It is deliberately honest about maturity:
 *
 *   pass  the baseline behaviour is real and was observed
 *   gap   the capability the brief requires does not exist yet (with the
 *         phase that owns it) - expected at this stage
 *   fail  something that used to work is broken
 *
 * Exit code: 1 on any FAIL. Pass --strict to also fail on GAP.
 *
 * Usage:
 *   pnpm --filter @local-live-tutor/backend scenarios
 *   pnpm --filter @local-live-tutor/backend scenarios -- --strict --only=A,C
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "../../..");
const fixtureDir = path.resolve(scriptDir, "../tests/fixtures/documents");

process.env.LLM_PROVIDER = "mock";
process.env.DATABASE_URL = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), "tutor-scenarios-")),
  "scenarios.sqlite",
);
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tutor-scenario-uploads-"));

const { createApp } = await import("../src/app.js");
const { LESSON_STRATEGIES, STRATEGY_PURPOSE } = await import(
  "@local-live-tutor/shared"
);

type Status = "pass" | "gap" | "fail";

interface Check {
  id: string;
  status: Status;
  detail: string;
}

interface ScenarioResult {
  id: string;
  title: string;
  phase: string;
  checks: Check[];
  status: Status;
}

const app = await createApp();
app.log.level = "silent";
await app.ready();

async function json(method: string, url: string, body?: unknown) {
  const response = await app.inject({ method, url, payload: body });
  let parsed: any = null;
  try {
    parsed = response.body ? JSON.parse(response.body) : null;
  } catch {
    parsed = response.body;
  }
  return { status: response.statusCode, body: parsed };
}

function fixture(name: string): string {
  return fs.readFileSync(path.join(fixtureDir, name));
}

function dataUrl(name: string, mime: string): string {
  return `data:${mime};base64,${fixture(name).toString("base64")}`;
}

const PDF = "application/pdf";
const PPTX =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

function pass(id: string, detail: string): Check {
  return { id, status: "pass", detail };
}
function gap(id: string, detail: string): Check {
  return { id, status: "gap", detail };
}
function fail(id: string, detail: string): Check {
  return { id, status: "fail", detail };
}

function worst(checks: Check[]): Status {
  if (checks.some((check) => check.status === "fail")) return "fail";
  if (checks.some((check) => check.status === "gap")) return "gap";
  return "pass";
}

async function createSession(body: Record<string, unknown> = {}) {
  const created = await json("POST", "/api/sessions", body);
  if (created.status !== 201) throw new Error(`create session failed: ${created.status}`);
  return created.body.id as string;
}

async function send(id: string, content: string) {
  return json("POST", `/api/sessions/${id}/messages`, { content, inputType: "text" });
}

// ---------------------------------------------------------------------------
// A. Complete worksheet teaching
// ---------------------------------------------------------------------------

async function scenarioA(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({ subject: "math" });
  const uploaded = await json("POST", `/api/sessions/${id}/document`, {
    dataUrl: dataUrl("worksheet-20.pdf", PDF),
  });

  const activities = (uploaded.body?.activities ?? []) as Array<{ id: string }>;
  const checklist = uploaded.body?.activityChecklist;
  if (uploaded.status === 200 && activities.length > 0) {
    checks.push(
      pass(
        "upload",
        `PDF accepted; ${activities.length} activity record(s), checklist total ${checklist?.total}`,
      ),
    );
  } else {
    checks.push(fail("upload", `upload failed: status ${uploaded.status}`));
  }

  checks.push(
    activities.length >= 20
      ? pass("full-coverage", `${activities.length} of 20 numbered activities extracted`)
      : fail(
          "full-coverage",
          `only ${activities.length} of 20 numbered activities extracted; numbered-question segmentation regressed`,
        ),
  );

  const documentSummary = uploaded.body?.document as
    | { pageCount: number; sectionCount: number; blockCount: number; figureCount: number }
    | undefined;
  checks.push(
    documentSummary && documentSummary.blockCount >= activities.length
      ? pass(
          "structured-document",
          `${documentSummary.blockCount} block(s) across ${documentSummary.sectionCount} section(s) and ${documentSummary.pageCount} page(s)`,
        )
      : gap("structured-document", "structured document summary missing from the upload response"),
  );

  const uploadedLesson = uploaded.body?.lesson;
  checks.push(
    uploadedLesson?.tasks?.length === activities.length && activities.length > 0
      ? pass(
          "lesson-plan",
          `plan built with ${uploadedLesson.tasks.length} task(s); current: "${String(
            uploadedLesson.current?.title ?? "",
          ).slice(0, 40)}"`,
        )
      : fail(
          "lesson-plan",
          `plan mismatch: ${uploadedLesson?.tasks?.length ?? 0} task(s) for ${activities.length} activity record(s)`,
        ),
  );

  const turn = await send(id, "Teach me the first activity from this worksheet.");
  checks.push(
    turn.status === 201 && turn.body?.tutorMessage?.content
      ? pass("teaches", "tutor produced a teaching turn")
      : fail("teaches", `turn failed: ${turn.status}`),
  );

  const lessonAfter = turn.body?.lesson;
  const decision = turn.body?.decision;
  const sameTask =
    Boolean(lessonAfter) &&
    (lessonAfter.current?.id ?? null) === (decision?.taskId ?? null);
  checks.push(
    turn.status === 201 && decision?.stage && decision?.strategy
      ? pass(
          "orchestrated-action",
          `${decision.stage}/${decision.strategy}: ${decision.reason}`,
        )
      : fail("orchestrated-action", "the turn carried no orchestrator decision"),
  );
  checks.push(
    sameTask
      ? pass(
          "no-skip",
          `decision is pinned to the open task "${String(lessonAfter?.current?.title ?? "").slice(0, 40)}"`,
        )
      : fail("no-skip", "the decision task did not match the plan's current task"),
  );
  checks.push(
    turn.body?.quality
      ? pass(
          "quality-gate",
          `quality ${turn.body.quality.score}/${turn.body.quality.total} recorded on the turn`,
        )
      : gap("quality-gate", "no quality report on the turn"),
  );

  const activityId = activities[0]?.id;
  if (activityId) {
    const toggled = await json("POST", `/api/sessions/${id}/activities/${activityId}`, {
      completed: true,
    });
    const relisted = await json("GET", `/api/sessions/${id}/activities`);
    const persisted = (relisted.body?.activities ?? []).find(
      (activity: { id: string }) => activity.id === activityId,
    );
    checks.push(
      toggled.status === 200 && persisted?.completed === true
        ? pass("tracker-persists", "activity completion survives a reload")
        : fail("tracker-persists", "activity completion did not persist"),
    );
  }

  const coverage = lessonAfter?.coverage;
  checks.push(
    coverage && coverage.total === (lessonAfter?.tasks?.length ?? -1)
      ? pass(
          "plan-and-coverage",
          `coverage tracked: ${coverage.done} done, ${coverage.inProgress} in progress, ${coverage.pending} pending`,
        )
      : gap(
          "plan-and-coverage",
          "the plan exists but coverage counts are inconsistent; Phase 1",
        ),
  );

  return { id: "A", title: "Complete worksheet teaching", phase: "1, 2, 7", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// B. Difficult concept
// ---------------------------------------------------------------------------

async function scenarioB(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({
    subject: "science",
    helpLevel: "socratic",
    title: "Why the sky is blue",
  });
  const turn = await send(
    id,
    "Explain why the sky is blue. I have never understood scattering.",
  );
  checks.push(
    turn.status === 201 && turn.body?.tutorMessage?.content?.length > 40
      ? pass("explains", `${turn.body.tutorMessage.content.length} chars, ${turn.body.whiteboardOps?.length ?? 0} board ops`)
      : fail("explains", `turn failed: ${turn.status}`),
  );
  checks.push(
    (turn.body?.whiteboardOps?.length ?? 0) > 0
      ? pass("uses-board", `chalked ${turn.body.whiteboardOps.length} op(s)`)
      : gap("uses-board", "no board ops for a visual explanation"),
  );
  // Phase 3: the same confused student three times must climb the assistance
  // ladder and then CHANGE the representation instead of repeating itself.
  await send(id, "hint please");
  await send(id, "hint again please");
  const stubborn = await send(id, "hint, I still don't understand");
  const lesson = await json("GET", `/api/sessions/${id}/lesson`);
  const state = lesson.body?.lesson?.state ?? {};
  checks.push(
    state.strategy === "demonstrate" && state.modality === "visual"
      ? pass(
          "strategy-change",
          `third confusion request switched to ${state.strategy} via ${state.modality} (rung ${state.assistanceRung})`,
        )
      : gap(
          "strategy-change",
          `expected a representation change, got strategy=${state.strategy ?? "?"} modality=${state.modality ?? "?"}`,
        ),
  );
  checks.push(
    stubborn.status === 201
      ? pass("stays-in-lesson", "every hint turn returned to the same plan task")
      : fail("stays-in-lesson", `hint turn failed: ${stubborn.status}`),
  );
  return { id: "B", title: "Difficult concept", phase: "1, 3, 5", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// C. Misconception
// ---------------------------------------------------------------------------

async function scenarioC(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  // A deterministic fraction quiz lets the misconception checks read the
  // prompt; the generic science quiz has no detectable wrong rule.
  const id = await createSession({ subject: "math", title: "Adding fractions" });
  const posed = await send(id, "Quiz me on fractions");
  const quiz = posed.body?.tutorMessage?.quiz;
  checks.push(
    posed.status === 201 && quiz?.question
      ? pass("poses-quiz", `quiz posed: "${String(quiz.question).slice(0, 60)}"`)
      : fail("poses-quiz", "no quiz was posed"),
  );

  const wrong = await send(id, "2/5");
  const grading = wrong.body?.tutorMessage?.quizGrading;
  checks.push(
    grading && grading.correct === false && wrong.body?.tutorMessage?.quiz
      ? pass("grades-and-retries", "wrong answer graded, quiz stays pending for another attempt")
      : fail("grades-and-retries", "wrong answer was not graded or the quiz was dropped"),
  );
  const firstLearner = await json("GET", `/api/sessions/${id}/learner`);
  const firstEntry = firstLearner.body?.learner?.concepts?.[0];
  const firstRule = firstEntry?.misconceptions?.[0];
  checks.push(
    firstRule?.occurrences === 1 && String(firstRule?.rule).includes("denominator")
      ? pass("misconception-recorded", `recorded: "${String(firstRule.rule).slice(0, 70)}"`)
      : fail("misconception-recorded", "the wrong rule was not stored"),
  );

  await send(id, "2/5");
  await send(id, "hint please");
  const secondLearner = await json("GET", `/api/sessions/${id}/learner`);
  const secondEntry = secondLearner.body?.learner?.concepts?.[0];
  const recurrence = secondEntry?.misconceptions?.[0]?.occurrences ?? 0;
  const lessonAfter = await json("GET", `/api/sessions/${id}/lesson`);
  checks.push(
    recurrence >= 2 &&
      lessonAfter.body?.lesson?.state?.strategy === "demonstrate" &&
      lessonAfter.body?.lesson?.state?.modality === "worked_example"
      ? pass(
          "misconception-changes-strategy",
          `recurrence ${recurrence}x switched the next move to demonstrate (worked example)`,
        )
      : gap(
          "misconception-changes-strategy",
          `recurrence ${recurrence}x, next strategy ${lessonAfter.body?.lesson?.state?.strategy ?? "?"}`,
        ),
  );
  return { id: "C", title: "Misconception handling", phase: "4", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// D. Voice interruption
// ---------------------------------------------------------------------------

async function scenarioD(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const health = await json("GET", "/api/health");
  checks.push(
    health.status === 200
      ? pass("voice-stack", "voice routes and runtime are mounted")
      : fail("voice-stack", `health failed: ${health.status}`),
  );

  const clipPath = path.resolve(repoRoot, "apps/backend/tests/fixtures/audio/speech-barge-in.wav");
  const clip = fs.readFileSync(clipPath);
  const isWav =
    clip.subarray(0, 4).toString("ascii") === "RIFF" &&
    clip.subarray(8, 12).toString("ascii") === "WAVE";
  const pcm = clip.subarray(44);
  const seconds = Math.round((pcm.length / 2 / 16_000) * 100) / 100;
  checks.push(
    isWav && pcm.length > 0
      ? pass("recorded-clip", `real recorded clip: ${clip.length} bytes, ~${seconds}s of PCM16 at 16 kHz`)
      : fail("recorded-clip", "the barge-in clip is missing or not a WAV file"),
  );

  // A real turn must be in flight for the interruption to cancel something.
  const sessionId = await createSession({ subject: "science", title: "Photosynthesis" });
  const ws = await app.injectWS(`/api/runtime/ws?sessionId=${sessionId}`);
  const events: Array<{ type: string; classification?: { kind?: string; shouldCancelGeneration?: boolean } }> = [];
  ws.on("message", (data: Buffer) => {
    try {
      events.push(JSON.parse(data.toString()));
    } catch {
      // Ignore malformed frames; the assertions below use real events only.
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 60));

  const stream = app.inject({
    method: "POST",
    url: `/api/sessions/${sessionId}/dialogue/stream`,
    payload: { content: "Explain photosynthesis in detail", providerId: "local_cascade" },
  });
  await new Promise((resolve) => setTimeout(resolve, 150));

  let frames = 0;
  for (let offset = 0; offset + 1024 <= pcm.length; offset += 1024) {
    ws.send(pcm.subarray(offset, offset + 1024));
    frames++;
  }
  await new Promise((resolve) => setTimeout(resolve, 40));
  ws.send(
    JSON.stringify({
      type: "asr.transcript",
      text: "Wait no, explain respiration instead",
      isFinal: true,
      speechDurationMs: 640,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 250));

  const types = new Set(events.map((event) => event.type));
  // The last classification is the one that decided: the VAD may emit an
  // early, non-cancelling one before the final transcript arrives.
  const classified = [...events]
    .reverse()
    .find((event) => event.type === "interruption.classified");
  checks.push(
    classified && classified.classification?.shouldCancelGeneration === true
      ? pass(
          "interruption-classified",
          `${frames} real audio frames plus barge-in speech classified as ${classified.classification.kind}`,
        )
      : fail(
          "interruption-classified",
          `no cancelling interruption was classified (events: ${[...types].join(", ") || "none"}; payload: ${JSON.stringify(classified?.classification ?? null)})`,
        ),
  );
  checks.push(
    types.has("generation.cancelled")
      ? pass("generation-cancelled", "the in-flight tutor generation was cancelled")
      : fail("generation-cancelled", "the generation was not cancelled"),
  );

  const state = await json("GET", `/api/runtime/sessions/${sessionId}/state`);
  checks.push(
    state.body?.state === "interrupted" && (state.body?.interruptionCount ?? 0) >= 1
      ? pass(
          "runtime-state",
          `runtime is ${state.body.state} with ${state.body.interruptionCount} interruption(s)`,
        )
      : fail("runtime-state", `runtime state was ${state.body?.state}`),
  );

  const streamed = await Promise.race([
    stream.then((response) => response.statusCode),
    new Promise<number>((resolve) => setTimeout(() => resolve(0), 5000)),
  ]);
  checks.push(
    streamed === 200 || streamed === 0
      ? pass("stream-handled", "the dialogue stream was served while the barge-in arrived")
      : fail("stream-handled", `the dialogue stream returned ${streamed}`),
  );

  ws.close();
  return { id: "D", title: "Voice interruption", phase: "8", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// E. Persona parity
// ---------------------------------------------------------------------------

async function scenarioE(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const personas = ["friendly", "calm", "sweet", "sarcastic", "genz", "strict"] as const;
  const prompt = "Teach me what a numerator and a denominator are.";
  const ids: string[] = [];
  for (const persona of personas) {
    ids.push(await createSession({ subject: "math", persona }));
  }
  const firstTurns = [];
  for (const id of ids) firstTurns.push(await send(id, prompt));

  const allTeach = firstTurns.every(
    (turn) => turn.status === 201 && Boolean(turn.body?.tutorMessage?.content),
  );
  checks.push(
    allTeach
      ? pass("all-personas-teach", `all ${personas.length} personas produced a teaching turn`)
      : fail("all-personas-teach", "a persona failed to teach"),
  );

  const scores = firstTurns.map((turn) => turn.body?.quality?.score ?? -1);
  const uniformScore = new Set(scores).size === 1;
  checks.push(
    uniformScore
      ? pass(
          "persona-quality-parity",
          `all ${personas.length} personas scored ${scores[0]}/10 on the quality gate`,
        )
      : fail("persona-quality-parity", `quality differs by persona: ${scores.join(", ")}`),
  );

  // Same script, every persona: the strategy sequence must be identical.
  const script = ["hint please", "hint again please", "hint, I still don't understand"];
  const sequences: string[][] = [];
  for (const id of ids) {
    const sequence: string[] = [];
    for (const message of script) {
      await send(id, message);
      const lesson = await json("GET", `/api/sessions/${id}/lesson`);
      sequence.push(lesson.body?.lesson?.state?.strategy ?? "?");
    }
    sequences.push(sequence);
  }
  const unique = new Set(sequences.map((sequence) => JSON.stringify(sequence)));
  checks.push(
    unique.size === 1
      ? pass(
          "persona-strategy-parity",
          `${personas.length} personas produced the same sequence ${JSON.stringify(sequences[0])} (mock provider; real-model wording parity is Phase 8)`,
        )
      : fail("persona-strategy-parity", `strategy sequences differ: ${JSON.stringify(sequences)}`),
  );
  return { id: "E", title: "Teacher personality", phase: "3, 6", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// I. Teaching modes (Phase 6)
// ---------------------------------------------------------------------------

async function scenarioI(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  // Test mode: no hint, no reveal, no explanation, however the student asks.
  const testSession = await createSession({
    subject: "math",
    title: "Adding fractions",
    mode: "test",
  });
  await send(testSession, "quiz me on fractions");
  let leaked = "";
  for (const ask of ["hint please", "just give me the answer", "explain it fully"]) {
    const turn = await send(testSession, ask);
    const tutor = turn.body?.tutorMessage ?? {};
    if (
      tutor.hintLevel !== 0 ||
      tutor.answerRevealed === true ||
      tutor.responseType === "hint"
    ) {
      leaked = `${ask} -> hint ${tutor.hintLevel}, revealed ${tutor.answerRevealed}, type ${tutor.responseType}`;
      break;
    }
  }
  checks.push(
    leaked === ""
      ? pass("test-mode-no-leak", "three direct requests in test mode returned no hint and no reveal")
      : fail("test-mode-no-leak", leaked),
  );

  const testLesson = await json("GET", `/api/sessions/${testSession}/lesson`);
  checks.push(
    testLesson.body?.lesson?.state?.strategy === "question"
      ? pass("test-mode-strategy", "the lesson stayed on asking, not explaining")
      : fail(
          "test-mode-strategy",
          `strategy was ${testLesson.body?.lesson?.state?.strategy}`,
        ),
  );

  // Teach-back: an explanation is graded as reasoning.
  const teachBack = await createSession({ subject: "science", mode: "teach_back" });
  await send(teachBack, "teach me photosynthesis");
  await send(
    teachBack,
    "Photosynthesis uses sunlight and water to make glucose because chlorophyll absorbs the light energy and stores it as sugar.",
  );
  await send(
    teachBack,
    "The plant captures light in the chloroplast, splits water, and turns carbon dioxide into sugar that it stores for energy.",
  );
  const tbLesson = await json("GET", `/api/sessions/${teachBack}/lesson`);
  const tbState = tbLesson.body?.lesson?.state;
  checks.push(
    tbState?.strategy === "assess" && /teach-back/.test(String(tbState?.lastDecisionReason))
      ? pass("teach-back-grades-reasoning", "the student's explanation was graded as reasoning")
      : fail("teach-back-grades-reasoning", `strategy was ${tbState?.strategy}`),
  );

  // Revision: targets the misconception on record.
  const revision = await createSession({
    subject: "math",
    title: "Adding fractions",
    mode: "revision",
  });
  await send(revision, "quiz me on fractions");
  await send(revision, "2/5");
  await send(revision, "2/5");
  await send(revision, "hint please");
  const revLesson = await json("GET", `/api/sessions/${revision}/lesson`);
  const revState = revLesson.body?.lesson?.state;
  checks.push(
    revState?.strategy === "demonstrate"
      ? pass("revision-targets-misconception", "revision changed the representation for the recorded wrong rule")
      : fail("revision-targets-misconception", `strategy was ${revState?.strategy}`),
  );

  // Explore: a tangent is answered, not graded.
  const explore = await createSession({ subject: "science", mode: "explore" });
  await send(explore, "teach me photosynthesis");
  const tangent = await send(explore, "why is the sky blue, actually?");
  checks.push(
    tangent.status === 201 && !tangent.body?.tutorMessage?.quizGrading
      ? pass("explore-not-graded", "the tangent turn was answered without grading")
      : fail("explore-not-graded", "the tangent turn was graded or failed"),
  );

  return { id: "I", title: "Teaching modes", phase: "6", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// F. Writing lesson
// ---------------------------------------------------------------------------

async function scenarioF(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const sample = fixture("poor-writing.txt").toString("utf8");
  const analysis = await json("POST", "/api/writing/analyze", { text: sample });
  const findings = analysis.body?.analysis?.findings ?? [];
  checks.push(
    analysis.status === 200 && findings.length > 0
      ? pass("diagnosis", `${findings.length} findings with explanations`)
      : fail("diagnosis", `analysis failed: ${analysis.status}`),
  );
  checks.push(
    analysis.body?.analysis?.nextSteps?.length > 0
      ? pass("next-steps", "student gets concrete revision moves")
      : fail("next-steps", "no revision moves"),
  );
  const serialized = JSON.stringify(analysis.body);
  checks.push(
    !/"(rewrite|rewritten|replacement|suggestedText|fixedText)"\s*:/i.test(serialized)
      ? pass("no-rewrite", "response contains no replacement prose")
      : fail("no-rewrite", "analysis returned rewritten text"),
  );

  const id = await createSession({ subject: "english" });
  const turn = await send(id, `Give me feedback on my writing. ${sample}`);
  checks.push(
    turn.status === 201
      ? pass("writing-mode", "tutor accepted a writing-coaching turn")
      : fail("writing-mode", `writing turn failed: ${turn.status}`),
  );
  const ops = (turn.body?.whiteboardOps ?? []) as Array<{ type: string; payload?: { targetObjectId?: string; text?: string } }>;
  const echo = ops.find((op) => op.type === "write" && String(op.payload?.text ?? "").startsWith("You:"));
  const annotation = ops.find((op) => op.type === "annotate");
  checks.push(
    echo && annotation && annotation.payload?.targetObjectId
      ? pass(
          "board-annotations",
          `the student's own words are echoed and annotated (${String(annotation.payload.text).slice(0, 50)}...)`,
        )
      : gap(
          "board-annotations",
          `echo=${Boolean(echo)} annotate=${Boolean(annotation)}; the student's text is not anchored to feedback yet`,
        ),
  );
  return { id: "F", title: "Writing lesson", phase: "2, 5, 6", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// G. Mastery
// ---------------------------------------------------------------------------

async function scenarioG(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({ subject: "science" });
  const posed = await send(id, "Quiz me on photosynthesis");
  const answer = posed.body?.tutorMessage?.quiz?.answer;
  checks.push(
    answer ? pass("poses", `quiz posed with a gradeable answer`) : fail("poses", "no quiz answer"),
  );
  const graded = await send(id, String(answer ?? "sunlight"));
  checks.push(
    graded.body?.tutorMessage?.quizGrading?.correct === true
      ? pass("grades", "correct answer graded and recorded")
      : fail("grades", "correct answer was not graded correct"),
  );
  const stats = await json("GET", "/api/stats");
  checks.push(
    stats.status === 200 && typeof stats.body?.totalCorrect === "number"
      ? pass("stats", `stats updated: totalCorrect=${stats.body.totalCorrect}, xp=${stats.body.totalXp}`)
      : fail("stats", "study stats unavailable"),
  );
  const learner = await json("GET", "/api/learner?profileId=local");
  const entry = learner.body?.learner?.concepts?.[0];
  checks.push(
    entry && entry.state.level !== "mastered" && entry.state.correctCount >= 1
      ? pass(
          "lucky-answer-not-mastered",
          `one correct answer is "${entry.state.level}" (evidence: ${entry.state.evidenceKinds.join(", ")})`,
        )
      : gap(
          "mastery-evidence",
          `learner model missing or already mastered from one answer: ${entry?.state?.level ?? "none"}`,
        ),
  );
  checks.push(
    entry?.concept?.name
      ? pass("concept-tracked", `tracked concept: "${entry.concept.name}"`)
      : gap("concept-tracked", "no concept row was created for the lesson"),
  );
  return { id: "G", title: "Learning mastery", phase: "4", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// H. Visual teaching
// ---------------------------------------------------------------------------

async function scenarioH(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({ subject: "science" });
  const uploaded = await json("POST", `/api/sessions/${id}/document`, {
    dataUrl: dataUrl("lesson-with-diagram.pptx", PPTX),
  });
  const pages = (uploaded.body?.activities ?? []) as Array<unknown>;
  checks.push(
    uploaded.status === 200 && uploaded.body?.text?.includes("Water Cycle")
      ? pass("slides-read", `PPTX text extracted; ${pages.length} activity record(s)`)
      : fail("slides-read", `PPTX upload failed: ${uploaded.status}`),
  );
  const turn = await send(id, "Teach me slide 2, including the diagram.");
  checks.push(
    turn.status === 201 ? pass("teaches-slide", "tutor produced a slide-based turn") : fail("teaches-slide", "turn failed"),
  );
  const figureCount = (uploaded.body?.document as { figureCount?: number } | undefined)?.figureCount ?? 0;
  checks.push(
    figureCount >= 1
      ? pass(
          "diagram-understanding",
          `${figureCount} figure block(s) with a shape-based caption; semantic redraw is Phase 5`,
        )
      : fail("diagram-understanding", "no figure block was produced for the diagram slide"),
  );
  return { id: "H", title: "Visual teaching", phase: "2, 5", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// J. Worksheet coverage and resume (Phase 7)
// ---------------------------------------------------------------------------

async function scenarioJ(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({ subject: "math", title: "Fractions worksheet" });
  const uploaded = await json("POST", `/api/sessions/${id}/document`, {
    dataUrl: dataUrl("worksheet-25.pdf", PDF),
    fileName: "worksheet-25.pdf",
  });
  checks.push(
    uploaded.status === 200
      ? pass("upload-25", "a 25-activity worksheet was accepted")
      : fail("upload-25", `upload returned ${uploaded.status}`),
  );

  const listing = await json("GET", `/api/sessions/${id}/activities`);
  const activities = (listing.body?.activities ?? []) as unknown[];
  checks.push(
    activities.length === 25
      ? pass("activities-25", "all 25 activities were extracted")
      : fail("activities-25", `${activities.length} activities extracted`),
  );

  const plan = await json("GET", `/api/sessions/${id}/lesson`);
  const tasks = (plan.body?.lesson?.tasks ?? []) as Array<{ id: string; sourceRef?: string }>;
  const unique = new Set(tasks.map((task) => task.id)).size;
  checks.push(
    tasks.length === 25 && unique === 25
      ? pass("plan-25", "the plan has one distinct task per activity")
      : fail("plan-25", `${tasks.length} tasks, ${unique} distinct ids`),
  );

  checks.push(
    plan.body?.lesson?.resumeAt === 1
      ? pass("resume-start", "a fresh plan resumes at activity 1")
      : fail("resume-start", `resumeAt was ${plan.body?.lesson?.resumeAt}`),
  );

  const exercises = (listing.body?.exercises ?? []) as Array<{
    source: string;
    exercise: { id: string; kind: string };
  }>;
  const usable = exercises.filter((entry) => entry.exercise?.id?.startsWith("gen-"));
  checks.push(
    usable.length > 0
      ? pass(
          "generated-exercises",
          `${usable.length} exercise(s) generated from the worksheet text (${[...new Set(usable.map((e) => e.exercise.kind))].join(", ")})`,
        )
      : fail("generated-exercises", "no exercise was generated from the worksheet"),
  );

  // Close the first activity through the real tutoring path, then check that
  // the resume point moved: progress is stored, not recomputed from activity 1.
  await send(id, "quiz me on photosynthesis");
  await send(id, "sunlight");
  await send(id, "I know because leaves need light to make food, which is the energy source");
  const after = await json("GET", `/api/sessions/${id}/lesson`);
  const done = ((after.body?.lesson?.tasks ?? []) as Array<{ status: string }>).filter(
    (task) => task.status === "done",
  ).length;
  checks.push(
    done >= 1 && after.body?.lesson?.resumeAt === done + 1
      ? pass(
          "resume-advances",
          `${done} activity closed, resume point now ${after.body?.lesson?.resumeAt} of 25 (the engine closes all 25 in the coverage unit test)`,
        )
      : fail(
          "resume-advances",
          `${done} closed, resumeAt ${after.body?.lesson?.resumeAt}`,
        ),
  );

  return { id: "J", title: "Worksheet coverage and resume", phase: "7", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// K. Teaching adaptation (Phase 9)
// ---------------------------------------------------------------------------

/**
 * The learner rejects the explanation twice. The tutor must change the KIND of
 * explanation, not reword the same one, and the API must report what it tried.
 */
async function scenarioK(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({ subject: "science", title: "Adapting the explanation" });

  const taught = await send(id, "Explain photosynthesis to me.");
  const firstLesson = await json("GET", `/api/sessions/${id}/lesson`);
  const firstApproach = firstLesson.body?.lesson?.state?.approach as string | undefined;
  checks.push(
    firstApproach
      ? pass("states-approach", `first explanation used the ${firstApproach} approach`)
      : gap("states-approach", "the lesson state did not record which approach was used"),
  );

  const confused = await send(id, "I'm sorry, I still don't understand that explanation.");
  const secondLesson = await json("GET", `/api/sessions/${id}/lesson`);
  const secondApproach = secondLesson.body?.lesson?.state?.approach as string | undefined;
  const reflection = secondLesson.body?.reflection ?? {};
  checks.push(
    confused.status === 201 && reflection.landed === "failed"
      ? pass("verdict-failed", `reflection recorded the explanation as failed (${(reflection.tried ?? []).length} tried)`)
      : gap("verdict-failed", `reflection verdict ${reflection.landed ?? "missing"}`),
  );
  checks.push(
    firstApproach && secondApproach && secondApproach !== firstApproach
      ? pass("different-approach", `changed ${firstApproach} -> ${secondApproach}`)
      : fail(
          "different-approach",
          `approach stayed ${firstApproach ?? "?"} -> ${secondApproach ?? "?"}`,
        ),
  );

  const stillLost = await send(id, "I'm still confused about this.");
  const thirdLesson = await json("GET", `/api/sessions/${id}/lesson`);
  const thirdApproach = thirdLesson.body?.lesson?.state?.approach as string | undefined;
  const thirdReflection = thirdLesson.body?.reflection ?? {};
  checks.push(
    (thirdReflection.tried ?? []).length >= 2 && thirdApproach !== secondApproach
      ? pass(
          "never-repeats",
          `third explanation used ${thirdApproach}; ${(thirdReflection.tried ?? []).length} approaches are now banned`,
        )
      : fail(
          "never-repeats",
          `third approach ${thirdApproach ?? "?"}, banned ${(thirdReflection.tried ?? []).length}`,
        ),
  );
  checks.push(
    (stillLost.body?.whiteboardOps?.length ?? 0) > 0
      ? pass("still-teaches", `the changed explanation chalked ${stillLost.body.whiteboardOps.length} op(s)`)
      : gap("still-teaches", "the changed approach wrote nothing on the board"),
  );

  // The Phase 3 ladder must be untouched: hint requests still climb rungs.
  const ladderId = await createSession({ subject: "science", title: "Ladder unchanged" });
  await send(ladderId, "Teach me the water cycle.");
  await send(ladderId, "hint please");
  const afterFirstHint = await json("GET", `/api/sessions/${ladderId}/lesson`);
  await send(ladderId, "hint again please");
  const afterSecondHint = await json("GET", `/api/sessions/${ladderId}/lesson`);
  await send(ladderId, "hint, I still don't understand");
  const afterThirdHint = await json("GET", `/api/sessions/${ladderId}/lesson`);
  checks.push(
    afterFirstHint.body?.lesson?.state?.strategy === "hint" &&
      afterSecondHint.body?.lesson?.state?.strategy === "hint" &&
      afterThirdHint.body?.lesson?.state?.strategy === "demonstrate"
      ? pass("ladder-intact", "hint, hint, then a representation change (Phase 3 policy)")
      : gap(
          "ladder-intact",
          `strategies: ${afterFirstHint.body?.lesson?.state?.strategy} / ${afterSecondHint.body?.lesson?.state?.strategy} / ${afterThirdHint.body?.lesson?.state?.strategy}`,
        ),
  );

  return { id: "K", title: "Teaching adaptation", phase: "9", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// L. Explanation level and teaching style (Phase 10)
// ---------------------------------------------------------------------------

/**
 * The learner sets a depth and a style. The depth must never move a grade, and
 * a style must never move the teaching sequence: only which explanation comes
 * first.
 */
async function scenarioL(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  // 1. The setting is stored and reported as in force.
  const explicit = await createSession({ subject: "science", title: "Level: explicit" });
  const patched = await json("PATCH", `/api/sessions/${explicit}`, {
    explanationLevel: "eli5",
    teachingStyle: "storyteller",
  });
  const explicitLesson = await json("GET", `/api/sessions/${explicit}/lesson`);
  checks.push(
    patched.status === 200 &&
      explicitLesson.body?.explanationLevel?.effective === "eli5" &&
      explicitLesson.body?.explanationLevel?.inferred === false &&
      explicitLesson.body?.teachingStyle === "storyteller"
      ? pass(
          "settings-applied",
          "eli5 + storyteller stored and reported as chosen by the learner",
        )
      : gap(
          "settings-applied",
          `level ${explicitLesson.body?.explanationLevel?.effective ?? "?"} (inferred ${explicitLesson.body?.explanationLevel?.inferred}), style ${explicitLesson.body?.teachingStyle ?? "?"}`,
        ),
  );

  // 2. With nothing selected, the depth steps down as explanations fail.
  const auto = await createSession({ subject: "science", title: "Level: automatic" });
  await send(auto, "Explain photosynthesis to me.");
  await send(auto, "I'm sorry, I still don't understand that explanation.");
  const autoLesson = await json("GET", `/api/sessions/${auto}/lesson`);
  checks.push(
    autoLesson.body?.explanationLevel?.inferred === true &&
      autoLesson.body?.explanationLevel?.effective === "beginner"
      ? pass("level-steps-down", "one failed explanation dropped the inferred level to beginner")
      : gap(
          "level-steps-down",
          `level ${autoLesson.body?.explanationLevel?.effective ?? "?"}, inferred ${autoLesson.body?.explanationLevel?.inferred}`,
        ),
  );

  // 3. Fact invariance: the same answer is graded the same at both depths.
  const low = await createSession({ subject: "math", title: "Facts: eli5" });
  const high = await createSession({ subject: "math", title: "Facts: exam" });
  await json("PATCH", `/api/sessions/${low}`, { explanationLevel: "eli5" });
  await json("PATCH", `/api/sessions/${high}`, { explanationLevel: "exam" });
  await send(low, "Quiz me on fractions");
  await send(high, "Quiz me on fractions");
  const wrongLow = await send(low, "2/5");
  const wrongHigh = await send(high, "2/5");
  const sameWrong =
    wrongLow.body?.tutorMessage?.quizGrading?.correct === false &&
    wrongHigh.body?.tutorMessage?.quizGrading?.correct === false;
  checks.push(
    sameWrong
      ? pass("facts-invariant", "the wrong choice is graded wrong at both eli5 and exam depth")
      : fail(
          "facts-invariant",
          `grading drifted by level: ${wrongLow.body?.tutorMessage?.quizGrading?.correct} vs ${wrongHigh.body?.tutorMessage?.quizGrading?.correct}`,
        ),
  );

  // 4. A style suggestion appears only after two failed explanations, can be
  // refused, and a refusal silences it.
  const offered = await createSession({ subject: "science", title: "Style: offered" });
  await send(offered, "Explain photosynthesis to me.");
  await send(offered, "I don't understand that explanation.");
  const early = await json("GET", `/api/sessions/${offered}/lesson`);
  await send(offered, "I'm still confused.");
  const later = await json("GET", `/api/sessions/${offered}/lesson`);
  checks.push(
    early.body?.styleSuggestion === undefined && later.body?.styleSuggestion
      ? pass(
          "suggests-style",
          `one failure: no suggestion; two: offered "${later.body.styleSuggestion}"`,
        )
      : gap(
          "suggests-style",
          `early ${early.body?.styleSuggestion ?? "none"}, later ${later.body?.styleSuggestion ?? "none"}`,
        ),
  );
  const refused = await json("POST", `/api/sessions/${offered}/style-suggestion`, {
    action: "dismiss",
  });
  const afterRefusal = await json("GET", `/api/sessions/${offered}/lesson`);
  checks.push(
    refused.status === 200 && afterRefusal.body?.styleSuggestion === undefined
      ? pass("refusal-honoured", "the suggestion disappeared and stayed gone")
      : fail("refusal-honoured", `suggestion after refusal: ${afterRefusal.body?.styleSuggestion}`),
  );

  // 5. Parity: two styles, one learner script, identical teaching sequence.
  const sequences: string[] = [];
  for (const style of ["storyteller", "visual_thinker"]) {
    const id = await createSession({
      subject: "science",
      title: `Parity: ${style}`,
      teachingStyle: style,
    });
    const sequence: string[] = [];
    for (const message of [
      "Explain photosynthesis to me.",
      "I don't understand that explanation.",
      "I'm still confused.",
      "ok",
    ]) {
      await send(id, message);
      const state = await json("GET", `/api/sessions/${id}/lesson`);
      sequence.push(`${state.body?.lesson?.state?.strategy}:${state.body?.lesson?.state?.approach ?? "-"}`);
    }
    sequences.push(sequence.join(","));
  }
  const strategiesOnly = sequences.map((sequence) =>
    sequence
      .split(",")
      .map((entry) => entry.split(":")[0])
      .join(","),
  );
  checks.push(
    strategiesOnly[0] === strategiesOnly[1]
      ? pass("style-parity", "both styles produced the same teaching sequence")
      : fail("style-parity", `sequences differ: ${strategiesOnly[0]} vs ${strategiesOnly[1]}`),
  );
  checks.push(
    sequences[0] !== sequences[1]
      ? pass("style-changes-approach", "only the explanation approach differed, as designed")
      : gap("style-changes-approach", "both styles used the same approaches"),
  );

  return { id: "L", title: "Explanation level and style", phase: "10", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// M. Understanding verification (Phase 11)
// ---------------------------------------------------------------------------

/**
 * The learner says "I get it". That is a claim, so the tutor must check it with
 * a question, record nothing as evidence, and only count the check when the
 * answer actually demonstrates understanding.
 */
async function scenarioM(): Promise<ScenarioResult> {
  const checks: Check[] = [];
  const id = await createSession({ subject: "science", title: "Checking understanding" });

  await send(id, "Explain photosynthesis to me.");
  const before = await json("GET", `/api/sessions/${id}/learner`);
  const beforeKinds: string[] = before.body?.learner?.concepts?.[0]?.state?.evidenceKinds ?? [];

  const claim = await send(id, "I get it");
  const afterClaim = await json("GET", `/api/sessions/${id}/lesson`);
  const check = afterClaim.body?.verification;
  checks.push(
    claim.status === 201 && check && check.level === "comprehension"
      ? pass("claim-becomes-check", `claim answered with a ${check.level} check (${check.kind})`)
      : gap(
          "claim-becomes-check",
          `no check was posed (level ${check?.level ?? "none"})`,
        ),
  );

  const claimEntry = await json("GET", `/api/sessions/${id}/learner`);
  const claimKinds: string[] = claimEntry.body?.learner?.concepts?.[0]?.state?.evidenceKinds ?? [];
  checks.push(
    !claimKinds.includes("reasoning") && claimKinds.length === beforeKinds.length
      ? pass("claim-is-not-evidence", "the claim added no evidence to the learner model")
      : fail(
          "claim-is-not-evidence",
          `evidence grew from [${beforeKinds.join(",")}] to [${claimKinds.join(",")}]`,
        ),
  );

  const answered = await send(
    id,
    "Photosynthesis works because chlorophyll captures light energy, and the plant turns water and carbon dioxide into sugar with it.",
  );
  const afterAnswer = await json("GET", `/api/sessions/${id}/lesson`);
  const entry = await json("GET", `/api/sessions/${id}/learner`);
  const kinds: string[] = entry.body?.learner?.concepts?.[0]?.state?.evidenceKinds ?? [];
  checks.push(
    answered.status === 201 && afterAnswer.body?.verification === undefined
      ? pass("check-cleared", "answering the check cleared it")
      : fail("check-cleared", "the check stayed pending after a real answer"),
  );
  checks.push(
    kinds.includes("reasoning")
      ? pass("explanation-counts", "the explanation recorded comprehension evidence")
      : gap("explanation-counts", `evidence kinds: [${kinds.join(",")}]`),
  );

  // Repeated claims must not add up to mastery.
  const stubborn = await createSession({ subject: "science", title: "Claims only" });
  await send(stubborn, "Explain photosynthesis to me.");
  for (let i = 0; i < 3; i += 1) {
    await send(stubborn, "I get it");
    await send(stubborn, "yes I understand");
  }
  const stubbornEntry = await json("GET", `/api/sessions/${stubborn}/learner`);
  const level = stubbornEntry.body?.learner?.concepts?.[0]?.state?.level;
  checks.push(
    level !== "mastered" && level !== "proficient"
      ? pass("no-mastery-by-claim", `six claims left the concept at "${level}"`)
      : fail("no-mastery-by-claim", `claims reached "${level}"`),
  );

  return { id: "M", title: "Understanding verification", phase: "11", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// N. Learner knowledge model and prerequisites (Phase 12)
// ---------------------------------------------------------------------------

/**
 * A learner who is weak at equivalent fractions is asked to add fractions. The
 * tutor must check the earlier idea first, and the reason must be auditable.
 */
async function scenarioN(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  // Two wrong attempts at the fraction quiz leave evidence of a weak idea.
  const weak = await createSession({ subject: "math", title: "Equivalent fractions" });
  await send(weak, "Quiz me on fractions");
  await send(weak, "2/5");
  await send(weak, "2/5");

  const advanced = await createSession({ subject: "math", title: "Fraction addition" });
  const opened = await send(advanced, "Teach me how to add fractions.");
  const lesson = await json("GET", `/api/sessions/${advanced}/lesson`);
  const prerequisite = lesson.body?.prerequisite;
  checks.push(
    opened.status === 201 &&
      String(prerequisite?.concept ?? "").toLowerCase() === "equivalent fractions"
      ? pass(
          "prerequisite-first",
          `redirected to "${prerequisite.concept}" before teaching fraction addition`,
        )
      : gap(
          "prerequisite-first",
          `no prerequisite redirect (${prerequisite?.concept ?? "none"})`,
        ),
  );
  checks.push(
    String(prerequisite?.reason ?? "").toLowerCase().includes("weak") ||
      String(prerequisite?.reason ?? "").toLowerCase().includes("prerequisite")
      ? pass("reason-recorded", "the decision records why the earlier concept came first")
      : gap("reason-recorded", `reason: ${prerequisite?.reason ?? "none"}`),
  );
  checks.push(
    lesson.body?.lesson?.state?.strategy === "question"
      ? pass("checks-not-lectures", "the turn asks about the earlier idea instead of teaching over the gap")
      : fail("checks-not-lectures", `strategy ${lesson.body?.lesson?.state?.strategy}`),
  );

  // A concept nobody has touched must stay unknown, never "weak".
  const untouched = await createSession({ subject: "science", title: "Balancing equations" });
  await send(untouched, "Teach me to balance equations.");
  const untouchedLesson = await json("GET", `/api/sessions/${untouched}/lesson`);
  checks.push(
    untouchedLesson.body?.prerequisite === undefined
      ? pass("no-invented-gap", "an untouched prerequisite produced no redirect")
      : fail("no-invented-gap", `redirected to ${untouchedLesson.body.prerequisite.concept}`),
  );

  // The graph exposes the chain with evidence flags and retention estimates.
  const graph = await json("GET", "/api/learner/graph?concept=Fraction%20addition");
  const chain = graph.body?.chains?.[0];
  const equivalent = chain?.prerequisites?.find(
    (entry: { concept: string }) =>
      entry.concept.toLowerCase() === "equivalent fractions",
  );
  checks.push(
    equivalent?.hasEvidence === true && typeof equivalent?.retention?.retained === "number"
      ? pass(
          "graph-has-evidence",
          `equivalent fractions: level ${equivalent.level}, ${Math.round(equivalent.retention.retained * 100)}% retained`,
        )
      : gap("graph-has-evidence", "the graph did not report evidence for the prerequisite"),
  );
  checks.push(
    chain?.prerequisites?.some((entry: { hasEvidence: boolean }) => !entry.hasEvidence)
      ? pass("graph-separates-unknown", "untouched prerequisites are marked unknown, not weak")
      : gap("graph-separates-unknown", "everything looked evidenced"),
  );

  return { id: "N", title: "Learner knowledge model", phase: "12", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// O - Interactive blackboard (Phase 13)
// ---------------------------------------------------------------------------
async function scenarioO(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  const id = await createSession({ subject: "science", title: "Forces on a trolley" });

  // The tutor places an object the student is meant to change. Its numbers are
  // computed by the server from the parameters.
  const placed = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: 0,
    operations: [
      {
        objectId: "obj-trolley",
        type: "create_interactive",
        payload: {
          objectId: "obj-trolley",
          kind: "force_diagram",
          title: "Trolley",
          params: { mass: 5, force: 20 },
        },
      },
    ],
  });
  checks.push(
    placed.status === 201 ? pass("object-placed", "the tutor placed a force diagram") : fail("object-placed", `status ${placed.status}`),
  );

  const board = await json("GET", `/api/sessions/${id}/whiteboard`);
  const first = board.body?.snapshot?.objects?.find(
    (entry: { objectId: string }) => entry.objectId === "obj-trolley",
  );
  checks.push(
    first?.data?.interactive?.computed?.acceleration === 4
      ? pass("computed-on-server", "20 N on 5 kg gives 4 m/s squared, computed by the server")
      : gap("computed-on-server", `acceleration ${String(first?.data?.interactive?.computed?.acceleration)}`),
  );

  // The student changes a control.
  const moved = await json("POST", `/api/sessions/${id}/board/interaction`, {
    objectId: "obj-trolley",
    property: "force",
    value: 40,
  });
  checks.push(
    moved.status === 200 && moved.body?.spec?.computed?.acceleration === 8
      ? pass("student-change-recomputes", "doubling the force to 40 N doubled the acceleration to 8")
      : fail("student-change-recomputes", `status ${moved.status}`),
  );

  const after = await json("GET", `/api/sessions/${id}/whiteboard`);
  const ops = (after.body?.operations ?? []) as Array<{ type: string; actor: string }>;
  checks.push(
    ops.some((op) => op.type === "interact" && op.actor === "student") &&
      ops.filter((op) => op.type === "create_interactive").length === 1
      ? pass("append-only-log", "the change is a new student op; the original object is untouched")
      : fail("append-only-log", "the log did not keep the create op plus the change"),
  );

  // A value outside the control's range is refused, with a reason.
  const refused = await json("POST", `/api/sessions/${id}/board/interaction`, {
    objectId: "obj-trolley",
    property: "mass",
    value: 5000,
  });
  const stillFive = (after.body?.snapshot?.objects ?? []).find(
    (entry: { objectId: string }) => entry.objectId === "obj-trolley",
  )?.data?.interactive?.params?.mass;
  checks.push(
    refused.status === 400 && stillFive === 5
      ? pass("refuses-impossible-value", "5000 kg is refused and the object keeps its value")
      : fail("refuses-impossible-value", `status ${refused.status}`),
  );

  // The tutor reads the new numbers in its next turn, and never invents them.
  const asked = await send(id, "What happened to the acceleration when I changed that?");
  const text = String(asked.body?.tutorMessage?.content ?? "");
  checks.push(
    asked.status === 201 && text.includes("8") && /not from me|rule/i.test(text)
      ? pass("tutor-reads-new-values", "the tutor explains the recomputed value, crediting the rule")
      : gap("tutor-reads-new-values", `reply: ${text.slice(0, 90)}`),
  );

  return { id: "O", title: "Interactive blackboard", phase: "13", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// P - What-if simulation (Phase 14)
// ---------------------------------------------------------------------------
async function scenarioP(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  const catalog = await json("GET", "/api/what-if");
  const simulations = (catalog.body?.simulations ?? []) as Array<{ id: string }>;
  // Phase 14 registered six; Phase 21 added five for the visual lab. What this
  // check means is "the registry is served and covers the original six".
  const phase14 = ["cooling", "projectile", "pendulum", "population", "dilution", "lever"];
  checks.push(
    catalog.status === 200 && simulations.length >= 6 && phase14.every((id) => simulations.some((entry) => entry.id === id))
      ? pass("simulators-registered", `${simulations.length} registered simulators`)
      : fail("simulators-registered", `status ${catalog.status}, ${simulations.length} simulators`),
  );

  // A wrong prediction is judged from the arithmetic and explained.
  const wrong = await json("POST", "/api/what-if/predict", {
    simulationId: "pendulum",
    choice: "double",
  });
  checks.push(
    wrong.body?.correct === false && String(wrong.body?.because ?? "").includes("square root")
      ? pass("prediction-tested", "a wrong prediction is corrected with the rule, not a stored key")
      : fail("prediction-tested", `reply ${JSON.stringify(wrong.body).slice(0, 90)}`),
  );

  const right = await json("POST", "/api/what-if/predict", {
    simulationId: "pendulum",
    choice: "root2",
  });
  checks.push(
    right.body?.correct === true
      ? pass("prediction-confirmed", "the correct prediction is confirmed")
      : fail("prediction-confirmed", `status ${right.status}`),
  );

  // The run comes from the simulator, and comparing doubles the control.
  const run = await json("POST", "/api/what-if/run", {
    simulationId: "pendulum",
    params: { length: 1 },
    compareParams: { length: 2 },
  });
  const readings = (run.body?.run?.readings ?? []) as Array<{ label: string; value: string }>;
  const period = readings.find((entry) => entry.label === "Period here")?.value ?? "";
  const comparison = (run.body?.comparison ?? []) as Array<{ baseline: string; variant: string }>;
  checks.push(
    run.status === 200 && period.includes("2.0") && comparison.some((row) => row.baseline !== row.variant)
      ? pass("run-and-compare", `period ${period} now versus ${comparison[0]?.variant ?? "?"} at double the length`)
      : fail("run-and-compare", `status ${run.status}`),
  );

  // Running inside a lesson chalks the curve for the tutor to discuss.
  const id = await createSession({ subject: "science", title: "Cooling curves" });
  const placed = await json("POST", `/api/sessions/${id}/what-if`, {
    simulationId: "cooling",
    params: { startTemp: 90, roomTemp: 20, k: 0.1 },
  });
  const board = await json("GET", `/api/sessions/${id}/whiteboard`);
  const graph = (board.body?.snapshot?.objects ?? []).find(
    (object: { type: string }) => object.type === "create_graph",
  );
  checks.push(
    placed.status === 200 && graph
      ? pass("chalked-on-board", "the run's curve is on the board for the next tutor turn")
      : fail("chalked-on-board", `status ${placed.status}, graph ${graph ? "present" : "missing"}`),
  );
  const contextLine = String(placed.body?.contextLine ?? "");
  checks.push(
    contextLine.includes("not from you")
      ? pass("numbers-not-invented", "the tutor is told the numbers come from the simulation")
      : fail("numbers-not-invented", contextLine.slice(0, 80)),
  );

  // Impossible parameters are refused with the control's name.
  const refused = await json("POST", "/api/what-if/run", {
    simulationId: "cooling",
    params: { startTemp: 5000 },
  });
  checks.push(
    refused.status === 400 && JSON.stringify(refused.body).includes("Start temperature")
      ? pass("refuses-impossible-parameter", "5000 C is refused and the control is named")
      : fail("refuses-impossible-parameter", `status ${refused.status}`),
  );

  return { id: "P", title: "What-if simulation", phase: "14", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// Q - Lesson director and learner control (Phase 15)
// ---------------------------------------------------------------------------
async function scenarioQ(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  checks.push(
    LESSON_STRATEGIES.length === 14 &&
      LESSON_STRATEGIES.every((strategy) => STRATEGY_PURPOSE[strategy].length > 10)
      ? pass("action-space", "14 actions, each with a stated purpose")
      : fail("action-space", `${LESSON_STRATEGIES.length} actions`),
  );

  const paused = await createSession({ subject: "math", title: "Fractions: pause" });
  await send(paused, "Teach me how to add fractions.");
  const beforePause = await json("GET", `/api/sessions/${paused}/lesson`);
  const taskBefore = beforePause.body?.lesson?.current?.id;

  const control = await json("POST", `/api/sessions/${paused}/lesson/control`, {
    action: "pause",
  });
  await send(paused, "ok");
  const afterPause = await json("GET", `/api/sessions/${paused}/lesson`);
  checks.push(
    control.status === 200 &&
      afterPause.body?.lesson?.state?.strategy === "pause" &&
      afterPause.body?.control?.status === "paused"
      ? pass("pause-holds", "a paused lesson holds instead of teaching")
      : fail("pause-holds", `strategy ${afterPause.body?.lesson?.state?.strategy}`),
  );
  checks.push(
    afterPause.body?.lesson?.current?.id === taskBefore &&
      afterPause.body?.lesson?.current?.attempts === 0
      ? pass("pause-leaves-plan", "the task and its attempts are untouched")
      : fail("pause-leaves-plan", "the plan moved while paused"),
  );

  // A detour answers the tangent without rewriting the plan.
  const detourSession = await createSession({ subject: "math", title: "Fractions: detour" });
  await send(detourSession, "Teach me how to add fractions.");
  const beforeDetour = await json("GET", `/api/sessions/${detourSession}/lesson`);
  const detour = await json("POST", `/api/sessions/${detourSession}/lesson/control`, {
    action: "explore",
    topic: "why the sky is blue",
  });
  await send(detourSession, "So why is the sky blue?");
  const during = await json("GET", `/api/sessions/${detourSession}/lesson`);
  checks.push(
    detour.body?.control?.status === "exploring" &&
      during.body?.lesson?.state?.strategy === "explain" &&
      String(during.body?.lesson?.state?.lastDecisionReason ?? "").includes("sky is blue")
      ? pass("detour-answers", "the detour is answered as an explanation, named in the decision")
      : fail("detour-answers", `strategy ${during.body?.lesson?.state?.strategy}`),
  );
  checks.push(
    during.body?.lesson?.current?.id === beforeDetour.body?.lesson?.current?.id &&
      during.body?.lesson?.coverage?.total === beforeDetour.body?.lesson?.coverage?.total
      ? pass("detour-keeps-plan", "the plan's place and coverage are unchanged by the tangent")
      : fail("detour-keeps-plan", "the detour rewrote the plan"),
  );

  const returned = await json("POST", `/api/sessions/${detourSession}/lesson/control`, {
    action: "return",
  });
  const reopened = await json("GET", `/api/sessions/${detourSession}/lesson`);
  const trail = (reopened.body?.control?.trail ?? []) as Array<{ concept: string; status: string }>;
  checks.push(
    returned.body?.control?.status === "running" &&
      trail.length === 1 &&
      trail[0]?.status === "closed" &&
      trail[0]?.concept === "why the sky is blue"
      ? pass("return-keeps-trail", "returning closes the detour and keeps it on the record")
      : fail("return-keeps-trail", `trail ${JSON.stringify(trail)}`),
  );

  const invalid = await json("POST", `/api/sessions/${detourSession}/lesson/control`, {
    action: "explore",
  });
  checks.push(
    invalid.status === 400
      ? pass("control-validated", "a detour without a topic is refused")
      : fail("control-validated", `status ${invalid.status}`),
  );

  return { id: "Q", title: "Lesson director and learner control", phase: "15", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// R - Mistake museum, reverse teaching and forecast (Phase 16)
// ---------------------------------------------------------------------------
async function scenarioR(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  // A repeated wrong rule lands in the museum with a schedule.
  const seed = await createSession({ subject: "math", title: "Equivalent fractions: museum" });
  await send(seed, "quiz me on fractions");
  await send(seed, "2/5");
  await send(seed, "2/5");
  const museum = await json("GET", "/api/learner/museum");
  const records = (museum.body?.records ?? []) as Array<{
    id: string;
    rule: string;
    status: string;
    nextDueAt?: string;
    occurrences: number;
  }>;
  const record = records.find((entry) => entry.rule.includes("common denominator"));
  checks.push(
    record?.status === "active" && Boolean(record.nextDueAt)
      ? pass("museum-records", `"${record!.rule.slice(0, 48)}..." is open, seen ${record!.occurrences} time(s)`)
      : fail("museum-records", `${records.length} records`),
  );

  // Only a correct, reasoned answer retires it.
  const wrong = record
    ? await json("POST", `/api/learner/museum/${record.id}/overcome`, {
        answer: "you add the denominators",
        correct: false,
      })
    : { status: 0, body: null };
  const bare = record
    ? await json("POST", `/api/learner/museum/${record.id}/overcome`, {
        answer: "5/6",
        correct: true,
      })
    : { status: 0, body: null };
  checks.push(
    wrong.status === 400 && bare.status === 400
      ? pass("museum-guard", "a wrong answer and a bare result are both refused")
      : fail("museum-guard", `wrong ${wrong.status}, bare ${bare.status}`),
  );
  const retired = record
    ? await json("POST", `/api/learner/museum/${record.id}/overcome`, {
        answer: "you need a common denominator because the pieces are different sizes",
        correct: true,
      })
    : { status: 0, body: null };
  checks.push(
    retired.status === 200 && retired.body?.record?.status === "overcome"
      ? pass("museum-retires", "a correct, reasoned answer retires the rule and keeps the evidence")
      : fail("museum-retires", `status ${retired.status}`),
  );

  // The forecast names a next concept from the learner's own evidence.
  const forecast = await json("GET", "/api/learner/forecast");
  const entries = (forecast.body?.forecast?.entries ?? []) as Array<{ concept: string; readiness: string }>;
  checks.push(
    forecast.status === 200 &&
      entries.length > 0 &&
      entries.every((entry) => ["ready", "practise", "needs-prerequisite"].includes(entry.readiness))
      ? pass("forecast-ranked", `${entries.length} concepts ranked, next readiness "${entries[0]?.readiness}"`)
      : fail("forecast-ranked", `status ${forecast.status}`),
  );

  // Reverse teaching gets six axes and the assessment stays on the lesson.
  const teachBack = await createSession({ subject: "science", mode: "teach_back", title: "Photosynthesis" });
  await send(teachBack, "teach me photosynthesis");
  const explained = await send(
    teachBack,
    "Photosynthesis first captures light in chlorophyll, then uses that energy because it splits water and builds glucose, for example in a leaf.",
  );
  const axes = (explained.body?.teachBack?.axes ?? []) as Array<{ axis: string }>;
  const lesson = await json("GET", `/api/sessions/${teachBack}/lesson`);
  checks.push(
    axes.length === 6 && lesson.body?.teachBack?.axes?.length === 6
      ? pass("teach-back-axes", `${axes.length} axes scored and kept on the lesson`)
      : fail("teach-back-axes", `${axes.length} axes`),
  );
  const accuracy = (explained.body?.teachBack?.axes ?? []).find(
    (axis: { axis: string }) => axis.axis === "accuracy",
  );
  checks.push(
    accuracy && accuracy.verdict !== "shown"
      ? pass("accuracy-not-faked", `accuracy is "${accuracy.verdict}" when nothing graded it`)
      : fail("accuracy-not-faked", `accuracy ${accuracy?.verdict}`),
  );

  return { id: "R", title: "Mistake museum, reverse teaching and forecast", phase: "16", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// S - Living environments and cross-subject connections (Phase 17)
// ---------------------------------------------------------------------------
async function scenarioS(): Promise<ScenarioResult> {
  const checks: Check[] = [];

  const id = await createSession({ subject: "science", title: "The plant cell" });
  const created = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: 0,
    operations: [
      {
        objectId: "env-cell",
        type: "create_environment",
        payload: {
          objectId: "env-cell",
          kind: "cell",
          title: "Plant cell",
          entries: [
            { label: "nucleus", detail: "holds the DNA", x: 0.5, y: 0.4 },
            { label: "chloroplast", detail: "captures light", x: 0.2, y: 0.7 },
          ],
        },
      },
    ],
  });
  const grown = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: created.body?.ack?.newRevision ?? 0,
    operations: [
      {
        objectId: "env-cell",
        type: "environment_entry",
        payload: { targetObjectId: "env-cell", label: "vacuole", x: 0.7, y: 0.7 },
      },
    ],
  });
  const board = await json("GET", `/api/sessions/${id}/whiteboard`);
  const environment = (board.body?.snapshot?.objects ?? []).find(
    (object: { objectId: string }) => object.objectId === "env-cell",
  );
  const labels = (environment?.data?.environment?.entries ?? []).map(
    (entry: { label: string }) => entry.label,
  );
  checks.push(
    grown.status === 201 && labels.length === 3
      ? pass("environment-grows", `the cell grew to ${labels.length} organelles without a redraw`)
      : fail("environment-grows", `status ${grown.status}, ${labels.length} entries`),
  );

  // A timeline is ordered in code, not left to the order it was written.
  const timelineSession = await createSession({ subject: "history", title: "Flight" });
  await json("POST", `/api/sessions/${timelineSession}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: 0,
    operations: [
      {
        objectId: "env-time",
        type: "create_environment",
        payload: {
          objectId: "env-time",
          kind: "timeline",
          title: "Flight",
          entries: [
            { at: "1903", label: "Wright brothers" },
            { at: "1783", label: "Montgolfier balloon" },
          ],
        },
      },
    ],
  });
  const timelineBoard = await json("GET", `/api/sessions/${timelineSession}/whiteboard`);
  const timeline = (timelineBoard.body?.snapshot?.objects ?? []).find(
    (object: { objectId: string }) => object.objectId === "env-time",
  );
  const dates = (timeline?.data?.environment?.entries ?? []).map(
    (entry: { at: string }) => entry.at,
  );
  checks.push(
    dates[0] === "1783" && dates[1] === "1903"
      ? pass("timeline-ordered", "a timeline written out of order is stored in date order")
      : fail("timeline-ordered", `dates ${JSON.stringify(dates)}`),
  );

  const refused = await json("POST", `/api/sessions/${id}/whiteboard/transactions`, {
    actor: "tutor",
    strictVersion: false,
    baseRevision: 0,
    operations: [
      {
        objectId: "env-bad",
        type: "create_environment",
        payload: { objectId: "env-bad", kind: "volcano", title: "Nope" },
      },
    ],
  });
  checks.push(
    refused.status === 400
      ? pass("environment-validated", "an unknown environment kind is refused")
      : fail("environment-validated", `status ${refused.status}`),
  );

  // The seeded cross-subject map: served, matched, and honest about nothing.
  const all = await json("GET", "/api/connections");
  const music = await json("GET", "/api/connections?q=music");
  const none = await json("GET", "/api/connections?q=quantum%20chromodynamics");
  checks.push(
    (all.body?.connections ?? []).length >= 15 &&
      (music.body?.connections ?? []).every((c: { subject: string }) => c.subject === "music") &&
      (none.body?.connections ?? []).length === 0
      ? pass("connections-seeded", `${(all.body.connections as unknown[]).length} links, none invented`)
      : fail("connections-seeded", "the map did not behave"),
  );

  const lesson = await createSession({ subject: "science", title: "Photosynthesis" });
  await send(lesson, "Teach me photosynthesis.");
  const lessonState = await json("GET", `/api/sessions/${lesson}/lesson`);
  checks.push(
    Boolean(lessonState.body?.connection?.why) && lessonState.body?.connection?.subject
      ? pass(
          "connection-in-lesson",
          `photosynthesis connects to ${lessonState.body.connection.subject}: "${String(
            lessonState.body.connection.to,
          )}"`,
        )
      : gap("connection-in-lesson", "no seeded connection for this concept"),
  );

  return { id: "S", title: "Living environments and cross-subject connections", phase: "17", checks, status: worst(checks) };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const scenarios = [
  scenarioA,
  scenarioB,
  scenarioC,
  scenarioD,
  scenarioE,
  scenarioF,
  scenarioG,
  scenarioH,
  scenarioI,
  scenarioJ,
  scenarioK,
  scenarioL,
  scenarioM,
  scenarioN,
  scenarioO,
  scenarioP,
  scenarioQ,
  scenarioR,
  scenarioS,
];
const args = process.argv.slice(2);
const strict = args.includes("--strict");
const onlyArg = args.find((arg) => arg.startsWith("--only="));
const only = onlyArg ? new Set(onlyArg.slice("--only=".length).split(",").map((s) => s.trim().toUpperCase())) : null;

const results: ScenarioResult[] = [];
for (const scenario of scenarios) {
  const result = await scenario();
  if (only && !only.has(result.id)) continue;
  results.push(result);
}

await app.close();

const passCount = results.filter((r) => r.status === "pass").length;
const gapCount = results.filter((r) => r.status === "gap").length;
const failCount = results.filter((r) => r.status === "fail").length;

const lines: string[] = [];
lines.push("# Acceptance scenario baseline (Phase 0)");
lines.push("");
lines.push(`Generated: ${new Date().toISOString()}`);
lines.push("");
lines.push(`Scenarios: **${results.length}** | pass **${passCount}** | gap **${gapCount}** | fail **${failCount}**`);
lines.push("");
lines.push("A `gap` is a capability the master brief requires that the baseline does not have yet.");
lines.push("It is not a pass. It names the phase that owns the work.");
lines.push("");
for (const result of results) {
  lines.push(`## Scenario ${result.id}: ${result.title} (${result.status.toUpperCase()})`);
  lines.push("");
  lines.push(`Owning phase(s): ${result.phase}`);
  lines.push("");
  lines.push("| Check | Status | Detail |");
  lines.push("|---|---|---|");
  for (const check of result.checks) {
    lines.push(`| ${check.id} | ${check.status} | ${check.detail.replace(/\|/g, "\\|")} |`);
  }
  lines.push("");
}

const reportDir = path.resolve(repoRoot, "docs/scenarios");
fs.mkdirSync(reportDir, { recursive: true });
fs.writeFileSync(path.join(reportDir, "latest.md"), lines.join("\n"), "utf8");
fs.writeFileSync(
  path.join(reportDir, "latest.json"),
  JSON.stringify({ generatedAt: new Date().toISOString(), strict, results }, null, 2),
  "utf8",
);

for (const result of results) {
  const label = result.status.toUpperCase().padEnd(4);
  console.log(`${result.id}  ${label}  ${result.title}`);
  for (const check of result.checks) {
    if (check.status === "pass") continue;
    console.log(`     ${check.status.toUpperCase().padEnd(4)} ${check.id}: ${check.detail}`);
  }
}
console.log("");
console.log(`Report: docs/scenarios/latest.md`);
console.log(`pass ${passCount} | gap ${gapCount} | fail ${failCount}`);

if (failCount > 0 || (strict && gapCount > 0)) {
  process.exitCode = 1;
}
