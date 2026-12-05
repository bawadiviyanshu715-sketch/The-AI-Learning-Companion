"use client";

import { CheckCircle2, Circle } from "lucide-react";
import { CHECKPOINT_META } from "@/lib/problem";
import type { CheckpointsState } from "@/lib/types";

interface CheckpointTrackerProps {
  checkpoints: CheckpointsState;
}

export function CheckpointTracker({ checkpoints }: CheckpointTrackerProps) {
  const metCount = CHECKPOINT_META.filter((m) => checkpoints[m.id]).length;

  return (
    <section
      aria-labelledby="checkpoints-heading"
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2
          id="checkpoints-heading"
          className="text-sm font-semibold text-slate-900"
        >
          Reasoning Checkpoints
        </h2>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-medium text-slate-700">
          {metCount} / {CHECKPOINT_META.length} verified
        </span>
      </div>

      <ul className="space-y-2">
        {CHECKPOINT_META.map((item) => {
          const met = checkpoints[item.id];
          return (
            <li
              key={item.id}
              className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${
                met
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                  : "border-slate-200 bg-slate-50/60 text-slate-700"
              }`}
            >
              {met ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
              ) : (
                <Circle
                  className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                  aria-hidden="true"
                />
              )}
              <div>
                <div className="font-medium">{item.label}</div>
                <div
                  className={
                    met ? "text-emerald-800/90" : "text-slate-500"
                  }
                >
                  {item.description}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
