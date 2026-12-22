import { hostedEnabled, hostedPolicy, reserve, unavailable } from "../../../hosted/policy.ts";
import { report } from "../../../hosted/recording.ts";
import { sameOrigin } from "../../../hosted/request.ts";

// Authorize a UI export when Play already requested the recording.
export async function POST(request: Request) {
  if (!hostedEnabled()) return new Response(null, { status: 404 });
  if (!sameOrigin(request)) return new Response(null, { status: 403 });

  const started = Date.now();
  const policy = hostedPolicy(request);
  if (!policy) return unavailable();
  const denial = await reserve(policy, "download", request.signal);
  report(started, !denial ? "download" : denial.status === 429 ? "quota" : "storage");
  return denial ?? new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
