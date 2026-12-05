"use client";

import {
  Award,
  CheckCircle2,
  Compass,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { CHECKPOINT_META } from "@/lib/problem";
import type { PublicSessionState, UnderstandingLabel } from "@/lib/types";

interface EndOfRunSummaryProps {
  session: PublicSessionState;
  onStartNewRun: () => Promise<void>;
  isResetting: boolean;
}

function badgeStyle(label: UnderstandingLabel | null): string {
  switch (label) {
    case "Demonstrated Understanding":
      return "border-emerald-300 bg-emerald-50 text-emerald-900";
    case "Developing":
      return "border-blue-300 bg-blue-50 text-blue-900";
    case "Getting Started":
    default:
      return "border-amber-300 bg-amber-50 text-amber-900";
  }
}

export function EndOfRunSummary({
  session,
  onStartNewRun,
  isResetting,
}: EndOfRunSummaryProps) {
  if (session.status !== "COMPLETED" || !session.workedSolution) {
    return null;
  }

  const demonstrated = CHECKPOINT_META.filter(
    (c) => session.checkpoints[c.id]
  );
  const missing = CHECKPOINT_META.filter((c) => !session.checkpoints[c.id]);

  return (
    <section
      aria-labelledby="summary-heading"
      className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Evidence-Based Run Assessment
          </p>
          <h2
            id="summary-heading"
            className="mt-1 text-lg font-bold text-slate-900"
          >
            Learning Summary · Run #{session.runNumber}
          </h2>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${badgeStyle(
            session.understandingLabel
          )}`}
        >
          <Award className="h-4 w-4" aria-hidden="true" />
          {session.understandingLabel}
        </span>
      </div>

      {/* Evidence-based rationale */}
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-800">
        <p className="font-medium">{session.rationale}</p>
      </div>

      {/* Demonstrated vs Missing checkpoints */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Demonstrated ({demonstrated.length})
          </h3>
          {demonstrated.length > 0 ? (
            <ul className="mt-2 space-y-1 text-xs text-emerald-950">
              {demonstrated.map((c) => (
                <li key={c.id}>• {c.label}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-emerald-800/80">
              None verified independently during this run.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
            <XCircle className="h-4 w-4 text-slate-500" aria-hidden="true" />
            Missing ({missing.length})
          </h3>
          {missing.length > 0 ? (
            <ul className="mt-2 space-y-1 text-xs text-slate-700">
              {missing.map((c) => (
                <li key={c.id}>• {c.label}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              All 5 reasoning checkpoints demonstrated.
            </p>
          )}
        </div>
      </div>

      {/* Worked Solution Table */}
      <div className="mt-5">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
          Worked Solution Trace (Final Index: {session.workedSolution.finalIndex} ·
          Middle Elements Inspected: {session.workedSolution.inspectedCount})
        </h3>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <caption className="visually-hidden">
              Binary Search step-by-step worked solution for target {session.problem.target}
            </caption>
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Iteration
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  low
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  high
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  mid
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  array[mid]
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Comparison
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Boundary Update
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white font-mono">
              {session.workedSolution.steps.map((s) => (
                <tr key={s.step}>
                  <th scope="row" className="px-3 py-2 font-semibold text-slate-900">
                    #{s.step}
                  </th>
                  <td className="px-3 py-2">{s.low}</td>
                  <td className="px-3 py-2">{s.high}</td>
                  <td className="px-3 py-2 font-bold text-blue-700">{s.mid}</td>
                  <td className="px-3 py-2 font-bold">{s.midValue}</td>
                  <td className="px-3 py-2">{s.comparison}</td>
                  <td className="px-3 py-2 font-sans text-slate-700">
                    {s.updateSummary}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Personalized Next-Step Recommendation & Start New Run */}
      <div className="mt-4 flex flex-col justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-2 text-xs text-blue-950">
          <Compass className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
          <div>
            <span className="font-bold">Next-Step Recommendation: </span>
            <span>{session.nextStepRecommendation}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onStartNewRun}
          disabled={isResetting}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {isResetting ? "Resetting..." : "Start New Run"}
        </button>
      </div>
    </section>
  );
}
