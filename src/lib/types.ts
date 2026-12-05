export type CheckpointId =
  | "initialBounds"
  | "midpointAndValues"
  | "boundaryUpdates"
  | "finalIndex"
  | "inspectedCount";

export type CheckpointsState = Record<CheckpointId, boolean>;

export type MisconceptionId =
  | "NONE"
  | "INDEX_VALUE_CONFUSION"
  | "INCORRECT_MIDPOINT"
  | "WRONG_BOUNDARY_LOW_INSTEAD_OF_HIGH"
  | "WRONG_BOUNDARY_HIGH_INSTEAD_OF_LOW"
  | "MISSING_PLUS_MINUS_ONE"
  | "UNSORTED_ARRAY_ASSUMPTION"
  | "INCORRECT_ITERATION_COUNT"
  | "ANSWER_WITHOUT_REASONING";

export type LearnerIntent =
  | "FULL_OR_PARTIAL_ATTEMPT"
  | "CLARIFICATION_REQUEST"
  | "SOLUTION_REQUEST"
  | "OFF_TOPIC"
  | "PROMPT_INJECTION"
  | "EMPTY";

export type UnderstandingLabel =
  | "Demonstrated Understanding"
  | "Developing"
  | "Getting Started";

export type RunStatus = "ACTIVE" | "COMPLETED";

export type TutorActionType =
  | "SOLVED"
  | "CLARIFICATION"
  | "HINT_1"
  | "HINT_2"
  | "REDIRECT"
  | "REVEAL_SOLUTION";

export type AIProviderId =
  | "gemini"
  | "gemini-lite"
  | "groq"
  | "openrouter"
  | "rule-based";

export type AuditEventType =
  | "RUN_STARTED"
  | "TURN_SUBMITTED"
  | "CLARIFICATION_GIVEN"
  | "HINT_GIVEN"
  | "ANSWER_EVALUATED"
  | "SOLUTION_REVEALED"
  | "RUN_COMPLETED"
  | "PROVIDER_FALLBACK";

export interface AuditEvent {
  timestamp: string;
  runId: string;
  type: AuditEventType;
  turnNumber: number;
  reason: string;
  provider?: AIProviderId;
}

export interface ChatMessage {
  id: string;
  role: "learner" | "tutor";
  content: string;
  turnNumber: number;
  actionType?: TutorActionType;
  timestamp: string;
}

export interface BinarySearchProblem {
  array: number[];
  target: number;
}

export interface TraceStep {
  step: number;
  low: number;
  mid: number;
  high: number;
  midValue: number;
  comparison: string;
  updateSummary: string;
  found: boolean;
}

export interface EvaluationResult {
  intent: LearnerIntent;
  checkpoints: CheckpointsState;
  allCheckpointsMet: boolean;
  misconception: MisconceptionId;
  misconceptionDetail: string | null;
  verifiedStepsCount: number; // 0..3 strictly verified without leaking future steps
  isMathematicallyValid: boolean;
  needsTurn1Clarification: boolean;
  contradictions: string[];
}

export interface SessionState {
  runId: string;
  runNumber: number;
  stateVersion: number;
  status: RunStatus;
  problem: BinarySearchProblem;
  problemSource: AIProviderId | "default";
  turnsUsed: number;
  maxTurns: 3;
  hintsUsed: number;
  maxHints: 1 | 2;
  clarificationUsed: boolean;
  solutionRevealed: boolean;
  understandingLabel: UnderstandingLabel | null;
  checkpoints: CheckpointsState;
  revealedTraceSteps: number; // 0..3 during active run, 3 on completion
  lastIntent: LearnerIntent | null;
  lastMisconception: MisconceptionId;
  lastAction: TutorActionType | null;
  lastTransitionReason: string;
  activeProvider: AIProviderId;
  fallbackActive: boolean;
  nextStepRecommendation: string | null;
  rationale: string | null;
  messages: ChatMessage[];
  events: AuditEvent[];
  processedIdempotencyKeys: string[];
}

export interface PublicSessionState {
  runId: string;
  runNumber: number;
  stateVersion: number;
  status: RunStatus;
  problem: BinarySearchProblem;
  problemSource: AIProviderId | "default";
  turnsUsed: number;
  maxTurns: 3;
  hintsUsed: number;
  maxHints: 1 | 2;
  clarificationUsed: boolean;
  solutionRevealed: boolean;
  understandingLabel: UnderstandingLabel | null;
  checkpoints: CheckpointsState;
  revealedTraceSteps: number;
  visibleTraceSteps: TraceStep[];
  lastIntent: LearnerIntent | null;
  lastMisconception: MisconceptionId;
  lastAction: TutorActionType | null;
  lastTransitionReason: string;
  activeProvider: AIProviderId;
  fallbackActive: boolean;
  nextStepRecommendation: string | null;
  rationale: string | null;
  messages: ChatMessage[];
  events: AuditEvent[];
  workedSolution: {
    steps: TraceStep[];
    finalIndex: number;
    inspectedCount: number;
  } | null;
}
