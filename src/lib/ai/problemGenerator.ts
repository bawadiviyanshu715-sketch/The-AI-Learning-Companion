import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { generateObject } from "ai";
import { z } from "zod";
import { DEFAULT_PROBLEM } from "../problem";
import type { AIProviderId, BinarySearchProblem } from "../types";

const GeneratedProblemSchema = z.object({
  array: z.array(z.number().int().min(1).max(99)).length(9),
  target: z.number().int().min(1).max(99),
});

export function isValidBinarySearchProblem(
  candidate: BinarySearchProblem,
  previous?: BinarySearchProblem
): boolean {
  if (!Array.isArray(candidate.array) || candidate.array.length !== 9) {
    return false;
  }
  for (let i = 0; i < candidate.array.length; i += 1) {
    const val = candidate.array[i]!;
    if (!Number.isInteger(val) || val < 1 || val > 99) {
      return false;
    }
    if (i > 0 && val <= candidate.array[i - 1]!) {
      return false;
    }
  }
  const targetIdx = candidate.array.indexOf(candidate.target);
  if (targetIdx === -1 || targetIdx === 4) {
    return false;
  }
  if (
    previous &&
    previous.target === candidate.target &&
    previous.array.every((v, idx) => v === candidate.array[idx])
  ) {
    return false;
  }
  return true;
}

export function generateDeterministicBinarySearchProblem(
  previous?: BinarySearchProblem
): BinarySearchProblem {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const arr: number[] = [];
    let current = 2 + Math.floor(Math.random() * 6);
    for (let i = 0; i < 9; i += 1) {
      arr.push(current);
      current += 3 + Math.floor(Math.random() * 7);
    }
    const candidateIndices = [0, 1, 2, 3, 5, 6, 7, 8];
    const targetIdx =
      candidateIndices[Math.floor(Math.random() * candidateIndices.length)]!;
    const problem: BinarySearchProblem = {
      array: arr,
      target: arr[targetIdx]!,
    };
    if (isValidBinarySearchProblem(problem, previous)) {
      return problem;
    }
  }
  return {
    array: [4, 9, 15, 21, 28, 34, 41, 49, 60],
    target: 21,
  };
}

export async function generateNewBinarySearchProblem(
  previous: BinarySearchProblem = DEFAULT_PROBLEM
): Promise<{ problem: BinarySearchProblem; source: AIProviderId }> {
  const prompt = [
    "Generate a new Binary Search practice problem.",
    "Requirements:",
    "- array: strictly ascending array of exactly 9 distinct integers between 2 and 95.",
    "- target: must be one of the elements in array, at index 0, 1, 2, 3, 5, 6, 7, or 8 (NOT index 4 so it requires multiple steps).",
    `- Do NOT repeat [${previous.array.join(", ")}] with target ${previous.target}.`,
  ].join("\n");

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();

  if (geminiKey) {
    const google = createGoogleGenerativeAI({ apiKey: geminiKey });

    // 1. Primary: Gemini 3.8 Flash
    try {
      const { object } = await generateObject({
        model: google(process.env.GEMINI_MODEL || "gemini-3.8-flash"),
        schema: GeneratedProblemSchema,
        prompt,
        providerOptions: {
          google: { thinkingConfig: { thinkingLevel: "low" } },
        },
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(4000),
      });
      if (isValidBinarySearchProblem(object, previous)) {
        return { problem: object, source: "gemini" };
      }
    } catch {
      // Fall through to Gemini Flash-Lite
    }

    // 2. Backup: Gemini 3.5 Flash-Lite
    try {
      const { object } = await generateObject({
        model: google(process.env.GEMINI_LITE_MODEL || "gemini-3.5-flash-lite"),
        schema: GeneratedProblemSchema,
        prompt,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(4500),
      });
      if (isValidBinarySearchProblem(object, previous)) {
        return { problem: object, source: "gemini-lite" };
      }
    } catch {
      // Fall through to Groq
    }
  }

  if (groqKey) {
    try {
      const groq = createGroq({ apiKey: groqKey });
      const { object } = await generateObject({
        model: groq(process.env.GROQ_MODEL || "qwen/qwen3.8-27b"),
        schema: GeneratedProblemSchema,
        prompt,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(4500),
      });
      if (isValidBinarySearchProblem(object, previous)) {
        return { problem: object, source: "groq" };
      }
    } catch {
      // Fall through to deterministic generator
    }
  }

  return {
    problem: generateDeterministicBinarySearchProblem(previous),
    source: "rule-based",
  };
}
