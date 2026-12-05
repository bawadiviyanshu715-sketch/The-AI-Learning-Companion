import type {
  BinarySearchProblem,
  CheckpointId,
  CheckpointsState,
  TraceStep,
} from "./types";

export const DEFAULT_PROBLEM: BinarySearchProblem = {
  array: [3, 8, 12, 17, 23, 31, 38, 42, 56],
  target: 31,
};

export const PROBLEM_CONFIG = {
  title: "Binary Search Trace Challenge",
  array: [3, 8, 12, 17, 23, 31, 38, 42, 56] as const,
  target: 31,
  length: 9,
  minIndex: 0,
  maxIndex: 8,
  finalIndex: 5,
  inspectedCount: 3,
} as const;

export const CHECKPOINT_META: Array<{
  id: CheckpointId;
  label: string;
  description: string;
}> = [
  {
    id: "initialBounds",
    label: "Initial bounds",
    description: "Starting low = 0 and high = 8",
  },
  {
    id: "midpointAndValues",
    label: "Midpoints & array values",
    description: "Each mid index and array[mid] inspected",
  },
  {
    id: "boundaryUpdates",
    label: "Boundary updates",
    description: "Correctly narrowing low = mid + 1 or high = mid - 1",
  },
  {
    id: "finalIndex",
    label: "Final index",
    description: "Target found at the correct index",
  },
  {
    id: "inspectedCount",
    label: "Inspected middle count",
    description: "Total middle elements checked across iterations",
  },
];

export function emptyCheckpoints(): CheckpointsState {
  return {
    initialBounds: false,
    midpointAndValues: false,
    boundaryUpdates: false,
    finalIndex: false,
    inspectedCount: false,
  };
}

/**
 * Computes the exact canonical Binary Search trace for any sorted array and target.
 */
export function computeBinarySearchTrace(
  array: readonly number[],
  target: number
): { steps: TraceStep[]; finalIndex: number; inspectedCount: number } {
  const steps: TraceStep[] = [];
  let low = 0;
  let high = array.length - 1;
  let stepNum = 0;

  while (low <= high) {
    stepNum += 1;
    const mid = Math.floor((low + high) / 2);
    const midValue = array[mid]!;

    if (midValue === target) {
      steps.push({
        step: stepNum,
        low,
        mid,
        high,
        midValue,
        comparison: `${target} == ${midValue}`,
        updateSummary: `array[${mid}] = ${midValue} matches target ${target}. Target found at index ${mid}.`,
        found: true,
      });
      return {
        steps,
        finalIndex: mid,
        inspectedCount: steps.length,
      };
    }

    if (target > midValue) {
      const nextLow = mid + 1;
      steps.push({
        step: stepNum,
        low,
        mid,
        high,
        midValue,
        comparison: `${target} > ${midValue}`,
        updateSummary: `Target is greater than array[${mid}] = ${midValue}, so update low = mid + 1 = ${nextLow}.`,
        found: false,
      });
      low = nextLow;
    } else {
      const nextHigh = mid - 1;
      steps.push({
        step: stepNum,
        low,
        mid,
        high,
        midValue,
        comparison: `${target} < ${midValue}`,
        updateSummary: `Target is less than array[${mid}] = ${midValue}, so update high = mid - 1 = ${nextHigh}.`,
        found: false,
      });
      high = nextHigh;
    }
  }

  return {
    steps,
    finalIndex: -1,
    inspectedCount: steps.length,
  };
}

/**
 * Canonical worked solution for the default problem (kept server-side until completed).
 */
export const REFERENCE_TRACE: readonly TraceStep[] = computeBinarySearchTrace(
  DEFAULT_PROBLEM.array,
  DEFAULT_PROBLEM.target
).steps;

/**
 * Returns only the trace steps the learner is authorized to see.
 * During an active run, never expose the final step (which reveals the target index).
 */
export function getVisibleTraceSteps(
  revealedTraceSteps: number,
  isCompleted: boolean,
  problem: BinarySearchProblem = DEFAULT_PROBLEM
): TraceStep[] {
  const { steps } = computeBinarySearchTrace(problem.array, problem.target);
  if (isCompleted) {
    return steps;
  }
  const maxActiveSteps = Math.max(0, steps.length - 1);
  const safeCount = Math.max(0, Math.min(maxActiveSteps, revealedTraceSteps));
  return steps.slice(0, safeCount);
}
