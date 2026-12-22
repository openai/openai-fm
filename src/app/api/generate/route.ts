import { generateAudio, GenerationError } from "@/lib/generateAudio";
import { MODEL_ACCESS_MESSAGE } from "@/lib/realtime";
import { parseSpeechOptions } from "@/lib/speechOptions";

export const runtime = "nodejs";
export const maxDuration = 65;

// Two 1,000-character strings can expand to 18 KB when URL encoded.
async function readOptions(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 24_000) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const data = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  const options = parseSpeechOptions(Object.fromEntries(data));
  if (
    !options?.input.trim() ||
    options.input !== data.get("input") ||
    options.prompt !== data.get("prompt")
  )
    return null;
  return options;
}

export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return new Response(null, { status: 403 });
  }
  const type = request.headers.get("content-type")?.split(";")[0];
  if (type !== "application/x-www-form-urlencoded") {
    return new Response(null, { status: 415 });
  }
  const options = await readOptions(request).catch(() => null);
  if (!options) {
    return new Response("Invalid generation parameters", { status: 400 });
  }

  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) {
    return new Response("Audio generation is not configured", { status: 503 });
  }

  try {
    const wav = await generateAudio(options, key, request.signal);
    return new Response(wav, {
      headers: {
        "Content-Type": "audio/wav",
        "Content-Disposition": `inline; filename="openai-fm-${options.voice}.wav"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof GenerationError && error.code === "model_not_found") {
      return new Response(MODEL_ACCESS_MESSAGE, {
        status: error.status,
        headers: { "X-Generation-Error": error.code },
      });
    }
    const status = error instanceof GenerationError ? error.status : 502;
    return new Response("Audio generation failed", { status });
  }
}
