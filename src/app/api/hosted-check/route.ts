import { createHash } from "node:crypto";
import { preset, recordingId } from "../../../hosted/cache.ts";
import { hostedEnabled, hostedPolicy } from "../../../hosted/policy.ts";
import { DEFAULT_LIBRARY } from "../../../lib/library.ts";

// Read a single known recording with no generation or quota fallback.
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!hostedEnabled()) return new Response(null, { status: 404, headers });
  const revision = process.env.VERCEL_GIT_COMMIT_SHA;
  if (!revision || !/^[0-9a-f]{40}$/.test(revision) || !hostedPolicy(request)) {
    return new Response(null, { status: 503, headers });
  }
  const id = recordingId({ ...DEFAULT_LIBRARY, voice: "marin" });
  const wav = await preset(id, request.signal).catch(() => null);
  if (!wav) return new Response(null, { status: 503, headers });
  const sha256 = createHash("sha256").update(wav).digest("hex");
  return Response.json({ revision, id, sha256 }, { headers });
}
