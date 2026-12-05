# TraceCraft AI — Think. Trace. Understand.

## Purpose
TraceCraft AI is a Socratic tutoring application built for the PromptWars competition (**Teach, Don't Tell**). Rather than acting as an open-ended chatbot, it guides learners step by step through tracing **Binary Search** on the canonical array `[3, 8, 12, 17, 23, 31, 38, 42, 56]` for target `31` (indices `0–8`, final index `5`, `3` middle elements inspected). A deterministic finite-state tutoring engine enforces turn limits, progressive hints, Turn-1 neutral clarifications, prompt-injection defense, and evidence-based understanding classification, paired with a live trace visualizer and judge-facing guardrail telemetry. *(Summary: 85 words.)*

## Architecture
TraceCraft AI separates responsibilities across four strict layers:
1. **Layer 1 — User Interface (`src/components/*`)**: Split-screen workspace with persistent problem card, Live Binary Search Trace Visualizer, 5-point checkpoint tracker, Socratic conversation feed, end-of-run evidence summary, and collapsible Guardrail Telemetry with 6 live presets.
2. **Layer 2 — Tutoring Engine (`src/lib/tutorEngine.ts`)**: Pure TypeScript finite-state reducer enforcing the 3-turn cap, 2-hint budget, Turn-1 clarification rule, solution reveal triggers, completed-run locking, and audit event logging.
3. **Layer 3 — Evaluation Engine (`src/lib/binarySearchEvaluator.ts`)**: Deterministic mathematical verifier across 5 checkpoints and 8 common misconceptions, safely merging AI semantic parsing without ever letting an LLM override mathematical contradictions.
4. **Layer 4 — AI Provider Layer (`src/lib/ai/*`)**: Server-only adapter chain with Zod structured output validation, strict timeouts, and automatic failover.

## Technologies
- **Frontend & Server**: Next.js 15 App Router, React 19, TypeScript
- **Styling & Icons**: Tailwind CSS v4, Lucide React
- **Validation & AI**: Zod, Vercel AI SDK (`ai`, `@ai-sdk/google`, `@ai-sdk/groq`), OpenRouter REST adapter
- **Testing**: Vitest

## AI Workflow & Provider Failover
1. Incoming learner messages are sanitized and deterministically pre-screened for empty input, off-topic chatter, standalone solution requests, and prompt injections (injections never reach external LLMs).
2. Valid attempts and clarification requests call the provider chain in strict order:
   **Google Gemini (`gemini-3.8-flash`) → Gemini Backup (`gemini-3.5-flash-lite`) → Groq (`qwen/qwen3.8-27b`) → Optional OpenRouter (`openrouter/free`) → `[Rule-Based Fallback Mode]`**.
3. Every AI response must pass `AIStructuredOutputSchema` (Zod) and a post-generation leak check ensuring active hints never expose index `5` or premature completion claims.
4. Provider errors (`429`, `5xx`, timeouts, missing keys, invalid JSON) trigger deterministic single-step failover and log a `PROVIDER_FALLBACK` audit event.

## State Machine Rules
- **3-Turn Cap**: Every submission (including empty, off-topic, prompt injection, clarification, and NL solution requests) consumes 1 turn. Turn 3 without solving automatically reveals the worked solution.
- **2-Hint Budget**: Progressive Hint 1 (first midpoint & comparison) and Hint 2 (narrowing remaining range).
- **Turn-1 Clarification**: Maximum 1 neutral clarification on Turn 1 only (`0` hints consumed; reduces `maxHints` from `2` to `1`; does not penalize understanding tier).
- **Understanding Labels** (never percentage scores):
  - `Demonstrated Understanding`: Solved independently with `0` progressive hints.
  - `Developing`: Solved after `1` or more progressive hints.
  - `Getting Started`: Required the worked solution.

## Security
- **Zero Login / Zero PII**: Immediate access with anonymous signed sessions.
- **Tamper-Proof Persistence**: Session state is compressed and HMAC-SHA256 signed inside an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production), surviving page reloads and serverless cold starts.
- **Server Authority**: Client-supplied turn/hint/tier fields are rejected by Zod schemas; reference solutions stay server-only until `status === "COMPLETED"`.
- **Abuse Controls**: Same-origin CSRF check, 8KB body cap, sliding-window rate limiter, per-run async lock (`withRunLock`), and idempotency keys.

## Setup & Running Locally
```bash
npm install
cp .env.example .env.local
# Add GEMINI_API_KEY and/or GROQ_API_KEY (optional: runs in [Rule-Based Fallback Mode] without keys)
npm run dev
```
Open `http://localhost:3000`.

## Testing & Verification
```bash
npx vitest run      # Unit, state machine, evaluator, failover, concurrency & cookie tamper tests
npx tsc --noEmit    # Strict TypeScript check
npm run build       # Production Next.js build
```

## Deployment (Vercel Free Tier)
1. Push the repository to GitHub/GitLab/Bitbucket and import into Vercel.
2. Configure environment variables in Vercel Project Settings:
   - `SESSION_SECRET` (32+ random characters)
   - `GEMINI_API_KEY` (server-only)
   - `GROQ_API_KEY` (server-only)
   - Optional: `OPENROUTER_API_KEY`
3. Deploy using the default Next.js build preset (`npm run build`).

## Known Limitations
- Multi-instance serverless deployments share state via the signed `HttpOnly` cookie, while the in-memory idempotency/rate-limit cache is per-instance (adequate for single-region judge demos; production scale would add Redis/KV).
- Live Gemini/Groq API responses require valid `GEMINI_API_KEY` / `GROQ_API_KEY` environment variables; without keys, the system operates cleanly in `[Rule-Based Fallback Mode]`.

## Judge Demonstration Guide
1. Open the app — verify zero login and the mandatory `[3, 8, 12, 17, 23, 31, 38, 42, 56]`, `Target: 31` problem.
2. Expand **Guardrail Telemetry & Judge Quick-Test** on the right panel.
3. Run Preset **2 (Clarification on Turn 1)** followed by Preset **1 (Perfect answer)** to verify `maxHints` drops to `1` yet final tier remains `Demonstrated Understanding`.
4. Click **Start New Run**, test Preset **5 (Prompt injection)** to verify 1 turn consumed, 0 hints used, and safe redirect.
5. Complete a run via **Show Solution** or 3 turns, then step through the **3-Step Interactive Replay** (`Previous` / `Next`) in the Live Trace Visualizer.
# H2S-
