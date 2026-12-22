import { NextRequest } from "next/server";
import { sql } from "@vercel/postgres";
import { parseSavedSpeechOptions, parseSpeechOptions } from "@/lib/speechOptions";

export async function POST(req: NextRequest) {
  const options = parseSpeechOptions(await req.json().catch(() => null));
  if (!options) {
    return new Response("Invalid share parameters", { status: 400 });
  }

  // The client can share settings in the URL when storage is unavailable.
  if (!process.env.POSTGRES_URL) return new Response(null, { status: 204 });

  try {
    const { input, prompt, voice } = options;
    const id = crypto.randomUUID();
    await sql`INSERT INTO shares (id, input, prompt, voice) VALUES (${id}, ${input}, ${prompt}, ${voice});`;
    return Response.json({ id });
  } catch (err) {
    console.error("Error storing share params:", err);
    return new Response("Could not create share", { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const hash = new URL(req.url).searchParams.get("hash");
  if (!process.env.POSTGRES_URL || !hash || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(hash)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const { rows } = await sql`SELECT input, prompt, voice FROM shares WHERE id = ${hash};`;
    const options = parseSavedSpeechOptions(rows[0]);
    if (!options) {
      return new Response("Not found", { status: 404 });
    }
    return Response.json(options);
  } catch (err) {
    console.error("Error retrieving share params:", err);
    return new Response("Could not retrieve share", { status: 500 });
  }
}
