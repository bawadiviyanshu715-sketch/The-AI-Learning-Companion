import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { evaluateAndGenerateTutorResponse } from "@/lib/ai/orchestrator";
import { sanitizeLearnerInput } from "@/lib/binarySearchEvaluator";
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

// Strictly accept ONLY learner message and optional idempotencyKey.
// Any client-supplied counters, labels, or flags are ignored by schema design.
const AttemptRequestSchema = z.object({
  message: z.string().max(2000),
  idempotencyKey: z.string().min(1).max(128).optional(),
});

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

  const parsed = AttemptRequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const initialLookup = getAuthoritativeSession(cookieToken);

  return withRunLock(initialLookup.state.runId, async () => {
    const { state: latestState } = getAuthoritativeSession(cookieToken);
    const idempotencyKey =
      parsed.data.idempotencyKey ?? crypto.randomUUID();

    if (latestState.processedIdempotencyKeys.includes(idempotencyKey)) {
      return NextResponse.json({
        deduplicated: true,
        session: toPublicSessionState(latestState),
      });
    }

    if (latestState.status === "COMPLETED") {
      return NextResponse.json(
        {
          error: "This run is completed and locked. Click Start New Run to begin again.",
          session: toPublicSessionState(latestState),
        },
        { status: 409 }
      );
    }

    const sanitizedText = sanitizeLearnerInput(parsed.data.message);
    const orchestrated = await evaluateAndGenerateTutorResponse({
      learnerInput: sanitizedText,
      session: latestState,
    });

    const transition = reduceTutorSession(latestState, {
      type: "SUBMIT_ATTEMPT",
      payload: {
        idempotencyKey,
        learnerText: sanitizedText,
        evaluation: orchestrated.evaluation,
        tutorReply: orchestrated.tutorReply,
        activeProvider: orchestrated.activeProvider,
        fallbackActive: orchestrated.fallbackActive,
        fallbackReasons: orchestrated.fallbackReasons,
      },
    });

    if (transition.outcome === "REJECTED_COMPLETED") {
      return NextResponse.json(
        {
          error: "This run is already completed.",
          session: toPublicSessionState(transition.state),
        },
        { status: 409 }
      );
    }

    persistRunCache(transition.state);
    const response = NextResponse.json({
      deduplicated: transition.outcome === "DUPLICATE_IDEMPOTENCY",
      session: toPublicSessionState(transition.state),
    });

    response.cookies.set({
      ...buildSessionCookieOptions(),
      value: encodeSignedSession(transition.state),
    });

    return response;
  });
}
