import { neon } from "@neondatabase/serverless";
import { hostedEnabled } from "../../../hosted/policy.ts";
import { sameOrigin } from "../../../hosted/request.ts";
import { parseSavedSpeechOptions, parseSpeechOptions } from "../../../lib/speechOptions.ts";
import { readSpeechBody } from "../readSpeechBody.ts";

export async function POST(req: Request) {
  if (hostedEnabled()) {
    if (!sameOrigin(req)) return new Response(null, { status: 403 });
    if (req.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return new Response(null, { status: 415 });
    }
  }
  const data = await readSpeechBody(req)
    .then((body) => body && JSON.parse(body))
    .catch(() => null);
  const options = parseSpeechOptions(data);
  if (!options) {
    return new Response("Invalid share parameters", { status: 400 });
  }

  // The client can share settings in the URL when storage is unavailable.
  if (!process.env.POSTGRES_URL) return new Response(null, { status: 204 });

  try {
    const sql = neon(process.env.POSTGRES_URL);
    const { input, prompt, voice } = options;
    const id = crypto.randomUUID();
    await sql`INSERT INTO shares (id, input, prompt, voice) VALUES (${id}, ${input}, ${prompt}, ${voice});`;
    return Response.json({ id });
  } catch {
    return new Response("Could not create share", { status: 500 });
  }
}

export async function GET(req: Request) {
  const hash = new URL(req.url).searchParams.get("hash");
  if (!process.env.POSTGRES_URL || !hash || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(hash)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const sql = neon(process.env.POSTGRES_URL);
    const [row] = await sql`SELECT input, prompt, voice FROM shares WHERE id = ${hash};`;
    const options = parseSavedSpeechOptions(row);
    if (!options) {
      return new Response("Not found", { status: 404 });
    }
    return Response.json(options);
  } catch {
    return new Response("Could not retrieve share", { status: 500 });
  }
}
