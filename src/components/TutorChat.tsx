"use client";

import { useEffect, useRef } from "react";
import {
  AlertTriangle,
  Bot,
  Eye,
  HelpCircle,
  Send,
  ShieldAlert,
  Sparkles,
  User,
} from "lucide-react";
import type { PublicSessionState, TutorActionType } from "@/lib/types";

interface TutorChatProps {
  session: PublicSessionState;
  inputValue: string;
  onInputChange: (val: string) => void;
  onSubmitAttempt: (text?: string) => Promise<void>;
  onShowSolution: () => Promise<void>;
  isSubmitting: boolean;
  errorMessage: string | null;
}

function actionBadge(actionType?: TutorActionType) {
  switch (actionType) {
    case "SOLVED":
      return (
        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800">
          Verified Complete
        </span>
      );
    case "CLARIFICATION":
      return (
        <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800">
          Neutral Clarification
        </span>
      );
    case "HINT_1":
      return (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
          Hint 1
        </span>
      );
    case "HINT_2":
      return (
        <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[11px] font-semibold text-orange-800">
          Hint 2
        </span>
      );
    case "REDIRECT":
      return (
        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800">
          Guardrail Redirect
        </span>
      );
    case "REVEAL_SOLUTION":
      return (
        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-800">
          Worked Solution
        </span>
      );
    default:
      return null;
  }
}

export function TutorChat({
  session,
  inputValue,
  onInputChange,
  onSubmitAttempt,
  onShowSolution,
  isSubmitting,
  errorMessage,
}: TutorChatProps) {
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const isCompleted = session.status === "COMPLETED";

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [session.messages.length]);

  const clarificationLabel = session.clarificationUsed
    ? "Used (Turn 1)"
    : session.turnsUsed === 0
      ? "Available (Turn 1)"
      : "Unavailable";

  const providerLabel =
    session.activeProvider === "rule-based"
      ? "[Rule-Based Fallback Mode]"
      : session.activeProvider === "gemini"
        ? "Gemini 3.8 Flash"
        : session.activeProvider === "gemini-lite"
          ? "Gemini 3.5 Flash-Lite"
          : session.activeProvider === "groq"
            ? "Groq"
            : "OpenRouter";

  return (
    <section
      aria-labelledby="tutor-panel-heading"
      className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs"
    >
      {/* Status Telemetry Strip */}
      <div className="border-b border-slate-200 bg-slate-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="tutor-panel-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Socratic Reasoning Session
          </h2>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              isCompleted
                ? "bg-slate-900 text-white"
                : "bg-blue-50 text-blue-700 ring-1 ring-blue-600/20"
            }`}
          >
            Run #{session.runNumber} · {isCompleted ? "Completed" : "Active"}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            Turns:{" "}
            <span className="font-mono font-semibold text-slate-900">
              {session.turnsUsed}/{session.maxTurns}
            </span>
          </div>
          <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            Hints:{" "}
            <span className="font-mono font-semibold text-slate-900">
              {session.hintsUsed}/{session.maxHints}
            </span>
          </div>
          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700">
            <HelpCircle className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            Clarification:{" "}
            <span className="font-semibold text-slate-900">
              {clarificationLabel}
            </span>
          </div>
          <div
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-medium ${
              session.activeProvider === "rule-based"
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Provider:{" "}
            <span className="font-mono font-semibold">{providerLabel}</span>
          </div>
        </div>
      </div>

      {/* Conversation Feed */}
      <div
        aria-live="polite"
        aria-label="Tutoring conversation"
        className="max-h-[420px] min-h-[260px] flex-1 space-y-3 overflow-y-auto p-4"
      >
        {session.messages.map((msg) => {
          const isLearner = msg.role === "learner";
          return (
            <div
              key={msg.id}
              className={`flex gap-3 ${isLearner ? "justify-end" : "justify-start"}`}
            >
              {!isLearner && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
                  <Bot className="h-4 w-4" aria-hidden="true" />
                </div>
              )}
              <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  isLearner
                    ? "bg-blue-600 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-800"
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span
                    className={`text-[11px] font-semibold ${
                      isLearner ? "text-blue-100" : "text-slate-500"
                    }`}
                  >
                    {isLearner ? `Learner · Turn ${msg.turnNumber}` : "TraceCraft Tutor"}
                  </span>
                  {!isLearner && actionBadge(msg.actionType)}
                </div>
                <p className="whitespace-pre-wrap break-words">{msg.content}</p>
              </div>
              {isLearner && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <User className="h-4 w-4" aria-hidden="true" />
                </div>
              )}
            </div>
          );
        })}
        <div ref={feedEndRef} />
      </div>

      {/* Input & Controls */}
      <form
        ref={formRef}
        onSubmit={async (e) => {
          e.preventDefault();
          if (isCompleted || isSubmitting) return;
          await onSubmitAttempt();
        }}
        className="border-t border-slate-200 bg-slate-50/50 p-4"
      >
        {errorMessage && (
          <div
            role="alert"
            className="mb-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <label
          htmlFor="learner-attempt-input"
          className="mb-1.5 block text-xs font-semibold text-slate-700"
        >
          {isCompleted
            ? "Session locked — review your summary below or start a new run"
            : "Explain your Binary Search trace (bounds, midpoints & values, updates, final index, inspected count)"}
        </label>

        <textarea
          id="learner-attempt-input"
          rows={3}
          value={inputValue}
          disabled={isCompleted || isSubmitting}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              // IME safety check (isComposing + Safari keyCode 229 fallback)
              if (e.nativeEvent.isComposing || e.keyCode === 229) {
                return;
              }
              if (!isCompleted && !isSubmitting) {
                formRef.current?.requestSubmit();
              }
            }
          }}
          placeholder={
            isCompleted
              ? "Run completed. Click Start New Run for a fresh question."
              : `Example: Start with low = 0, high = ${session.problem.array.length - 1}. mid = 4 -> array[4] = ${session.problem.array[4]}...`
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <ShieldAlert className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Every submission consumes 1 of 3 turns. Press Enter to submit.</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onShowSolution}
              disabled={isCompleted || isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Show Solution
            </button>
            <button
              type="submit"
              disabled={isCompleted || isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              {isSubmitting ? "Evaluating..." : "Submit Attempt"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
