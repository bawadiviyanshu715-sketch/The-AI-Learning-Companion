import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { generateObject } from "ai";
import {
  AIStructuredOutputSchema,
  buildTutorSystemPrompt,
  buildTutorUserPrompt,
  type AIStructuredOutput,
} from "./schemas";
import type { AIProviderId, EvaluationResult, SessionState, TutorActionType } from "../types";

export interface ProviderCallInput {
  learnerInput: string;
  session: SessionState;
  deterministicEval: EvaluationResult;
  plannedAction: TutorActionType;
}

export interface ProviderRunner {
  id: Exclude<AIProviderId, "rule-based">;
  run: (input: ProviderCallInput) => Promise<AIStructuredOutput>;
}

function classifyProviderError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "TimeoutError") {
      return "Timeout exceeded";
    }
    const msg = err.message;
    if (/429|rate\s*limit|quota/i.test(msg)) {
      return "HTTP 429 rate limit / quota exceeded";
    }
    if (/5\d{2}|internal\s*server|service\s*unavailable|overloaded/i.test(msg)) {
      return "HTTP 5xx provider outage";
    }
    if (/api\s*key|unauthorized|401|403/i.test(msg)) {
      return "Authentication / API key error";
    }
    return msg.slice(0, 120);
  }
  return "Unknown provider error";
}

export { classifyProviderError };

export function createGeminiAdapter(
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || "gemini-3.8-flash"
): ProviderRunner {
  return {
    id: "gemini",
    async run(input) {
      if (!apiKey || !apiKey.trim()) {
        throw new Error("Missing GEMINI_API_KEY");
      }
      const google = createGoogleGenerativeAI({ apiKey: apiKey.trim() });
      const { object } = await generateObject({
        model: google(model),
        schema: AIStructuredOutputSchema,
        system: buildTutorSystemPrompt(input.session.problem),
        prompt: buildTutorUserPrompt(input),
        providerOptions: {
          google: {
            thinkingConfig: {
              thinkingLevel: "low",
            },
          },
        },
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(4500),
      });
      return object;
    },
  };
}

export function createGeminiLiteAdapter(
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_LITE_MODEL || "gemini-3.5-flash-lite"
): ProviderRunner {
  return {
    id: "gemini-lite",
    async run(input) {
      if (!apiKey || !apiKey.trim()) {
        throw new Error("Missing GEMINI_API_KEY");
      }
      const google = createGoogleGenerativeAI({ apiKey: apiKey.trim() });
      const { object } = await generateObject({
        model: google(model),
        schema: AIStructuredOutputSchema,
        system: buildTutorSystemPrompt(input.session.problem),
        prompt: buildTutorUserPrompt(input),
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(5500),
      });
      return object;
    },
  };
}

export function createGroqAdapter(
  apiKey = process.env.GROQ_API_KEY,
  model = process.env.GROQ_MODEL || "qwen/qwen3.8-27b"
): ProviderRunner {
  return {
    id: "groq",
    async run(input) {
      if (!apiKey || !apiKey.trim()) {
        throw new Error("Missing GROQ_API_KEY");
      }
      const groq = createGroq({ apiKey: apiKey.trim() });
      const { object } = await generateObject({
        model: groq(model),
        schema: AIStructuredOutputSchema,
        system: buildTutorSystemPrompt(input.session.problem),
        prompt: buildTutorUserPrompt(input),
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(5500),
      });
      return object;
    },
  };
}

export function createOpenRouterAdapter(
  apiKey = process.env.OPENROUTER_API_KEY,
  model = process.env.OPENROUTER_MODEL || "openrouter/free"
): ProviderRunner {
  return {
    id: "openrouter",
    async run(input) {
      if (!apiKey || !apiKey.trim()) {
        throw new Error("Missing OPENROUTER_API_KEY");
      }
      const response = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey.trim()}`,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(6000),
          body: JSON.stringify({
            model,
            temperature: 0.2,
            response_format: { type: "json_object" },
            messages: [
              {
                role: "system",
                content:
                  buildTutorSystemPrompt(input.session.problem) +
                  '\nReturn ONLY valid JSON matching: {"intent":"FULL_OR_PARTIAL_ATTEMPT|CLARIFICATION_REQUEST|OFF_TOPIC","checkpoints":{"initialBounds":bool,"midpointAndValues":bool,"boundaryUpdates":bool,"finalIndex":bool,"inspectedCount":bool},"misconception":"NONE|INDEX_VALUE_CONFUSION|INCORRECT_MIDPOINT|WRONG_BOUNDARY_LOW_INSTEAD_OF_HIGH|WRONG_BOUNDARY_HIGH_INSTEAD_OF_LOW|MISSING_PLUS_MINUS_ONE|UNSORTED_ARRAY_ASSUMPTION|INCORRECT_ITERATION_COUNT|ANSWER_WITHOUT_REASONING","misconceptionDetail":string|null,"tutorReply":string}.',
              },
              {
                role: "user",
                content: buildTutorUserPrompt(input),
              },
            ],
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from OpenRouter`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = data.choices?.[0]?.message?.content;
      if (!rawContent) {
        throw new Error("Empty OpenRouter completion");
      }

      const parsedJson: unknown = JSON.parse(rawContent);
      const validated = AIStructuredOutputSchema.safeParse(parsedJson);
      if (!validated.success) {
        throw new Error("Invalid structured output from OpenRouter");
      }
      return validated.data;
    },
  };
}
