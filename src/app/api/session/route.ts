import { NextRequest, NextResponse } from "next/server";
import {
  buildSessionCookieOptions,
  encodeSignedSession,
  getAuthoritativeSession,
  persistRunCache,
  SESSION_COOKIE_NAME,
} from "@/lib/session";
import { toPublicSessionState } from "@/lib/tutorEngine";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cookieToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const { state } = getAuthoritativeSession(cookieToken);

  persistRunCache(state);
  const response = NextResponse.json({
    session: toPublicSessionState(state),
  });

  response.cookies.set({
    ...buildSessionCookieOptions(),
    value: encodeSignedSession(state),
  });

  return response;
}
