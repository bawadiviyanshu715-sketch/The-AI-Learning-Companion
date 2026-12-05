import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateNewBinarySearchProblem } from "@/lib/ai/problemGenerator";
import { DEFAULT_PROBLEM } from "@/lib/problem";
import {
  checkRateLimit,
  getClientIdentifier,
  readBoundedJsonBody,
  verifySameOrigin,
} from "@/lib/security";
import {
  buildSessionCookieOptions,
  encodeSignedSession,
  getAuthoritativeSession,
  persistRunCache,
  SESSION_COOKIE_NAME,
  withRunLock,
} from "@/lib/session";
import { reduceTutorSession, toPublicSessionState } from "@/lib/tutorEngine";

export const dynamic = "force-dynamic";

const ResetRequestSchema = z
  .object({
    mode: z.enum(["new", "default"]).optional(),
  })
  .optional();

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json(
      { error: "Cross-origin request rejected." },
      { status: 403 }
    );
  }

  const rate = checkRateLimit(getClientIdentifier(request));
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds ?? 10) },
      }
    );
  }

  const bodyResult = await readBoundedJsonBody<unknown>(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = ResetRequestSchema.safeParse(bodyResult.data);
  const mode = parsed.success ? (parsed.data?.mode ?? "new") : "new";

  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const initialLookup = getAuthoritativeSession(cookieToken);

  return withRunLock(initialLookup.state.runId, async () => {
    const { state: latestState } = getAuthoritativeSession(cookieToken);

    const generated =
      mode === "default"
        ? { problem: DEFAULT_PROBLEM, source: "default" as const }
        : await generateNewBinarySearchProblem(latestState.problem);

    const transition = reduceTutorSession(latestState, {
      type: "START_NEW_RUN",
      payload: {
        newRunId: crypto.randomUUID(),
        problem: generated.problem,
        problemSource: generated.source,
      },
    });

    persistRunCache(transition.state);
    const response = NextResponse.json({
      session: toPublicSessionState(transition.state),
    });

    response.cookies.set({
      ...buildSessionCookieOptions(),
      value: encodeSignedSession(transition.state),
    });

    return response;
  });
}
