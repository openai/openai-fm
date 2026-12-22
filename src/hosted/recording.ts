import type { SpeechOptions } from "../lib/realtime.ts";
import { generateAudio } from "../lib/generateAudio.ts";
import { hostedPolicy, reserve, unavailable } from "./policy.ts";

export function report(started: number, outcome: string) {
  console.info("Hosted demo", { outcome, elapsedMs: Date.now() - started });
}

export async function hostedRecording(request: Request, options: SpeechOptions, download: boolean) {
  const started = Date.now();
  const policy = hostedPolicy(request);
  if (!policy) {
    report(started, "configuration");
    return unavailable();
  }

  const denial = await reserve(policy, download ? "both" : "generation", request.signal);
  if (denial) {
    report(started, denial.status === 429 ? "quota" : "storage");
    return denial;
  }
  try {
    const wav = await generateAudio(options, policy.key, request.signal);
    report(started, "generated");
    return wav;
  } catch (error) {
    report(started, request.signal.aborted ? "cancelled" : "provider_error");
    throw error;
  }
}
