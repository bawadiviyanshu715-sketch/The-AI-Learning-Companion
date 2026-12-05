import crypto from "node:crypto";
import zlib from "node:zlib";
import { createInitialSession } from "./tutorEngine";
import type { PublicSessionState, SessionState } from "./types";

export const SESSION_COOKIE_NAME = "tracecraft_session";
const MAX_COOKIE_BYTES = 3800;

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === "production") {
    // Fallback keeps zero-config preview functional while warning operators
    console.warn(
      "[TraceCraft Security] SESSION_SECRET is not configured; set a 32+ char secret in production."
    );
  }
  return "tracecraft-local-dev-signing-secret-v1";
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedPayload)
    .digest("base64url");
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function encodeSignedSession(state: SessionState): string {
  const compactState: SessionState = {
    ...state,
    messages: state.messages.map((m) => ({
      ...m,
      content: m.content.slice(0, 600),
    })),
    events: state.events.slice(-20),
    processedIdempotencyKeys: state.processedIdempotencyKeys.slice(-10),
  };

  const json = JSON.stringify(compactState);
  const compressed = zlib.deflateRawSync(Buffer.from(json, "utf8"));
  const encoded = compressed.toString("base64url");
  const signature = signPayload(encoded);
  const token = `${encoded}.${signature}`;

  if (Buffer.byteLength(token, "utf8") > MAX_COOKIE_BYTES) {
    const trimmedState: SessionState = {
      ...compactState,
      messages: compactState.messages.slice(-6).map((m) => ({
        ...m,
        content: m.content.slice(0, 260),
      })),
      events: compactState.events.slice(-12),
    };
    const recompressed = zlib.deflateRawSync(
      Buffer.from(JSON.stringify(trimmedState), "utf8")
    );
    const reencoded = recompressed.toString("base64url");
    return `${reencoded}.${signPayload(reencoded)}`;
  }

  return token;
}

export function decodeSignedSession(token: string | undefined): SessionState | null {
  if (!token || typeof token !== "string") {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    return null;
  }

  const expectedSig = signPayload(encoded);
  if (!constantTimeEquals(providedSig, expectedSig)) {
    return null;
  }

  try {
    const compressed = Buffer.from(encoded, "base64url");
    const json = zlib.inflateRawSync(compressed).toString("utf8");
    const parsed = JSON.parse(json) as SessionState;
    if (
      !parsed ||
      typeof parsed.runId !== "string" ||
      typeof parsed.turnsUsed !== "number" ||
      typeof parsed.hintsUsed !== "number" ||
      (parsed.status !== "ACTIVE" && parsed.status !== "COMPLETED")
    ) {
      return null;
    }
    if (!parsed.problem || !Array.isArray(parsed.problem.array)) {
      parsed.problem = {
        array: [3, 8, 12, 17, 23, 31, 38, 42, 56],
        target: 31,
      };
      parsed.problemSource = "default";
    }
    return parsed;
  } catch {
    return null;
  }
}

// Per-instance concurrency lock & latest-state cache for atomic turn processing
interface RunCacheEntry {
  state: SessionState;
  lastPublicResponse?: PublicSessionState;
  updatedAt: number;
}

const globalForStore = globalThis as unknown as {
  __tcRunLocks?: Map<string, Promise<void>>;
  __tcRunCache?: Map<string, RunCacheEntry>;
};

const runLocks: Map<string, Promise<void>> =
  (globalForStore.__tcRunLocks ??= new Map<string, Promise<void>>());
const runCache: Map<string, RunCacheEntry> =
  (globalForStore.__tcRunCache ??= new Map<string, RunCacheEntry>());

function pruneRunCache(): void {
  if (runCache.size <= 500) return;
  const now = Date.now();
  for (const [key, entry] of runCache.entries()) {
    if (now - entry.updatedAt > 1000 * 60 * 60) {
      runCache.delete(key);
    }
  }
}

export async function withRunLock<T>(
  runId: string,
  fn: () => Promise<T>
): Promise<T> {
  const prev = runLocks.get(runId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  runLocks.set(runId, prev.then(() => next));

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (runLocks.get(runId) === next) {
      runLocks.delete(runId);
    }
  }
}

export function getAuthoritativeSession(
  cookieToken: string | undefined
): { state: SessionState; isNewOrReset: boolean } {
  const fromCookie = decodeSignedSession(cookieToken);
  if (!fromCookie) {
    const initial = createInitialSession(crypto.randomUUID(), 1);
    return { state: initial, isNewOrReset: true };
  }

  const cached = runCache.get(fromCookie.runId);
  if (cached && cached.state.stateVersion > fromCookie.stateVersion) {
    return { state: cached.state, isNewOrReset: false };
  }

  return { state: fromCookie, isNewOrReset: false };
}

export function persistRunCache(state: SessionState): void {
  pruneRunCache();
  runCache.set(state.runId, {
    state,
    updatedAt: Date.now(),
  });
}

export function buildSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
  };
}
