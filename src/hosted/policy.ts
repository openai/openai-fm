import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { neon } from "@neondatabase/serverless";

// POSTGRES_URL alone only enables short links in the sample.
export function hostedEnabled() {
  const settings = [process.env.FM_HOSTED, process.env.FM_HOSTED_KEY,
    process.env.FM_DAILY_LIMIT, process.env.FM_WEEKLY_LIMIT, process.env.FM_APPROVED_LIMITS];
  // Blank settings are inert in credential-free builds, never with a sample key.
  return settings.some(Boolean) ||
    (Boolean(process.env.OPENAI_API_KEY) && settings.some(value => value !== undefined));
}

function limit(value?: string) {
  return value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

// Short links and reservations must both work with the same pooled URL.
function pooledDatabase(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
      url.hostname.includes("-pooler.") && url.username && url.password && url.pathname.length > 1;
  } catch {
    return false;
  }
}

export function hostedPolicy(request: Request) {
  const key = process.env.FM_HOSTED_KEY?.trim();
  const database = process.env.POSTGRES_URL?.trim();
  const daily = limit(process.env.FM_DAILY_LIMIT);
  const weekly = limit(process.env.FM_WEEKLY_LIMIT);
  // The hosted deployment must sit behind Vercel's header-rewriting ingress.
  const ip = request.headers.get("x-vercel-forwarded-for");
  if (
    process.env.FM_HOSTED !== "1" || process.env.OPENAI_API_KEY ||
    process.env.VERCEL !== "1" || !ip || !isIP(ip) || ip.includes("%") ||
    !key || !database || !pooledDatabase(database) || !daily || !weekly
  ) return null;

  // Compare the effective values with a separately approved production policy.
  // The same guard runs during the build, health checks and paid requests.
  const approved = process.env.FM_APPROVED_LIMITS;
  if ((process.env.VERCEL_ENV === "production" || approved !== undefined) &&
      approved !== `${daily}/${weekly}`) return null;

  const client = createHash("sha256").update(ip).digest("hex");
  return { client, key, database, daily, weekly };
}

export type Policy = NonNullable<ReturnType<typeof hostedPolicy>>;
type Action = "generation" | "download" | "both";

export function unavailable() {
  return new Response(null, {
    status: 503,
    headers: { "Cache-Control": "no-store", "Retry-After": "30", "X-Demo-Error": "unavailable" },
  });
}

// Use the same UTC window as the reservation, even if the response crosses midnight.
export function retryAfter(action: "generation" | "download", now: Date) {
  const reset = new Date(now);
  reset.setUTCHours(24, 0, 0, 0);
  if (action === "download") reset.setUTCDate(reset.getUTCDate() + (7 - now.getUTCDay()) % 7);
  return String(Math.ceil((reset.getTime() - now.getTime()) / 1000));
}

export async function reserve(policy: Policy, action: Action, signal: AbortSignal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(3000)]);
  try {
    deadline.throwIfAborted();
    const sql = neon(policy.database, {
      fetchOptions: { signal: deadline, cache: "no-store", redirect: "error" },
    });
    // Resolve the same signature as the production preflight, even for NULLs.
    const [row] = await sql`
      SELECT public.fm_reserve(
        ${policy.client}::text, ${action === "download" ? null : policy.daily}::integer,
        ${action === "generation" ? null : policy.weekly}::integer
      ) AS decision, now() AS checked_at
    `;
    deadline.throwIfAborted();
    const decision = row?.decision;
    if (decision === "allowed") return null;
    if (decision === "generation" || decision === "download") {
      return new Response(null, {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "X-Demo-Error": decision,
          "Retry-After": retryAfter(decision, row.checked_at),
        },
      });
    }
  } catch {
    // A lost response might already have committed. Never retry or fail open.
  }
  return unavailable();
}

export function report(started: number, outcome: string) {
  console.info("Hosted demo", { outcome, elapsedMs: Date.now() - started });
}
