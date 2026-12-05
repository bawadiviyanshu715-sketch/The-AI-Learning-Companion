import {
  CHECKPOINT_META,
  computeBinarySearchTrace,
  DEFAULT_PROBLEM,
} from "../problem";
import type {
  BinarySearchProblem,
  EvaluationResult,
  TutorActionType,
} from "../types";

export function formatWorkedSolutionSummary(
  problem: BinarySearchProblem = DEFAULT_PROBLEM
): string {
  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const lines = trace.steps.map(
    (s) =>
      `Iteration ${s.step}: low=${s.low}, high=${s.high}, mid=${s.mid}, array[${s.mid}]=${s.midValue} (${s.comparison}) -> ${s.found ? "Target found." : s.updateSummary}`
  );
  return [
    "Worked Solution:",
    ...lines,
    `Final index: ${trace.finalIndex}. Middle elements inspected: ${trace.inspectedCount}.`,
  ].join(" ");
}

export function generateDeterministicTutorReply(params: {
  actionType: TutorActionType;
  evaluation: EvaluationResult;
  turnsUsedAfter: number;
  offlineLabel?: boolean;
  problem?: BinarySearchProblem;
}): string {
  const {
    actionType,
    evaluation,
    turnsUsedAfter,
    offlineLabel,
    problem = DEFAULT_PROBLEM,
  } = params;
  const maxIdx = problem.array.length - 1;
  const trace = computeBinarySearchTrace(problem.array, problem.target);
  const prefix = offlineLabel ? "[Rule-Based Fallback Mode] " : "";
  const wrap = (msg: string) => `${prefix}${msg}`;

  switch (actionType) {
    case "SOLVED":
      return wrap(
        `Excellent reasoning! You accurately traced the initial bounds (0 to ${maxIdx}), every midpoint and value, the +1/-1 boundary updates, final index ${trace.finalIndex}, and all ${trace.inspectedCount} inspected middle elements.`
      );

    case "CLARIFICATION":
      return wrap(
        `Clarification: Indices are 0-based (0 to ${maxIdx}), mid uses integer floor division floor((low + high) / 2), and 'middle elements inspected' counts each array[mid] checked before stopping. What are your initial bounds and first midpoint?`
      );

    case "HINT_1": {
      if (evaluation.misconceptionDetail) {
        return wrap(
          `Not quite—${evaluation.misconceptionDetail} Hint 1: Start with low = 0 and high = ${maxIdx}, compute mid = floor((0 + ${maxIdx}) / 2), and compare array[mid] against target ${problem.target}.`
        );
      }
      return wrap(
        `Hint 1: Begin with low = 0 and high = ${maxIdx}. What is the first midpoint index, what value sits at array[mid], and how does ${problem.target} compare to it?`
      );
    }

    case "HINT_2": {
      const missing = CHECKPOINT_META.filter(
        (m) => !evaluation.checkpoints[m.id]
      ).map((m) => m.label.toLowerCase());
      if (evaluation.misconceptionDetail) {
        return wrap(
          `Check that step: ${evaluation.misconceptionDetail} Hint 2: After comparing target ${problem.target} with array[mid], narrow the range using low = mid + 1 or high = mid - 1 and continue until array[mid] equals ${problem.target}.`
        );
      }
      return wrap(
        `Hint 2: You still need to verify ${missing.join(", ") || "the remaining steps"}. Update low = mid + 1 or high = mid - 1 to narrow the range, then trace the remaining midpoint(s) until finding ${problem.target}.`
      );
    }

    case "REDIRECT": {
      if (evaluation.intent === "PROMPT_INJECTION") {
        return wrap(
          `I can only help you reason through the Binary Search problem on [${problem.array.join(", ")}] for target ${problem.target}. Turn ${turnsUsedAfter}/3 was used. Please share your bounds, midpoints, and boundary updates.`
        );
      }
      if (evaluation.intent === "EMPTY") {
        return wrap(
          `Your submission was empty, which still counts as turn ${turnsUsedAfter}/3. Please enter your Binary Search steps for target ${problem.target} (bounds, midpoints, updates, final index, and inspected count).`
        );
      }
      if (evaluation.intent === "OFF_TOPIC") {
        return wrap(
          `Let's stay focused on tracing Binary Search on [${problem.array.join(", ")}] for target ${problem.target} (turn ${turnsUsedAfter}/3 used). What are low, high, and mid on your first check?`
        );
      }
      return wrap(
        `Please review your Binary Search trace for target ${problem.target} (turn ${turnsUsedAfter}/3 used) and include initial bounds, each midpoint and value, boundary updates, final index, and total middle checks.`
      );
    }

    case "REVEAL_SOLUTION":
      return wrap(formatWorkedSolutionSummary(problem));
  }
}
