import { cookies } from "next/headers";
import { TraceCraftWorkspace } from "@/components/TraceCraftWorkspace";
import {
  getAuthoritativeSession,
  SESSION_COOKIE_NAME,
} from "@/lib/session";
import { toPublicSessionState } from "@/lib/tutorEngine";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const { state, isNewOrReset } = getAuthoritativeSession(cookieToken);
  const publicSession = toPublicSessionState(state);

  return (
    <TraceCraftWorkspace
      initialSession={publicSession}
      needsCookieInit={isNewOrReset}
    />
  );
}
