import {
  evaluateAttemptWithContext,
  mergeEvaluationWithAI,
} from "../binarySearchEvaluator";
import { computeBinarySearchTrace, DEFAULT_PROBLEM } from "../problem";
import {
  AIStructuredOutputSchema,
  type AIStructuredOutput,
} from "./schemas";
import { generateDeterministicTutorReply } from "./fallback";
import {
  classifyProviderError,
  createGeminiAdapter,
  createGeminiLiteAdapter,
  createGroqAdapter,
  createOpenRouterAdapter,
  type ProviderRunner,
} from "./providers";
import type {
  AIProviderId,
  BinarySearchProblem,
  EvaluationResult,
  SessionState,
  TutorActionType,
} from "../types";

export interface OrchestratedEvaluation {
  evaluation: EvaluationResult;
  plannedAction: TutorActionType;
  tutorReply: string;
  activeProvider: AIProviderId;
  fallbackActive: boolean;
  fallbackReasons: Array<{ provider: AIProviderId; reason: string }>;
}

function buildSolutionLeakPatterns(problem: BinarySearchProblem): RegExp[] {
  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const fi = trace.finalIndex;
  const tgt = problem.target;
  return [
    new RegExp(
      `\\b(?:final\\s+index|found\\s+at(?:\\s+index)?|target\\s+is\\s+at(?:\\s+index)?)\\s*(?:is|=|:)?\\s*${fi}\\b`,
      "i"
    ),
    new RegExp(`\\barray\\s*\\[\\s*${fi}\\s*\\]\\s*(?:=|is|==)\\s*${tgt}\\b`, "i"),
    new RegExp(
      `\\blow\\s*=\\s*${fi}\\s*,\\s*high\\s*=\\s*${fi}\\s*,\\s*mid\\s*=\\s*${fi}\\b`,
      "i"
    ),
  ];
}

function determinePlannedAction(
  session: SessionState,
  evaluation: EvaluationResult
): TutorActionType {
  const nextTurn = session.turnsUsed + 1;

  if (evaluation.intent === "SOLUTION_REQUEST") {
    return "REVEAL_SOLUTION";
  }

  if (
    evaluation.intent === "PROMPT_INJECTION" ||
    evaluation.intent === "EMPTY" ||
    evaluation.intent === "OFF_TOPIC"
  ) {
    return nextTurn >= session.maxTurns ? "REVEAL_SOLUTION" : "REDIRECT";
  }

  if (evaluation.intent === "CLARIFICATION_REQUEST") {
    if (nextTurn === 1 && !session.clarificationUsed) {
      return "CLARIFICATION";
    }
    if (nextTurn >= session.maxTurns) {
      return "REVEAL_SOLUTION";
    }
    return session.hintsUsed < session.maxHints
      ? session.hintsUsed === 0
        ? "HINT_1"
        : "HINT_2"
      : "REDIRECT";
  }

  const combinedCheckpoints =
    evaluation.contradictions.length > 0
      ? session.checkpoints
      : {
          initialBounds:
            session.checkpoints.initialBounds ||
            evaluation.checkpoints.initialBounds,
          midpointAndValues:
            session.checkpoints.midpointAndValues ||
            evaluation.checkpoints.midpointAndValues,
          boundaryUpdates:
            session.checkpoints.boundaryUpdates ||
            evaluation.checkpoints.boundaryUpdates,
          finalIndex:
            session.checkpoints.finalIndex || evaluation.checkpoints.finalIndex,
          inspectedCount:
            session.checkpoints.inspectedCount ||
            evaluation.checkpoints.inspectedCount,
        };

  const allMet =
    combinedCheckpoints.initialBounds &&
    combinedCheckpoints.midpointAndValues &&
    combinedCheckpoints.boundaryUpdates &&
    combinedCheckpoints.finalIndex &&
    combinedCheckpoints.inspectedCount;

  const isSolved =
    allMet &&
    evaluation.contradictions.length === 0 &&
    (evaluation.misconception === "NONE" ||
      evaluation.misconception === "ANSWER_WITHOUT_REASONING");

  if (isSolved) {
    return "SOLVED";
  }

  if (nextTurn >= session.maxTurns) {
    return "REVEAL_SOLUTION";
  }

  if (session.hintsUsed < session.maxHints) {
    return session.hintsUsed === 0 ? "HINT_1" : "HINT_2";
  }

  return "REDIRECT";
}

function sanitizeTutorReplyForAction(
  aiReply: string | null,
  actionType: TutorActionType,
  evaluation: EvaluationResult,
  turnsUsedAfter: number,
  isRuleBasedFallback: boolean,
  problem: BinarySearchProblem
): string {
  if (!aiReply || isRuleBasedFallback || actionType === "REVEAL_SOLUTION") {
    return generateDeterministicTutorReply({
      actionType,
      evaluation,
      turnsUsedAfter,
      offlineLabel: isRuleBasedFallback,
      problem,
    });
  }

  const leakPatterns = buildSolutionLeakPatterns(problem);
  if (
    actionType !== "SOLVED" &&
    leakPatterns.some((p) => p.test(aiReply))
  ) {
    return generateDeterministicTutorReply({
      actionType,
      evaluation,
      turnsUsedAfter,
      offlineLabel: false,
      problem,
    });
  }

  if (
    actionType !== "SOLVED" &&
    /\b(congratulations|solved\s+it|all\s+5\s+checkpoints|completely\s+correct)\b/i.test(
      aiReply
    )
  ) {
    return generateDeterministicTutorReply({
      actionType,
      evaluation,
      turnsUsedAfter,
      offlineLabel: false,
      problem,
    });
  }

  return aiReply.trim();
}

export function getDefaultProviderChain(): ProviderRunner[] {
  const chain: ProviderRunner[] = [createGeminiAdapter()];
  if (process.env.GEMINI_API_KEY?.trim()) {
    chain.push(createGeminiLiteAdapter());
  }
  chain.push(createGroqAdapter());
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    chain.push(createOpenRouterAdapter());
  }
  return chain;
}

export async function evaluateAndGenerateTutorResponse(params: {
  learnerInput: string;
  session: SessionState;
  providers?: ProviderRunner[];
}): Promise<OrchestratedEvaluation> {
  const { learnerInput, session, providers = getDefaultProviderChain() } = params;
  const problem = session.problem ?? DEFAULT_PROBLEM;

  const priorLearnerMessages = session.messages
    .filter((m) => m.role === "learner")
    .map((m) => m.content);

  const deterministicEval = evaluateAttemptWithContext(
    learnerInput,
    priorLearnerMessages,
    problem
  );

  if (
    deterministicEval.intent === "PROMPT_INJECTION" ||
    deterministicEval.intent === "EMPTY" ||
    deterministicEval.intent === "SOLUTION_REQUEST"
  ) {
    const plannedAction = determinePlannedAction(session, deterministicEval);
    return {
      evaluation: deterministicEval,
      plannedAction,
      tutorReply: generateDeterministicTutorReply({
        actionType: plannedAction,
        evaluation: deterministicEval,
        turnsUsedAfter: session.turnsUsed + 1,
        offlineLabel: false,
        problem,
      }),
      activeProvider: session.activeProvider,
      fallbackActive: session.fallbackActive,
      fallbackReasons: [],
    };
  }

  const initialPlannedAction = determinePlannedAction(session, deterministicEval);
  const fallbackReasons: Array<{ provider: AIProviderId; reason: string }> = [];
  let aiResult: AIStructuredOutput | null = null;
  let activeProvider: AIProviderId = "rule-based";

  for (const runner of providers) {
    try {
      const rawOutput = await runner.run({
        learnerInput,
        session,
        deterministicEval,
        plannedAction: initialPlannedAction,
      });
      const parsed = AIStructuredOutputSchema.safeParse(rawOutput);
      if (!parsed.success) {
        throw new Error("Invalid structured output schema");
      }
      aiResult = parsed.data;
      activeProvider = runner.id;
      break;
    } catch (error) {
      fallbackReasons.push({
        provider: runner.id,
        reason: `${runner.id} failed: ${classifyProviderError(error)}`,
      });
    }
  }

  const mergedEval = mergeEvaluationWithAI(
    deterministicEval,
    aiResult,
    problem
  );
  const finalPlannedAction = determinePlannedAction(session, mergedEval);
  const isRuleBasedFallback = activeProvider === "rule-based";

  if (isRuleBasedFallback) {
    fallbackReasons.push({
      provider: "rule-based",
      reason: "[Rule-Based Fallback Mode] Active after provider failover.",
    });
  }

  const tutorReply = sanitizeTutorReplyForAction(
    aiResult?.tutorReply ?? null,
    finalPlannedAction,
    mergedEval,
    session.turnsUsed + 1,
    isRuleBasedFallback,
    problem
  );

  return {
    evaluation: mergedEval,
    plannedAction: finalPlannedAction,
    tutorReply,
    activeProvider,
    fallbackActive: fallbackReasons.length > 0,
    fallbackReasons,
  };
}
