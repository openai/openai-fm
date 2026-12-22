import { hostedEnabled, unavailable } from "../../../hosted/policy.ts";
import { hostedRecording } from "../../../hosted/recording.ts";
import { sameOrigin } from "../../../hosted/request.ts";
import { generateAudio, GenerationError } from "../../../lib/generateAudio.ts";
import { MODEL_ACCESS_MESSAGE } from "../../../lib/realtime.ts";
import { parseSpeechOptions } from "../../../lib/speechOptions.ts";
import { readSpeechBody } from "../readSpeechBody.ts";

export const runtime = "nodejs";
export const maxDuration = 70;

async function readOptions(request: Request) {
  const body = await readSpeechBody(request);
  if (!body) return null;
  const data = new URLSearchParams(body);
  const options = parseSpeechOptions(Object.fromEntries(data));
  if (
    !options?.input.trim() ||
    options.input !== data.get("input") ||
    options.prompt !== data.get("prompt")
  )
    return null;
  return { options, download: data.get("intent") === "download" };
}

export async function POST(request: Request) {
  const hosted = hostedEnabled();
  const started = Date.now();
  if (!sameOrigin(request, hosted)) {
    return new Response(null, { status: 403 });
  }
  const type = request.headers.get("content-type")?.split(";")[0];
  if (type !== "application/x-www-form-urlencoded") {
    return new Response(null, { status: 415 });
  }
  const parsed = await readOptions(request).catch(() => null);
  if (!parsed) {
    return new Response("Invalid generation parameters", { status: 400 });
  }

  // Leave time for a preset read (1s), reservation (3s) and generation (60s).
  if (hosted && Date.now() - started > 5000) return unavailable();

  const { options, download } = parsed;
  const key = process.env.OPENAI_API_KEY?.trim() ?? "";
  if (!hosted && !key) {
    return new Response("Audio generation is not configured", { status: 503 });
  }

  try {
    const wav = hosted
      ? await hostedRecording(request, options, download)
      : await generateAudio(options, key, request.signal);
    if (wav instanceof Response) return wav;
    return new Response(wav, {
      headers: {
        "Content-Type": "audio/wav",
        "Content-Disposition": `inline; filename="openai-fm-${options.voice}.wav"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (hosted && error instanceof GenerationError && (error.code || error.status === 503)) {
      return unavailable();
    }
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
