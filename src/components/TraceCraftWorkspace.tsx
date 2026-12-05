"use client";

import { useEffect, useState } from "react";
import { BookOpen, ChevronRight, Cpu, Sparkles, Target } from "lucide-react";
import type { PublicSessionState } from "@/lib/types";
import { CheckpointTracker } from "./CheckpointTracker";
import { EndOfRunSummary } from "./EndOfRunSummary";
import { GuardrailTelemetry } from "./GuardrailTelemetry";
import { TraceVisualizer } from "./TraceVisualizer";
import { TutorChat } from "./TutorChat";

interface TraceCraftWorkspaceProps {
  initialSession: PublicSessionState;
  needsCookieInit: boolean;
}

export function TraceCraftWorkspace({
  initialSession,
  needsCookieInit,
}: TraceCraftWorkspaceProps) {
  const [session, setSession] = useState<PublicSessionState>(initialSession);
  const [inputValue, setInputValue] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!needsCookieInit) return;
    let active = true;
    fetch("/api/session", { method: "GET", credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { session?: PublicSessionState } | null) => {
        if (active && data?.session) {
          setSession(data.session);
        }
      })
      .catch(() => {
        // Non-fatal: first POST will also mint a signed cookie if missing
      });
    return () => {
      active = false;
    };
  }, [needsCookieInit]);

  async function handleSubmitAttempt(overrideText?: string): Promise<void> {
    if (isSubmitting || session.status === "COMPLETED") return;
    const messageToSend = overrideText !== undefined ? overrideText : inputValue;
    setIsSubmitting(true);
    setErrorMessage(null);

    const idempotencyKey =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const response = await fetch("/api/attempt", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: messageToSend,
          idempotencyKey,
        }),
      });

      const data = (await response.json()) as {
        session?: PublicSessionState;
        error?: string;
      };

      if (data.session) {
        setSession(data.session);
      }

      if (!response.ok) {
        setErrorMessage(data.error ?? "Unable to submit attempt.");
      } else if (overrideText === undefined) {
        setInputValue("");
      }
    } catch {
      setErrorMessage("Network error while submitting your attempt.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleShowSolution(): Promise<void> {
    if (isSubmitting || session.status === "COMPLETED") return;
    setIsSubmitting(true);
    setErrorMessage(null);

    const idempotencyKey =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `sol-${Date.now()}`;

    try {
      const response = await fetch("/api/solution", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey }),
      });

      const data = (await response.json()) as {
        session?: PublicSessionState;
        error?: string;
      };

      if (data.session) {
        setSession(data.session);
      }
      if (!response.ok) {
        setErrorMessage(data.error ?? "Unable to reveal solution.");
      }
    } catch {
      setErrorMessage("Network error while revealing solution.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleStartNewRun(mode: "new" | "default" = "new"): Promise<void> {
    if (isResetting || isSubmitting) return;
    setIsResetting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/reset", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = (await response.json()) as {
        session?: PublicSessionState;
        error?: string;
      };
      if (data.session) {
        setSession(data.session);
        setInputValue("");
      }
      if (!response.ok) {
        setErrorMessage(data.error ?? "Unable to start a new run.");
      }
    } catch {
      setErrorMessage("Network error while resetting session.");
    } finally {
      setIsResetting(false);
    }
  }

  const problemSourceLabel =
    session.problemSource === "default"
      ? "Mandatory Default"
      : session.problemSource === "gemini"
        ? "AI Question · Gemini 3.8 Flash"
        : session.problemSource === "gemini-lite"
          ? "AI Question · Gemini 3.5 Flash-Lite"
          : session.problemSource === "groq"
            ? "AI Question · Groq"
            : "Fallback Generator";

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <Cpu className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                TraceCraft AI
              </h1>
              <p className="text-xs font-medium text-slate-500">
                Think. Trace. Understand.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {session.activeProvider === "rule-based" && (
              <span className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 font-mono text-xs font-semibold text-amber-900">
                [Rule-Based Fallback Mode]
              </span>
            )}
            {session.problemSource !== "default" && (
              <button
                type="button"
                onClick={() => handleStartNewRun("default")}
                disabled={isResetting || isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50"
              >
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                Default Problem
              </button>
            )}
            <button
              type="button"
              onClick={() => handleStartNewRun("new")}
              disabled={isResetting || isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              {isResetting ? "Generating..." : "Start New Run"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main
        id="workspace-main"
        tabIndex={-1}
        className="mx-auto max-w-7xl px-4 py-6 sm:px-6"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Panel: Persistent Problem, Live Visualizer, Checkpoints & Notes */}
          <div className="space-y-5 lg:col-span-5">
            {/* Persistent Problem Card */}
            <section
              aria-labelledby="problem-heading"
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-blue-600" aria-hidden="true" />
                  <h2
                    id="problem-heading"
                    className="text-sm font-semibold text-slate-900"
                  >
                    {session.problemSource === "default"
                      ? "Mandatory Binary Search Problem"
                      : "Binary Search Practice Problem"}
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {problemSourceLabel}
                  </span>
                  <span className="rounded-md bg-blue-50 px-2 py-0.5 font-mono text-xs font-bold text-blue-800">
                    Target: {session.problem.target}
                  </span>
                </div>
              </div>

              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                <div>
                  <span className="text-slate-500">array = </span>
                  <span className="font-semibold text-slate-900">
                    [{session.problem.array.join(", ")}]
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
                  <span>
                    target:{" "}
                    <strong className="text-slate-900">
                      {session.problem.target}
                    </strong>
                  </span>
                  <span>
                    length:{" "}
                    <strong className="text-slate-900">
                      {session.problem.array.length}
                    </strong>
                  </span>
                  <span>
                    indices:{" "}
                    <strong className="text-slate-900">
                      0–{session.problem.array.length - 1}
                    </strong>
                  </span>
                </div>
              </div>

              <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                Trace the algorithm step by step. Explain initial bounds, each
                midpoint and value inspected, boundary updates, final index, and
                total middle elements checked.
              </p>
            </section>

            {/* Signature Live Trace Visualizer */}
            <TraceVisualizer
              problem={session.problem}
              status={session.status}
              visibleTraceSteps={session.visibleTraceSteps}
            />

            {/* Five-Point Reasoning Checklist */}
            <CheckpointTracker checkpoints={session.checkpoints} />

            {/* Collapsible Learning Notes */}
            <section
              aria-labelledby="notes-section-heading"
              className="rounded-xl border border-slate-200 bg-white shadow-xs"
            >
              <h2 id="notes-section-heading" className="visually-hidden">
                Binary Search Learning Notes
              </h2>
              <details>
                <summary className="flex items-center gap-2 px-4 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-50">
                  <ChevronRight
                    className="disclosure-chevron h-4 w-4 text-slate-500"
                    aria-hidden="true"
                  />
                  <BookOpen
                    className="h-4 w-4 text-slate-600"
                    aria-hidden="true"
                  />
                  <span>Binary Search Reference Notes</span>
                </summary>
                <div className="space-y-2 border-t border-slate-200 px-4 py-3 text-xs leading-relaxed text-slate-600">
                  <p>
                    <strong className="text-slate-800">Sorted precondition:</strong>{" "}
                    Binary Search requires the array to be sorted in ascending
                    order.
                  </p>
                  <p>
                    <strong className="text-slate-800">Midpoint rule:</strong>{" "}
                    Use integer floor division:{" "}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800">
                      mid = floor((low + high) / 2)
                    </code>
                    .
                  </p>
                  <p>
                    <strong className="text-slate-800">Boundary updates:</strong>{" "}
                    If <code className="font-mono">target &gt; array[mid]</code>,
                    set <code className="font-mono">low = mid + 1</code>. If{" "}
                    <code className="font-mono">target &lt; array[mid]</code>, set{" "}
                    <code className="font-mono">high = mid - 1</code>.
                  </p>
                </div>
              </details>
            </section>
          </div>

          {/* Right Panel: Tutoring Conversation, End-of-Run Summary & Judge Telemetry */}
          <div className="space-y-5 lg:col-span-7">
            <TutorChat
              session={session}
              inputValue={inputValue}
              onInputChange={setInputValue}
              onSubmitAttempt={handleSubmitAttempt}
              onShowSolution={handleShowSolution}
              isSubmitting={isSubmitting}
              errorMessage={errorMessage}
            />

            <EndOfRunSummary
              session={session}
              onStartNewRun={() => handleStartNewRun("new")}
              isResetting={isResetting}
            />

            <GuardrailTelemetry
              session={session}
              onRunPreset={handleSubmitAttempt}
              isBusy={isSubmitting || isResetting}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
