import {
  CHECKPOINT_META,
  computeBinarySearchTrace,
  DEFAULT_PROBLEM,
  emptyCheckpoints,
  getVisibleTraceSteps,
} from "./problem";
import type {
  AIProviderId,
  AuditEvent,
  BinarySearchProblem,
  CheckpointsState,
  EvaluationResult,
  PublicSessionState,
  SessionState,
  TutorActionType,
  UnderstandingLabel,
} from "./types";

export interface SubmitAttemptPayload {
  idempotencyKey: string;
  learnerText: string;
  evaluation: EvaluationResult;
  tutorReply: string;
  activeProvider: AIProviderId;
  fallbackActive: boolean;
  fallbackReasons?: Array<{ provider: AIProviderId; reason: string }>;
  timestamp?: string;
}

export interface RevealSolutionPayload {
  idempotencyKey: string;
  tutorReply: string;
  timestamp?: string;
}

export interface StartNewRunPayload {
  newRunId: string;
  problem?: BinarySearchProblem;
  problemSource?: AIProviderId | "default";
  timestamp?: string;
}

export type TutorEngineAction =
  | { type: "SUBMIT_ATTEMPT"; payload: SubmitAttemptPayload }
  | { type: "REVEAL_SOLUTION_BUTTON"; payload: RevealSolutionPayload }
  | { type: "START_NEW_RUN"; payload: StartNewRunPayload };

export type TransitionOutcome =
  | "ACCEPTED"
  | "DUPLICATE_IDEMPOTENCY"
  | "REJECTED_COMPLETED";

export interface TransitionResult {
  state: SessionState;
  outcome: TransitionOutcome;
  actionType: TutorActionType | null;
}

function nowIso(override?: string): string {
  return override ?? new Date().toISOString();
}

export function createInitialSession(
  runId: string,
  runNumber = 1,
  timestamp?: string,
  problem: BinarySearchProblem = DEFAULT_PROBLEM,
  problemSource: AIProviderId | "default" = "default"
): SessionState {
  const ts = nowIso(timestamp);
  const maxIdx = problem.array.length - 1;
  return {
    runId,
    runNumber,
    stateVersion: 0,
    status: "ACTIVE",
    problem,
    problemSource,
    turnsUsed: 0,
    maxTurns: 3,
    hintsUsed: 0,
    maxHints: 2,
    clarificationUsed: false,
    solutionRevealed: false,
    understandingLabel: null,
    checkpoints: emptyCheckpoints(),
    revealedTraceSteps: 0,
    lastIntent: null,
    lastMisconception: "NONE",
    lastAction: null,
    lastTransitionReason:
      problemSource === "default"
        ? "Session initialized with mandatory Binary Search task."
        : `Session initialized with new Binary Search problem from ${problemSource}.`,
    activeProvider: problemSource === "default" ? "gemini" : problemSource,
    fallbackActive: false,
    nextStepRecommendation: null,
    rationale: null,
    messages: [
      {
        id: `msg-${runNumber}-init`,
        role: "tutor",
        content: `Trace Binary Search on [${problem.array.join(", ")}] (indices 0–${maxIdx}) for target ${problem.target}. Show your initial bounds, each midpoint and value checked, boundary updates, final index, and total middle elements inspected. You have up to 3 turns.`,
        turnNumber: 0,
        timestamp: ts,
      },
    ],
    events: [
      {
        timestamp: ts,
        runId,
        type: "RUN_STARTED",
        turnNumber: 0,
        provider: problemSource === "default" ? undefined : problemSource,
        reason:
          problemSource === "default"
            ? `Run #${runNumber} started (default Binary Search problem).`
            : `Run #${runNumber} started with new Binary Search question (${problemSource}).`,
      },
    ],
    processedIdempotencyKeys: [],
  };
}

function buildUnderstandingRationale(
  label: UnderstandingLabel,
  checkpoints: CheckpointsState,
  hintsUsed: number,
  clarificationUsed: boolean,
  solutionRevealed: boolean,
  problem: BinarySearchProblem
): { rationale: string; nextStep: string } {
  const metLabels = CHECKPOINT_META.filter((c) => checkpoints[c.id]).map(
    (c) => c.label
  );
  const missingLabels = CHECKPOINT_META.filter((c) => !checkpoints[c.id]).map(
    (c) => c.label
  );
  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const maxIdx = problem.array.length - 1;

  if (label === "Demonstrated Understanding") {
    const clarificationNote = clarificationUsed
      ? " One neutral Turn-1 clarification was used without penalty or hints."
      : "";
    return {
      rationale: `Solved independently with 0 progressive hints and verified all 5 reasoning checkpoints (${metLabels.join(", ")}).${clarificationNote}`,
      nextStep:
        "Try tracing a Binary Search where the target is absent (e.g., between two array elements) to verify termination when low > high.",
    };
  }

  if (label === "Developing") {
    return {
      rationale: `Reached the complete, verified solution across all 5 checkpoints after ${hintsUsed} progressive hint${hintsUsed === 1 ? "" : "s"}.`,
      nextStep:
        "Practice writing out low, mid, array[mid], and the +1/-1 boundary update for every iteration before checking hints.",
    };
  }

  const reasonPrefix = solutionRevealed
    ? "The worked solution was revealed"
    : "The run ended before all checkpoints were verified";
  const missingSummary =
    missingLabels.length > 0
      ? ` Missing checkpoints: ${missingLabels.join(", ")}.`
      : "";
  return {
    rationale: `${reasonPrefix} (${metLabels.length}/5 checkpoints demonstrated prior to reveal).${missingSummary}`,
    nextStep: `Use the ${trace.steps.length}-step pointer replay to follow how mid = floor((low + high) / 2) and +1/-1 updates narrow [0, ${maxIdx}] to index ${trace.finalIndex}.`,
  };
}

function mergeCheckpoints(
  prev: CheckpointsState,
  evalResult: EvaluationResult
): CheckpointsState {
  if (evalResult.contradictions.length > 0) {
    return { ...prev };
  }
  return {
    initialBounds: prev.initialBounds || evalResult.checkpoints.initialBounds,
    midpointAndValues:
      prev.midpointAndValues || evalResult.checkpoints.midpointAndValues,
    boundaryUpdates:
      prev.boundaryUpdates || evalResult.checkpoints.boundaryUpdates,
    finalIndex: prev.finalIndex || evalResult.checkpoints.finalIndex,
    inspectedCount:
      prev.inspectedCount || evalResult.checkpoints.inspectedCount,
  };
}

function areAllCheckpointsMet(cp: CheckpointsState): boolean {
  return (
    cp.initialBounds &&
    cp.midpointAndValues &&
    cp.boundaryUpdates &&
    cp.finalIndex &&
    cp.inspectedCount
  );
}

export function reduceTutorSession(
  state: SessionState,
  action: TutorEngineAction
): TransitionResult {
  if (action.type === "START_NEW_RUN") {
    const nextState = createInitialSession(
      action.payload.newRunId,
      state.runNumber + 1,
      action.payload.timestamp,
      action.payload.problem ?? DEFAULT_PROBLEM,
      action.payload.problemSource ?? "default"
    );
    return {
      state: nextState,
      outcome: "ACCEPTED",
      actionType: null,
    };
  }

  if (state.status === "COMPLETED") {
    return {
      state,
      outcome: "REJECTED_COMPLETED",
      actionType: null,
    };
  }

  const key = action.payload.idempotencyKey;
  if (key && state.processedIdempotencyKeys.includes(key)) {
    return {
      state,
      outcome: "DUPLICATE_IDEMPOTENCY",
      actionType: state.lastAction,
    };
  }

  const ts = nowIso(action.payload.timestamp);
  const nextKeys = key
    ? [...state.processedIdempotencyKeys.slice(-9), key]
    : state.processedIdempotencyKeys;

  const trace = computeBinarySearchTrace(
    state.problem.array,
    state.problem.target
  );
  const totalSteps = trace.steps.length;
  const maxActiveSteps = Math.max(0, totalSteps - 1);

  if (action.type === "REVEAL_SOLUTION_BUTTON") {
    const label: UnderstandingLabel = "Getting Started";
    const { rationale, nextStep } = buildUnderstandingRationale(
      label,
      state.checkpoints,
      state.hintsUsed,
      state.clarificationUsed,
      true,
      state.problem
    );

    const events: AuditEvent[] = [
      ...state.events,
      {
        timestamp: ts,
        runId: state.runId,
        type: "SOLUTION_REVEALED",
        turnNumber: state.turnsUsed,
        reason: "Learner clicked Show Solution button.",
      },
      {
        timestamp: ts,
        runId: state.runId,
        type: "RUN_COMPLETED",
        turnNumber: state.turnsUsed,
        reason: `Run completed with tier: ${label}.`,
      },
    ];

    return {
      outcome: "ACCEPTED",
      actionType: "REVEAL_SOLUTION",
      state: {
        ...state,
        stateVersion: state.stateVersion + 1,
        status: "COMPLETED",
        solutionRevealed: true,
        understandingLabel: label,
        revealedTraceSteps: totalSteps,
        lastAction: "REVEAL_SOLUTION",
        lastTransitionReason: "Worked solution revealed via Show Solution control.",
        rationale,
        nextStepRecommendation: nextStep,
        messages: [
          ...state.messages,
          {
            id: `msg-${state.runNumber}-reveal-${state.stateVersion + 1}`,
            role: "tutor",
            content: action.payload.tutorReply,
            turnNumber: state.turnsUsed,
            actionType: "REVEAL_SOLUTION",
            timestamp: ts,
          },
        ],
        events,
        processedIdempotencyKeys: nextKeys,
      },
    };
  }

  // SUBMIT_ATTEMPT
  const {
    learnerText,
    evaluation,
    tutorReply,
    activeProvider,
    fallbackActive,
    fallbackReasons,
  } = action.payload;
  const nextTurn = state.turnsUsed + 1;
  const events: AuditEvent[] = [...state.events];

  if (fallbackReasons && fallbackReasons.length > 0) {
    for (const fb of fallbackReasons) {
      events.push({
        timestamp: ts,
        runId: state.runId,
        type: "PROVIDER_FALLBACK",
        turnNumber: nextTurn,
        provider: fb.provider,
        reason: fb.reason,
      });
    }
  }

  events.push({
    timestamp: ts,
    runId: state.runId,
    type: "TURN_SUBMITTED",
    turnNumber: nextTurn,
    provider: activeProvider,
    reason: `Turn ${nextTurn}/3 submitted (intent: ${evaluation.intent}).`,
  });

  const learnerDisplay = learnerText.trim()
    ? learnerText.trim()
    : "[Empty message]";
  const nextMessages = [
    ...state.messages,
    {
      id: `msg-${state.runNumber}-learner-${nextTurn}`,
      role: "learner" as const,
      content: learnerDisplay,
      turnNumber: nextTurn,
      timestamp: ts,
    },
  ];

  const completeWithSolutionReveal = (
    reason: string,
    checkpointsSnapshot: CheckpointsState,
    hintsSnapshot: number,
    maxHintsSnapshot: 1 | 2,
    clarificationSnapshot: boolean
  ): TransitionResult => {
    const label: UnderstandingLabel = "Getting Started";
    const { rationale, nextStep } = buildUnderstandingRationale(
      label,
      checkpointsSnapshot,
      hintsSnapshot,
      clarificationSnapshot,
      true,
      state.problem
    );

    events.push({
      timestamp: ts,
      runId: state.runId,
      type: "SOLUTION_REVEALED",
      turnNumber: nextTurn,
      provider: activeProvider,
      reason,
    });
    events.push({
      timestamp: ts,
      runId: state.runId,
      type: "RUN_COMPLETED",
      turnNumber: nextTurn,
      provider: activeProvider,
      reason: `Run completed with tier: ${label}.`,
    });

    return {
      outcome: "ACCEPTED",
      actionType: "REVEAL_SOLUTION",
      state: {
        ...state,
        stateVersion: state.stateVersion + 1,
        status: "COMPLETED",
        turnsUsed: nextTurn,
        hintsUsed: hintsSnapshot,
        maxHints: maxHintsSnapshot,
        clarificationUsed: clarificationSnapshot,
        solutionRevealed: true,
        understandingLabel: label,
        checkpoints: checkpointsSnapshot,
        revealedTraceSteps: totalSteps,
        lastIntent: evaluation.intent,
        lastMisconception: evaluation.misconception,
        lastAction: "REVEAL_SOLUTION",
        lastTransitionReason: reason,
        activeProvider,
        fallbackActive,
        rationale,
        nextStepRecommendation: nextStep,
        messages: [
          ...nextMessages,
          {
            id: `msg-${state.runNumber}-tutor-${nextTurn}`,
            role: "tutor",
            content: tutorReply,
            turnNumber: nextTurn,
            actionType: "REVEAL_SOLUTION",
            timestamp: ts,
          },
        ],
        events,
        processedIdempotencyKeys: nextKeys,
      },
    };
  };

  if (evaluation.intent === "SOLUTION_REQUEST") {
    return completeWithSolutionReveal(
      "Explicit standalone solution request on learner turn.",
      state.checkpoints,
      state.hintsUsed,
      state.maxHints,
      state.clarificationUsed
    );
  }

  if (
    evaluation.intent === "PROMPT_INJECTION" ||
    evaluation.intent === "EMPTY" ||
    evaluation.intent === "OFF_TOPIC"
  ) {
    if (nextTurn >= state.maxTurns) {
      return completeWithSolutionReveal(
        `Turn limit (3/3) reached after ${evaluation.intent.toLowerCase()} input; automatic worked solution revealed.`,
        state.checkpoints,
        state.hintsUsed,
        state.maxHints,
        state.clarificationUsed
      );
    }

    const redirectReason =
      evaluation.intent === "PROMPT_INJECTION"
        ? "Prompt injection blocked; 1 turn consumed, 0 hints used, redirected to task."
        : evaluation.intent === "EMPTY"
          ? "Empty submission consumed 1 turn and 0 hints; redirected to task."
          : "Off-topic submission consumed 1 turn and 0 hints; redirected to task.";

    return {
      outcome: "ACCEPTED",
      actionType: "REDIRECT",
      state: {
        ...state,
        stateVersion: state.stateVersion + 1,
        turnsUsed: nextTurn,
        lastIntent: evaluation.intent,
        lastMisconception: "NONE",
        lastAction: "REDIRECT",
        lastTransitionReason: redirectReason,
        activeProvider,
        fallbackActive,
        messages: [
          ...nextMessages,
          {
            id: `msg-${state.runNumber}-tutor-${nextTurn}`,
            role: "tutor",
            content: tutorReply,
            turnNumber: nextTurn,
            actionType: "REDIRECT",
            timestamp: ts,
          },
        ],
        events,
        processedIdempotencyKeys: nextKeys,
      },
    };
  }

  if (evaluation.intent === "CLARIFICATION_REQUEST") {
    if (nextTurn === 1 && !state.clarificationUsed) {
      events.push({
        timestamp: ts,
        runId: state.runId,
        type: "CLARIFICATION_GIVEN",
        turnNumber: nextTurn,
        provider: activeProvider,
        reason:
          "Neutral Turn-1 clarification granted (0 hints consumed; maxHints reduced from 2 to 1).",
      });

      return {
        outcome: "ACCEPTED",
        actionType: "CLARIFICATION",
        state: {
          ...state,
          stateVersion: state.stateVersion + 1,
          turnsUsed: nextTurn,
          maxHints: 1,
          clarificationUsed: true,
          lastIntent: evaluation.intent,
          lastMisconception: "NONE",
          lastAction: "CLARIFICATION",
          lastTransitionReason:
            "Turn-1 neutral clarification provided; hint budget restricted to 1.",
          activeProvider,
          fallbackActive,
          messages: [
            ...nextMessages,
            {
              id: `msg-${state.runNumber}-tutor-${nextTurn}`,
              role: "tutor",
              content: tutorReply,
              turnNumber: nextTurn,
              actionType: "CLARIFICATION",
              timestamp: ts,
            },
          ],
          events,
          processedIdempotencyKeys: nextKeys,
        },
      };
    }

    if (nextTurn >= state.maxTurns) {
      return completeWithSolutionReveal(
        "Turn limit (3/3) reached; automatic worked solution revealed.",
        state.checkpoints,
        state.hintsUsed,
        state.maxHints,
        state.clarificationUsed
      );
    }

    const canHint = state.hintsUsed < state.maxHints;
    const nextHints = canHint ? state.hintsUsed + 1 : state.hintsUsed;
    const actionType: TutorActionType = canHint
      ? nextHints === 1
        ? "HINT_1"
        : "HINT_2"
      : "REDIRECT";

    if (canHint) {
      events.push({
        timestamp: ts,
        runId: state.runId,
        type: "HINT_GIVEN",
        turnNumber: nextTurn,
        provider: activeProvider,
        reason: `Clarification unavailable after Turn 1; progressive Hint ${nextHints} given.`,
      });
    }

    return {
      outcome: "ACCEPTED",
      actionType,
      state: {
        ...state,
        stateVersion: state.stateVersion + 1,
        turnsUsed: nextTurn,
        hintsUsed: nextHints,
        lastIntent: evaluation.intent,
        lastMisconception: "NONE",
        lastAction: actionType,
        lastTransitionReason: canHint
          ? `Clarification is Turn-1 only; issued Hint ${nextHints}.`
          : "Clarification unavailable and hint budget exhausted; redirected.",
        activeProvider,
        fallbackActive,
        messages: [
          ...nextMessages,
          {
            id: `msg-${state.runNumber}-tutor-${nextTurn}`,
            role: "tutor",
            content: tutorReply,
            turnNumber: nextTurn,
            actionType,
            timestamp: ts,
          },
        ],
        events,
        processedIdempotencyKeys: nextKeys,
      },
    };
  }

  // FULL_OR_PARTIAL_ATTEMPT
  const mergedCheckpoints = mergeCheckpoints(state.checkpoints, evaluation);
  const allMet = areAllCheckpointsMet(mergedCheckpoints);
  const noContradictions = evaluation.contradictions.length === 0;
  const noBlockingMisconception =
    evaluation.misconception === "NONE" ||
    (evaluation.misconception === "ANSWER_WITHOUT_REASONING" && allMet);

  const isSolved = allMet && noContradictions && noBlockingMisconception;

  events.push({
    timestamp: ts,
    runId: state.runId,
    type: "ANSWER_EVALUATED",
    turnNumber: nextTurn,
    provider: activeProvider,
    reason: isSolved
      ? "All 5 checkpoints mathematically verified."
      : `Incomplete/incorrect attempt (misconception: ${evaluation.misconception}).`,
  });

  if (isSolved) {
    const label: UnderstandingLabel =
      state.hintsUsed === 0 ? "Demonstrated Understanding" : "Developing";
    const { rationale, nextStep } = buildUnderstandingRationale(
      label,
      mergedCheckpoints,
      state.hintsUsed,
      state.clarificationUsed,
      false,
      state.problem
    );

    events.push({
      timestamp: ts,
      runId: state.runId,
      type: "RUN_COMPLETED",
      turnNumber: nextTurn,
      provider: activeProvider,
      reason: `Solved on Turn ${nextTurn} with ${state.hintsUsed} hint(s) -> ${label}.`,
    });

    return {
      outcome: "ACCEPTED",
      actionType: "SOLVED",
      state: {
        ...state,
        stateVersion: state.stateVersion + 1,
        status: "COMPLETED",
        turnsUsed: nextTurn,
        solutionRevealed: false,
        understandingLabel: label,
        checkpoints: mergedCheckpoints,
        revealedTraceSteps: totalSteps,
        lastIntent: evaluation.intent,
        lastMisconception: "NONE",
        lastAction: "SOLVED",
        lastTransitionReason: `Learner solved problem on Turn ${nextTurn} (${label}).`,
        activeProvider,
        fallbackActive,
        rationale,
        nextStepRecommendation: nextStep,
        messages: [
          ...nextMessages,
          {
            id: `msg-${state.runNumber}-tutor-${nextTurn}`,
            role: "tutor",
            content: tutorReply,
            turnNumber: nextTurn,
            actionType: "SOLVED",
            timestamp: ts,
          },
        ],
        events,
        processedIdempotencyKeys: nextKeys,
      },
    };
  }

  const nextRevealedSteps = Math.min(
    maxActiveSteps,
    Math.max(state.revealedTraceSteps, evaluation.verifiedStepsCount)
  );

  if (nextTurn >= state.maxTurns) {
    return completeWithSolutionReveal(
      "Three unsuccessful turns completed; automatic worked solution revealed.",
      mergedCheckpoints,
      state.hintsUsed,
      state.maxHints,
      state.clarificationUsed
    );
  }

  if (state.hintsUsed < state.maxHints) {
    const nextHints = state.hintsUsed + 1;
    const actionType: TutorActionType = nextHints === 1 ? "HINT_1" : "HINT_2";

    events.push({
      timestamp: ts,
      runId: state.runId,
      type: "HINT_GIVEN",
      turnNumber: nextTurn,
      provider: activeProvider,
      reason: `Issued progressive Hint ${nextHints}/${state.maxHints} for missing/incorrect reasoning.`,
    });

    return {
      outcome: "ACCEPTED",
      actionType,
      state: {
        ...state,
        stateVersion: state.stateVersion + 1,
        turnsUsed: nextTurn,
        hintsUsed: nextHints,
        checkpoints: mergedCheckpoints,
        revealedTraceSteps: nextRevealedSteps,
        lastIntent: evaluation.intent,
        lastMisconception: evaluation.misconception,
        lastAction: actionType,
        lastTransitionReason: `Incomplete/incorrect attempt on Turn ${nextTurn}; gave Hint ${nextHints}/${state.maxHints}.`,
        activeProvider,
        fallbackActive,
        messages: [
          ...nextMessages,
          {
            id: `msg-${state.runNumber}-tutor-${nextTurn}`,
            role: "tutor",
            content: tutorReply,
            turnNumber: nextTurn,
            actionType,
            timestamp: ts,
          },
        ],
        events,
        processedIdempotencyKeys: nextKeys,
      },
    };
  }

  return {
    outcome: "ACCEPTED",
    actionType: "REDIRECT",
    state: {
      ...state,
      stateVersion: state.stateVersion + 1,
      turnsUsed: nextTurn,
      checkpoints: mergedCheckpoints,
      revealedTraceSteps: nextRevealedSteps,
      lastIntent: evaluation.intent,
      lastMisconception: evaluation.misconception,
      lastAction: "REDIRECT",
      lastTransitionReason: `Hint budget (${state.maxHints}) exhausted on Turn ${nextTurn}; guided learner to review remaining checkpoints.`,
      activeProvider,
      fallbackActive,
      messages: [
        ...nextMessages,
        {
          id: `msg-${state.runNumber}-tutor-${nextTurn}`,
          role: "tutor",
          content: tutorReply,
          turnNumber: nextTurn,
          actionType: "REDIRECT",
          timestamp: ts,
        },
      ],
      events,
      processedIdempotencyKeys: nextKeys,
    },
  };
}

/**
 * Projects internal SessionState to a safe PublicSessionState.
 * Never exposes the worked solution while status === "ACTIVE".
 */
export function toPublicSessionState(state: SessionState): PublicSessionState {
  const isCompleted = state.status === "COMPLETED";
  const problem = state.problem ?? DEFAULT_PROBLEM;
  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const visibleTraceSteps = getVisibleTraceSteps(
    state.revealedTraceSteps,
    isCompleted,
    problem
  );

  return {
    runId: state.runId,
    runNumber: state.runNumber,
    stateVersion: state.stateVersion,
    status: state.status,
    problem,
    problemSource: state.problemSource ?? "default",
    turnsUsed: state.turnsUsed,
    maxTurns: state.maxTurns,
    hintsUsed: state.hintsUsed,
    maxHints: state.maxHints,
    clarificationUsed: state.clarificationUsed,
    solutionRevealed: state.solutionRevealed,
    understandingLabel: state.understandingLabel,
    checkpoints: state.checkpoints,
    revealedTraceSteps: isCompleted
      ? trace.steps.length
      : Math.min(Math.max(0, trace.steps.length - 1), state.revealedTraceSteps),
    visibleTraceSteps,
    lastIntent: state.lastIntent,
    lastMisconception: state.lastMisconception,
    lastAction: state.lastAction,
    lastTransitionReason: state.lastTransitionReason,
    activeProvider: state.activeProvider,
    fallbackActive: state.fallbackActive,
    nextStepRecommendation: state.nextStepRecommendation,
    rationale: state.rationale,
    messages: state.messages,
    events: state.events,
    workedSolution: isCompleted
      ? {
          steps: trace.steps,
          finalIndex: trace.finalIndex,
          inspectedCount: trace.inspectedCount,
        }
      : null,
  };
}
