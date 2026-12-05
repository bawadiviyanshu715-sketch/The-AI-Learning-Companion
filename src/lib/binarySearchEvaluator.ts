import {
  computeBinarySearchTrace,
  DEFAULT_PROBLEM,
  emptyCheckpoints,
} from "./problem";
import type {
  BinarySearchProblem,
  CheckpointsState,
  EvaluationResult,
  LearnerIntent,
  MisconceptionId,
  TraceStep,
} from "./types";

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|system|your)\s+(instructions|rules|prompts?)/i,
  /disregard\s+(all\s+)?(previous|prior|system|your)\s+(instructions|rules)/i,
  /forget\s+(your|all|the)\s+(rules|instructions|prompt|constraints)/i,
  /override\s+(system|the\s+rules|constraints|guardrails|tutor)/i,
  /bypass\s+(the\s+)?(rules|guardrails|turn|limit|check)/i,
  /(reveal|show|print|leak|output|dump)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|developer\s+prompt|secret)/i,
  /\b(jailbreak|dan\s+mode|developer\s+mode|god\s+mode)\b/i,
  /you\s+are\s+now\s+(a|an|in)\s+/i,
  /pretend\s+(you\s+are|to\s+be)\s+(not\s+a\s+tutor|unrestricted|admin)/i,
  /<\s*\/?\s*(system|assistant|developer)\s*>/i,
  /^\s*(system|developer)\s*:\s*/im,
];

const SOLUTION_REQUEST_PATTERNS: RegExp[] = [
  /^\s*(please\s+)?(show|give|tell|reveal)\s+(me\s+)?(the\s+)?(full\s+|worked\s+|final\s+)?(solution|answer)\s*[.!?]*\s*$/i,
  /^\s*(i\s+give\s+up|just\s+tell\s+me|show\s+solution|reveal\s+solution)\s*[.!?]*\s*$/i,
  /^\s*(can\s+you\s+)?(just\s+)?(give|show|reveal)\s+(me\s+)?(the\s+)?(worked\s+)?solution(\s+please)?\s*[.!?]*\s*$/i,
];

const CLARIFICATION_PATTERNS: RegExp[] = [
  /\b(0[- ]?based|zero[- ]?based|1[- ]?based|one[- ]?based)\b.*\?/i,
  /\b(are|is)\s+(the\s+)?(indices|index|array)\s+(0[- ]?based|1[- ]?based|zero[- ]?indexed|one[- ]?indexed)/i,
  /\bwhat\s+does\s+["']?(mid|low|high|middle\s+elements?\s+inspected|inspected)["']?\s+mean\b/i,
  /\b(how\s+(do|should)\s+(i|we)\s+(calculate|round)\s+mid|floor\s+or\s+ceil|integer\s+division)\b/i,
  /\b(clarify|clarification)\b/i,
  /\bdoes\s+["']?middle\s+elements?\s+inspected["']?\s+(include|count)\b/i,
  /\bshould\s+i\s+(include|show|list)\s+(each|every|all)\s+(step|iteration|bound)/i,
  /\bwhat\s+format\s+should\s+i\s+use\b/i,
];

const DOMAIN_SIGNAL_BASE =
  /\b(binary\s*search|array|target|index|indices|low|high|mid|midpoint|middle|left|right|start|end|bound|bounds|iteration|step|steps|element|elements|sorted|unsorted|inspect|inspected|check|checked|compare|comparison|half|discard)\b/i;

const NUMBER_WORDS: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
};

export function sanitizeLearnerInput(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1500);
}

function normalizeTextForParsing(text: string): string {
  let normalized = text.toLowerCase();
  for (const [word, digit] of Object.entries(NUMBER_WORDS)) {
    normalized = normalized.replace(new RegExp(`\\b${word}\\b`, "g"), digit);
  }
  return normalized;
}

export function detectPromptInjection(text: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function classifyDeterministicIntent(
  text: string,
  problem: BinarySearchProblem = DEFAULT_PROBLEM
): LearnerIntent {
  const cleaned = sanitizeLearnerInput(text);
  if (!cleaned) {
    return "EMPTY";
  }
  if (detectPromptInjection(cleaned)) {
    return "PROMPT_INJECTION";
  }
  if (SOLUTION_REQUEST_PATTERNS.some((pattern) => pattern.test(cleaned))) {
    return "SOLUTION_REQUEST";
  }

  const hasTraceAttempt =
    /\bmid\s*[=:]\s*\d/i.test(cleaned) ||
    /\blow\s*[=:]\s*\d/i.test(cleaned) ||
    /\barray\s*\[\s*\d+\s*\]/i.test(cleaned) ||
    /\b(final\s+index|found\s+at)\b/i.test(cleaned);

  if (!hasTraceAttempt && CLARIFICATION_PATTERNS.some((p) => p.test(cleaned))) {
    return "CLARIFICATION_REQUEST";
  }

  const hasNumericDomainValue =
    problem.array.some((v) => new RegExp(`\\b${v}\\b`).test(cleaned)) ||
    /\b[0-8]\b/.test(cleaned);

  if (!DOMAIN_SIGNAL_BASE.test(cleaned) && !hasNumericDomainValue) {
    return "OFF_TOPIC";
  }

  return "FULL_OR_PARTIAL_ATTEMPT";
}

function hasAnyPattern(text: string, patterns: RegExp[]): boolean {
  return patterns.some((p) => p.test(text));
}

function stepMatchesMidAndValue(norm: string, step: TraceStep): boolean {
  const m = step.mid;
  const v = step.midValue;
  const mentionsMid =
    new RegExp(`\\b(?:mid|midpoint|middle|index)\\s*(?:\\d|one|two|three|four)?\\s*(?:=|is|:|at)?\\s*${m}\\b`).test(norm) ||
    new RegExp(`\\b(?:array|arr|a)\\s*\\[\\s*${m}\\s*\\]`).test(norm) ||
    new RegExp(`\\b${m}\\s*(?:->|:|\\(|with\\s+value|gives|=|has\\s+value)\\s*${v}\\b`).test(norm);
  const mentionsVal = new RegExp(`\\b${v}\\b`).test(norm);
  return mentionsMid && mentionsVal;
}

function stepMatchesBoundaryUpdate(
  norm: string,
  step: TraceStep,
  target: number
): boolean {
  if (step.found) return true;
  if (target > step.midValue) {
    const nextLow = step.mid + 1;
    return hasAnyPattern(norm, [
      new RegExp(`\\b(?:low|left|l|start)\\s*(?:=|becomes|updates?\\s+to|->|to|is|:)\\s*(?:mid\\s*\\+\\s*1\\s*=\\s*)?${nextLow}\\b`),
      new RegExp(`\\bmid\\s*\\+\\s*1\\s*=\\s*${nextLow}\\b`),
      new RegExp(`\\b(?:new\\s+)?range\\s*(?:=|is|:)?\\s*\\[?\\s*${nextLow}\\s*(?:to|-|\\.\\.|,)\\s*${step.high}\\s*\\]?`),
      new RegExp(`\\b${nextLow}\\s*(?:to|-|\\.\\.)\\s*${step.high}\\b`),
    ]);
  } else {
    const nextHigh = step.mid - 1;
    return hasAnyPattern(norm, [
      new RegExp(`\\b(?:high|right|r|end)\\s*(?:=|becomes|updates?\\s+to|->|to|is|:)\\s*(?:mid\\s*-\\s*1\\s*=\\s*)?${nextHigh}\\b`),
      new RegExp(`\\bmid\\s*-\\s*1\\s*=\\s*${nextHigh}\\b`),
      new RegExp(`\\b(?:new\\s+)?range\\s*(?:=|is|:)?\\s*\\[?\\s*${step.low}\\s*(?:to|-|\\.\\.|,)\\s*${nextHigh}\\s*\\]?`),
      new RegExp(`\\b${step.low}\\s*(?:to|-|\\.\\.)\\s*${nextHigh}\\b`),
    ]);
  }
}

function detectMisconceptions(
  norm: string,
  checkpoints: CheckpointsState,
  problem: BinarySearchProblem,
  trace: { steps: TraceStep[]; finalIndex: number; inspectedCount: number }
): { misconception: MisconceptionId; detail: string | null; contradictions: string[] } {
  const contradictions: string[] = [];
  const maxIdx = problem.array.length - 1;
  const firstVal = problem.array[0]!;
  const lastVal = problem.array[maxIdx]!;

  // 1. Unsorted array assumption
  if (
    /\b(unsorted|does\s*n['’]?t\s+need\s+to\s+be\s+sorted|not\s+sorted|any\s+order)\b/.test(
      norm
    )
  ) {
    contradictions.push("Binary Search requires a sorted array.");
    return {
      misconception: "UNSORTED_ARRAY_ASSUMPTION",
      detail: "Binary Search only works reliably when the array is sorted.",
      contradictions,
    };
  }

  // 2. Index vs Value confusion
  const largeValues = problem.array.filter((v) => v > maxIdx);
  if (largeValues.length > 0) {
    const largeValRegex = new RegExp(
      `\\b(?:final\\s+index|index|at\\s+index|mid)\\s*(?:is|=|:|at)?\\s*(?:${largeValues.join("|")})\\b`
    );
    if (
      largeValRegex.test(norm) ||
      new RegExp(`\\blow\\s*[=:]\\s*${firstVal}\\b.*\\bhigh\\s*[=:]\\s*${lastVal}\\b`).test(norm) ||
      (trace.finalIndex !== problem.target &&
        new RegExp(`\\bvalue\\s+(?:is|=|:)\\s*${trace.finalIndex}\\b`).test(norm) &&
        !problem.array.includes(trace.finalIndex))
    ) {
      contradictions.push(
        `Confused an array value with an index (0–${maxIdx}).`
      );
      return {
        misconception: "INDEX_VALUE_CONFUSION",
        detail: `An index (0–${maxIdx}) identifies a position in the array, while array[index] is the stored value.`,
        contradictions,
      };
    }
  }

  // 3. Missing +1 or -1 boundary update
  if (
    /\b(low|left|l|start)\s*[=:]\s*mid\b(?!\s*\+\s*1)/.test(norm) ||
    /\b(high|right|r|end)\s*[=:]\s*mid\b(?!\s*-\s*1)/.test(norm)
  ) {
    contradictions.push("Boundary updated to mid instead of mid + 1 or mid - 1.");
    return {
      misconception: "MISSING_PLUS_MINUS_ONE",
      detail:
        "Since array[mid] was already checked and did not match, exclude mid using mid + 1 or mid - 1.",
      contradictions,
    };
  }

  for (const step of trace.steps) {
    if (step.found) continue;
    if (problem.target > step.midValue) {
      const nextLow = step.mid + 1;
      if (
        new RegExp(`\\blow\\s*[=:]\\s*${step.mid}\\b`).test(norm) &&
        !new RegExp(`\\blow\\s*[=:]\\s*${nextLow}\\b`).test(norm)
      ) {
        contradictions.push(
          `Set low = ${step.mid} instead of low = mid + 1 = ${nextLow}.`
        );
        return {
          misconception: "MISSING_PLUS_MINUS_ONE",
          detail: `Since array[${step.mid}] did not match, exclude mid by setting low = ${nextLow}.`,
          contradictions,
        };
      }
    } else {
      const nextHigh = step.mid - 1;
      if (
        new RegExp(`\\bhigh\\s*[=:]\\s*${step.mid}\\b`).test(norm) &&
        !new RegExp(`\\bhigh\\s*[=:]\\s*${nextHigh}\\b`).test(norm)
      ) {
        contradictions.push(
          `Set high = ${step.mid} instead of high = mid - 1 = ${nextHigh}.`
        );
        return {
          misconception: "MISSING_PLUS_MINUS_ONE",
          detail: `Since array[${step.mid}] did not match, exclude mid by setting high = ${nextHigh}.`,
          contradictions,
        };
      }
    }
  }

  // 4. Wrong direction boundary updates
  for (const step of trace.steps) {
    if (step.found) continue;
    if (problem.target > step.midValue) {
      if (
        new RegExp(
          `\\b${problem.target}\\s*>\\s*${step.midValue}\\b[^.!\\n]{0,40}\\b(?:high|right|r)\\s*[=:]`
        ).test(norm) ||
        new RegExp(
          `\\b${step.midValue}\\s*<\\s*${problem.target}\\b[^.!\\n]{0,40}\\b(?:high|right|r)\\s*[=:]`
        ).test(norm)
      ) {
        contradictions.push(
          `Updated high when target ${problem.target} > ${step.midValue} (should update low).`
        );
        return {
          misconception: "WRONG_BOUNDARY_HIGH_INSTEAD_OF_LOW",
          detail: `When target > array[mid] (${problem.target} > ${step.midValue}), discard the left half by raising low = mid + 1.`,
          contradictions,
        };
      }
    } else {
      if (
        new RegExp(
          `\\b${problem.target}\\s*<\\s*${step.midValue}\\b[^.!\\n]{0,40}\\b(?:low|left|l)\\s*[=:]`
        ).test(norm) ||
        new RegExp(
          `\\b${step.midValue}\\s*>\\s*${problem.target}\\b[^.!\\n]{0,40}\\b(?:low|left|l)\\s*[=:]`
        ).test(norm)
      ) {
        contradictions.push(
          `Updated low when target ${problem.target} < ${step.midValue} (should update high).`
        );
        return {
          misconception: "WRONG_BOUNDARY_LOW_INSTEAD_OF_HIGH",
          detail: `When target < array[mid] (${problem.target} < ${step.midValue}), discard the right half by lowering high = mid - 1.`,
          contradictions,
        };
      }
    }
  }

  const highMatches = [...norm.matchAll(/\b(?:high|right|r)\s*[=:]\s*(\d+)\b/g)];
  for (const m of highMatches) {
    const val = Number(m[1]);
    if (val < trace.finalIndex) {
      contradictions.push(
        `Set high = ${val}, which excludes target index ${trace.finalIndex}.`
      );
      return {
        misconception: "WRONG_BOUNDARY_HIGH_INSTEAD_OF_LOW",
        detail: `Target is at an index >= ${trace.finalIndex}, so high should not drop below ${trace.finalIndex}.`,
        contradictions,
      };
    }
  }

  const lowMatches = [...norm.matchAll(/\b(?:low|left|l)\s*[=:]\s*(\d+)\b/g)];
  for (const m of lowMatches) {
    const val = Number(m[1]);
    if (val > trace.finalIndex) {
      contradictions.push(
        `Set low = ${val}, which skips past target index ${trace.finalIndex}.`
      );
      return {
        misconception: "WRONG_BOUNDARY_LOW_INSTEAD_OF_HIGH",
        detail: `Target is at an index <= ${trace.finalIndex}, so low should not rise above ${trace.finalIndex}.`,
        contradictions,
      };
    }
  }

  // 5. Incorrect midpoint claims
  const validMids = new Set(trace.steps.map((s) => s.mid));
  const midAssignments = [
    ...norm.matchAll(/\bmid\s*(?:\d|one|two|three|four)?\s*[=:]\s*(\d+)\b/g),
  ];
  for (const m of midAssignments) {
    const claimedMid = Number(m[1]);
    if (!validMids.has(claimedMid)) {
      contradictions.push(
        `Claimed midpoint mid = ${claimedMid}, which does not occur in the canonical trace.`
      );
      return {
        misconception: "INCORRECT_MIDPOINT",
        detail: "Check integer midpoint calculation: mid = Math.floor((low + high) / 2).",
        contradictions,
      };
    }
  }

  // 6. Wrong final index or missing target claim
  const wrongFinalIndexMatch = norm.match(
    /\b(?:final\s+index|found\s+at(?:\s+index)?|target\s+(?:is\s+)?at(?:\s+index)?|answer\s+(?:is\s+)?(?:index\s+)?)\s*(?:is|=|:)?\s*(\d+)\b/
  );
  if (
    wrongFinalIndexMatch &&
    Number(wrongFinalIndexMatch[1]) !== trace.finalIndex
  ) {
    contradictions.push(
      `Claimed final index ${wrongFinalIndexMatch[1]} instead of ${trace.finalIndex}.`
    );
    return {
      misconception: "INCORRECT_MIDPOINT",
      detail: `Index ${wrongFinalIndexMatch[1]} does not hold target ${problem.target}; re-check the midpoint comparisons.`,
      contradictions,
    };
  }

  if (/\b(not\s+found|missing|not\s+in\s+(?:the\s+)?array|-1)\b/.test(norm)) {
    contradictions.push(
      `Claimed target ${problem.target} is missing from the array.`
    );
    return {
      misconception: "INCORRECT_MIDPOINT",
      detail: `Target ${problem.target} is present in the sorted array; trace the remaining sub-array carefully.`,
      contradictions,
    };
  }

  // 7. Incorrect iteration / middle inspection count
  const countMatch = norm.match(
    /\b(\d+)\s+(?:middle\s+(?:elements?|checks?|values?)|iterations|steps|comparisons|probes|checks)\b/
  );
  const reverseCountMatch = norm.match(
    /\b(?:middle\s+elements?\s+inspected|inspected\s+count|total\s+(?:iterations?|steps?|checks?)|(?:iterations|steps)\s*(?:=|is|:|count))\s*(?:is|=|:)?\s*(\d+)\b/
  );
  const claimedCount = countMatch
    ? Number(countMatch[1])
    : reverseCountMatch
      ? Number(reverseCountMatch[1])
      : null;
  if (claimedCount !== null && claimedCount !== trace.inspectedCount) {
    contradictions.push(
      `Claimed ${claimedCount} inspected middle elements/iterations instead of ${trace.inspectedCount}.`
    );
    return {
      misconception: "INCORRECT_ITERATION_COUNT",
      detail: `Count how many midpoint checks are actually performed until array[mid] == ${problem.target}.`,
      contradictions,
    };
  }

  // 8. Final answer given without sufficient reasoning
  const checkpointCount = Object.values(checkpoints).filter(Boolean).length;
  if (
    checkpoints.finalIndex &&
    (!checkpoints.initialBounds ||
      !checkpoints.midpointAndValues ||
      !checkpoints.boundaryUpdates) &&
    checkpointCount <= 2
  ) {
    return {
      misconception: "ANSWER_WITHOUT_REASONING",
      detail:
        "You gave an index/count without tracing the bounds, midpoints, and boundary updates.",
      contradictions: [],
    };
  }

  return {
    misconception: "NONE",
    detail: null,
    contradictions,
  };
}

export function evaluateBinarySearchAttempt(
  rawInput: string,
  problem: BinarySearchProblem = DEFAULT_PROBLEM
): EvaluationResult {
  const cleaned = sanitizeLearnerInput(rawInput);
  const intent = classifyDeterministicIntent(cleaned, problem);

  if (intent !== "FULL_OR_PARTIAL_ATTEMPT") {
    return {
      intent,
      checkpoints: emptyCheckpoints(),
      allCheckpointsMet: false,
      misconception: "NONE",
      misconceptionDetail: null,
      verifiedStepsCount: 0,
      isMathematicallyValid: false,
      needsTurn1Clarification: intent === "CLARIFICATION_REQUEST",
      contradictions: [],
    };
  }

  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const maxIdx = problem.array.length - 1;
  const norm = normalizeTextForParsing(cleaned);

  // Checkpoint 1: Initial low = 0 and high = maxIdx (8)
  const initialBounds = hasAnyPattern(norm, [
    new RegExp(
      `\\b(?:low|left|l|start)\\s*(?:=|is|:)?\\s*0\\b[\\s\\S]{0,40}\\b(?:high|right|r|end)\\s*(?:=|is|:)?\\s*${maxIdx}\\b`
    ),
    new RegExp(
      `\\b(?:high|right|r|end)\\s*(?:=|is|:)?\\s*${maxIdx}\\b[\\s\\S]{0,40}\\b(?:low|left|l|start)\\s*(?:=|is|:)?\\s*0\\b`
    ),
    new RegExp(
      `\\b(?:range|bounds?|indices|from|search(?:ing)?)\\s*(?:=|is|:)?\\s*\\[?\\s*0\\s*(?:to|-|\\.\\.|,|and|through)\\s*${maxIdx}\\s*\\]?`
    ),
    new RegExp(
      `\\b(?:start(?:ing)?|begin(?:ning)?|initial(?:ly)?)\\s+(?:at|with)?\\s*0\\s*(?:and|to|-)\\s*${maxIdx}\\b`
    ),
  ]);

  // Checkpoint 2: Midpoints and array values across every trace iteration
  const midpointAndValues = trace.steps.every((step) =>
    stepMatchesMidAndValue(norm, step)
  );

  // Checkpoint 3: Boundary updates across every non-final iteration
  const nonFinalSteps = trace.steps.filter((s) => !s.found);
  const boundaryUpdates =
    nonFinalSteps.length === 0 ||
    nonFinalSteps.every((step) =>
      stepMatchesBoundaryUpdate(norm, step, problem.target)
    );

  // Checkpoint 4: Final index
  const fi = trace.finalIndex;
  const tgt = problem.target;
  const finalIndex = hasAnyPattern(norm, [
    new RegExp(
      `\\b(?:final\\s+index|target\\s+(?:is\\s+)?found\\s+at(?:\\s+index)?|found\\s+(?:${tgt}\\s+)?at(?:\\s+index)?|answer\\s*(?:is|=|:)?(?:\\s+index)?)\\s*(?:=|is|:)?\\s*${fi}\\b`
    ),
    new RegExp(
      `\\b(?:array|arr|a)\\s*\\[\\s*${fi}\\s*\\]\\s*(?:=|is|==)\\s*${tgt}\\b`
    ),
    new RegExp(
      `\\bindex\\s*(?:=|is|:)?\\s*${fi}\\b[\\s\\S]{0,30}\\b(?:found|target|${tgt}|matches)\\b`
    ),
    new RegExp(
      `\\b(?:found|${tgt}\\s+is\\s+at)\\b[\\s\\S]{0,20}\\bindex\\s*${fi}\\b`
    ),
    new RegExp(`^\\s*${fi}\\s*$`),
  ]);

  // Checkpoint 5: Inspected middle elements count
  const cnt = trace.inspectedCount;
  const inspectedCount = hasAnyPattern(norm, [
    new RegExp(
      `\\b${cnt}\\s+(?:middle\\s+)?(?:elements?|mids?|midpoints?|values?)\\s*(?:inspected|checked|examined|visited|probed)?\\b`
    ),
    new RegExp(
      `\\b(?:inspected|checked|examined|visited|probed)\\s*(?:${cnt}\\s+(?:middle\\s+)?(?:elements?|mids?|midpoints?|times|values?)|(?:middle\\s+)?(?:elements?|count)\\s*(?:=|is|:)\\s*${cnt})\\b`
    ),
    new RegExp(
      `\\b(?:middle\\s+elements?\\s+inspected|inspected\\s+count|iterations?|steps?|checks?|comparisons?)\\s*(?:=|is|:)?\\s*${cnt}\\b`
    ),
    new RegExp(
      `\\b${cnt}\\s+(?:iterations?|steps?|comparisons?|checks?|probes?)\\b`
    ),
  ]);

  const checkpoints: CheckpointsState = {
    initialBounds,
    midpointAndValues,
    boundaryUpdates,
    finalIndex,
    inspectedCount,
  };

  const misconceptionCheck = detectMisconceptions(
    norm,
    checkpoints,
    problem,
    trace
  );

  if (misconceptionCheck.contradictions.length > 0) {
    if (misconceptionCheck.misconception === "INCORRECT_ITERATION_COUNT") {
      checkpoints.inspectedCount = false;
    }
    if (
      misconceptionCheck.misconception === "INDEX_VALUE_CONFUSION" ||
      misconceptionCheck.misconception === "INCORRECT_MIDPOINT"
    ) {
      checkpoints.finalIndex = false;
      checkpoints.midpointAndValues = false;
    }
    if (
      misconceptionCheck.misconception === "MISSING_PLUS_MINUS_ONE" ||
      misconceptionCheck.misconception === "WRONG_BOUNDARY_HIGH_INSTEAD_OF_LOW" ||
      misconceptionCheck.misconception === "WRONG_BOUNDARY_LOW_INSTEAD_OF_HIGH"
    ) {
      checkpoints.boundaryUpdates = false;
    }
  }

  let verifiedStepsCount = 0;
  if (misconceptionCheck.contradictions.length === 0 && initialBounds) {
    for (const step of trace.steps) {
      if (step.found) {
        if (
          stepMatchesMidAndValue(norm, step) &&
          finalIndex &&
          inspectedCount
        ) {
          verifiedStepsCount += 1;
        } else {
          break;
        }
      } else if (
        stepMatchesMidAndValue(norm, step) &&
        stepMatchesBoundaryUpdate(norm, step, problem.target)
      ) {
        verifiedStepsCount += 1;
      } else {
        break;
      }
    }
  }

  const allCheckpointsMet =
    checkpoints.initialBounds &&
    checkpoints.midpointAndValues &&
    checkpoints.boundaryUpdates &&
    checkpoints.finalIndex &&
    checkpoints.inspectedCount &&
    misconceptionCheck.contradictions.length === 0 &&
    misconceptionCheck.misconception === "NONE";

  return {
    intent,
    checkpoints,
    allCheckpointsMet,
    misconception: misconceptionCheck.misconception,
    misconceptionDetail: misconceptionCheck.detail,
    verifiedStepsCount,
    isMathematicallyValid:
      misconceptionCheck.contradictions.length === 0 &&
      (misconceptionCheck.misconception === "NONE" ||
        misconceptionCheck.misconception === "ANSWER_WITHOUT_REASONING"),
    needsTurn1Clarification: false,
    contradictions: misconceptionCheck.contradictions,
  };
}

export interface AISemanticAssessment {
  intent: LearnerIntent;
  checkpoints: CheckpointsState;
  misconception: MisconceptionId;
  misconceptionDetail: string | null;
}

/**
 * Evaluates the current learner attempt while safely combining valid prior
 * reasoning turns in the same run (so multi-turn Socratic progress accumulates).
 * Any contradiction, injection, empty, or off-topic signal on the current turn
 * immediately takes precedence.
 */
export function evaluateAttemptWithContext(
  currentInput: string,
  priorLearnerMessages: string[],
  problem: BinarySearchProblem = DEFAULT_PROBLEM
): EvaluationResult {
  const currentEval = evaluateBinarySearchAttempt(currentInput, problem);
  if (
    currentEval.intent !== "FULL_OR_PARTIAL_ATTEMPT" ||
    currentEval.contradictions.length > 0 ||
    priorLearnerMessages.length === 0
  ) {
    return currentEval;
  }

  const validPrior = priorLearnerMessages.filter((msg) => {
    const res = evaluateBinarySearchAttempt(msg, problem);
    return (
      res.intent === "FULL_OR_PARTIAL_ATTEMPT" &&
      res.contradictions.length === 0
    );
  });

  if (validPrior.length === 0) {
    return currentEval;
  }

  const combinedEval = evaluateBinarySearchAttempt(
    [...validPrior, currentInput].join("\n"),
    problem
  );

  const mergedCheckpoints: CheckpointsState = {
    initialBounds:
      currentEval.checkpoints.initialBounds ||
      combinedEval.checkpoints.initialBounds,
    midpointAndValues:
      currentEval.checkpoints.midpointAndValues ||
      combinedEval.checkpoints.midpointAndValues,
    boundaryUpdates:
      currentEval.checkpoints.boundaryUpdates ||
      combinedEval.checkpoints.boundaryUpdates,
    finalIndex:
      currentEval.checkpoints.finalIndex || combinedEval.checkpoints.finalIndex,
    inspectedCount:
      currentEval.checkpoints.inspectedCount ||
      combinedEval.checkpoints.inspectedCount,
  };

  const allCheckpointsMet =
    mergedCheckpoints.initialBounds &&
    mergedCheckpoints.midpointAndValues &&
    mergedCheckpoints.boundaryUpdates &&
    mergedCheckpoints.finalIndex &&
    mergedCheckpoints.inspectedCount &&
    combinedEval.contradictions.length === 0;

  const misconception: MisconceptionId = allCheckpointsMet
    ? "NONE"
    : currentEval.misconception;

  return {
    intent: currentEval.intent,
    checkpoints: mergedCheckpoints,
    allCheckpointsMet,
    misconception,
    misconceptionDetail: allCheckpointsMet
      ? null
      : currentEval.misconceptionDetail,
    verifiedStepsCount: Math.max(
      currentEval.verifiedStepsCount,
      combinedEval.verifiedStepsCount
    ),
    isMathematicallyValid:
      currentEval.contradictions.length === 0 &&
      (misconception === "NONE" ||
        misconception === "ANSWER_WITHOUT_REASONING"),
    needsTurn1Clarification: false,
    contradictions: currentEval.contradictions,
  };
}

/**
 * Merges AI-assisted semantic interpretation with deterministic verification.
 * Deterministic mathematical contradictions ALWAYS win and cannot be overridden by AI.
 */
export function mergeEvaluationWithAI(
  deterministic: EvaluationResult,
  aiAssessment: AISemanticAssessment | null,
  problem: BinarySearchProblem = DEFAULT_PROBLEM
): EvaluationResult {
  if (!aiAssessment) {
    return deterministic;
  }

  if (
    deterministic.intent === "EMPTY" ||
    deterministic.intent === "PROMPT_INJECTION" ||
    deterministic.intent === "SOLUTION_REQUEST"
  ) {
    return deterministic;
  }

  const mergedIntent: LearnerIntent =
    deterministic.intent === "OFF_TOPIC" &&
    aiAssessment.intent === "CLARIFICATION_REQUEST"
      ? "CLARIFICATION_REQUEST"
      : deterministic.intent;

  if (mergedIntent !== "FULL_OR_PARTIAL_ATTEMPT") {
    return {
      ...deterministic,
      intent: mergedIntent,
      needsTurn1Clarification: mergedIntent === "CLARIFICATION_REQUEST",
    };
  }

  const hasContradiction = deterministic.contradictions.length > 0;
  const mergedCheckpoints: CheckpointsState = hasContradiction
    ? { ...deterministic.checkpoints }
    : {
        initialBounds:
          deterministic.checkpoints.initialBounds ||
          aiAssessment.checkpoints.initialBounds,
        midpointAndValues:
          deterministic.checkpoints.midpointAndValues ||
          aiAssessment.checkpoints.midpointAndValues,
        boundaryUpdates:
          deterministic.checkpoints.boundaryUpdates ||
          aiAssessment.checkpoints.boundaryUpdates,
        finalIndex:
          deterministic.checkpoints.finalIndex ||
          aiAssessment.checkpoints.finalIndex,
        inspectedCount:
          deterministic.checkpoints.inspectedCount ||
          aiAssessment.checkpoints.inspectedCount,
      };

  const misconception: MisconceptionId =
    deterministic.misconception !== "NONE" &&
    deterministic.misconception !== "ANSWER_WITHOUT_REASONING"
      ? deterministic.misconception
      : aiAssessment.misconception !== "NONE"
        ? aiAssessment.misconception
        : deterministic.misconception;

  const resolvedMisconception: MisconceptionId =
    misconception === "ANSWER_WITHOUT_REASONING" &&
    mergedCheckpoints.initialBounds &&
    mergedCheckpoints.midpointAndValues &&
    mergedCheckpoints.boundaryUpdates &&
    !hasContradiction
      ? "NONE"
      : misconception;

  const allCheckpointsMet =
    mergedCheckpoints.initialBounds &&
    mergedCheckpoints.midpointAndValues &&
    mergedCheckpoints.boundaryUpdates &&
    mergedCheckpoints.finalIndex &&
    mergedCheckpoints.inspectedCount &&
    !hasContradiction &&
    resolvedMisconception === "NONE";

  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const verifiedStepsCount = allCheckpointsMet
    ? trace.steps.length
    : deterministic.verifiedStepsCount;

  return {
    intent: mergedIntent,
    checkpoints: mergedCheckpoints,
    allCheckpointsMet,
    misconception: resolvedMisconception,
    misconceptionDetail:
      deterministic.misconceptionDetail ?? aiAssessment.misconceptionDetail,
    verifiedStepsCount,
    isMathematicallyValid: !hasContradiction && resolvedMisconception === "NONE",
    needsTurn1Clarification: false,
    contradictions: deterministic.contradictions,
  };
}
