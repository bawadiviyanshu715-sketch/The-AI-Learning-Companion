"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Eye,
  Lock,
} from "lucide-react";
import type { BinarySearchProblem, RunStatus, TraceStep } from "@/lib/types";

interface TraceVisualizerProps {
  problem: BinarySearchProblem;
  status: RunStatus;
  visibleTraceSteps: TraceStep[];
}

export function TraceVisualizer({
  problem,
  status,
  visibleTraceSteps,
}: TraceVisualizerProps) {
  const isCompleted = status === "COMPLETED";
  const [replayIndex, setReplayIndex] = useState(0);

  useEffect(() => {
    if (!isCompleted) {
      // During active tutoring, always track the latest verified step (never future steps)
      setReplayIndex(Math.max(0, visibleTraceSteps.length - 1));
    } else {
      setReplayIndex(0);
    }
  }, [isCompleted, visibleTraceSteps.length]);

  const activeStep: TraceStep | null =
    visibleTraceSteps.length > 0
      ? visibleTraceSteps[Math.min(replayIndex, visibleTraceSteps.length - 1)] ??
        null
      : null;

  return (
    <section
      aria-labelledby="visualizer-heading"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Crosshair className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <h2
            id="visualizer-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Live Binary Search Trace Visualizer
          </h2>
        </div>

        {isCompleted ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            {visibleTraceSteps.length}-Step Replay Unlocked
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
            <Lock className="h-3 w-3" aria-hidden="true" />
            {activeStep
              ? `Verified Step ${activeStep.step} Active`
              : "Awaiting Your Trace"}
          </span>
        )}
      </div>

      {/* Nine individual array cells */}
      <div
        role="group"
        aria-label="Binary Search array cells"
        className="grid grid-cols-3 gap-2 sm:grid-cols-9"
      >
        {problem.array.map((value, idx) => {
          const inActiveRange =
            activeStep !== null &&
            idx >= activeStep.low &&
            idx <= activeStep.high;
          const isDiscarded = activeStep !== null && !inActiveRange;
          const isLow = activeStep !== null && idx === activeStep.low;
          const isMid = activeStep !== null && idx === activeStep.mid;
          const isHigh = activeStep !== null && idx === activeStep.high;
          const isFoundHere =
            isCompleted && activeStep !== null && activeStep.found && isMid;

          const cellBorderClass = isFoundHere
            ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/30"
            : isMid
              ? "border-blue-600 bg-blue-50 ring-2 ring-blue-500/20"
              : inActiveRange
                ? "border-slate-400 bg-white"
                : isDiscarded
                  ? "border-slate-200 bg-slate-100/80 opacity-45"
                  : "border-slate-200 bg-slate-50/70";

          return (
            <div
              key={idx}
              className={`relative flex flex-col items-center justify-between rounded-lg border px-1.5 py-2.5 transition-all duration-200 ${cellBorderClass}`}
            >
              <span className="font-mono text-[11px] font-medium text-slate-500">
                idx {idx}
              </span>
              <span
                className={`my-1 font-mono text-base font-bold tabular-nums ${
                  isFoundHere
                    ? "text-emerald-800"
                    : isMid
                      ? "text-blue-700"
                      : isDiscarded
                        ? "text-slate-400 line-through"
                        : "text-slate-900"
                }`}
              >
                {value}
              </span>

              {/* Pointer pills */}
              <div className="flex min-h-5 flex-wrap items-center justify-center gap-0.5">
                {isLow && (
                  <span className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[10px] font-bold text-amber-800">
                    L
                  </span>
                )}
                {isMid && (
                  <span
                    className={`rounded px-1 py-0.5 font-mono text-[10px] font-bold ${
                      isFoundHere
                        ? "bg-emerald-600 text-white"
                        : "bg-blue-600 text-white"
                    }`}
                  >
                    M
                  </span>
                )}
                {isHigh && (
                  <span className="rounded bg-violet-100 px-1 py-0.5 font-mono text-[10px] font-bold text-violet-800">
                    H
                  </span>
                )}
                {!isLow && !isMid && !isHigh && (
                  <span className="text-[10px] text-transparent" aria-hidden="true">
                    ·
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pointer Legend & Step Details */}
      <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
        {activeStep ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 font-mono text-slate-800">
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                  low = {activeStep.low}
                </span>
                <span className="rounded bg-blue-100 px-1.5 py-0.5 font-semibold text-blue-900">
                  mid = {activeStep.mid} (val {activeStep.midValue})
                </span>
                <span className="rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-900">
                  high = {activeStep.high}
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono font-semibold ${
                  activeStep.found
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-200 text-slate-800"
                }`}
              >
                {activeStep.found && (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {activeStep.comparison}
              </span>
            </div>
            <p className="text-slate-700">{activeStep.updateSummary}</p>
          </div>
        ) : (
          <p className="text-slate-600">
            Pointers (<span className="font-mono font-semibold">L</span>,{" "}
            <span className="font-mono font-semibold">M</span>,{" "}
            <span className="font-mono font-semibold">H</span>) stay hidden until
            you demonstrate each iteration in your reasoning. Target{" "}
            <span className="font-mono font-semibold">{problem.target}</span> will never be
            highlighted prematurely.
          </p>
        )}
      </div>

      {/* 3-Step Interactive Replay Controls (Unlocked on completion) */}
      {isCompleted && visibleTraceSteps.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="text-xs font-medium text-slate-700">
            Interactive Replay:{" "}
            <span className="font-mono font-semibold text-slate-900">
              Step {replayIndex + 1} of {visibleTraceSteps.length}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReplayIndex((i) => Math.max(0, i - 1))}
              disabled={replayIndex === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>
            <button
              type="button"
              onClick={() =>
                setReplayIndex((i) =>
                  Math.min(visibleTraceSteps.length - 1, i + 1)
                )
              }
              disabled={replayIndex >= visibleTraceSteps.length - 1}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
