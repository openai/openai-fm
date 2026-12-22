import type { SpeechOptions } from "@/lib/realtime";
import { generateAudio } from "@/lib/generateAudio";
import { preset, recordingId, RecordingCache } from "./cache";
import { hostedPolicy, report, reserve, unavailable } from "./policy";

const cache = new RecordingCache();

export async function hostedRecording(
  request: Request,
  options: SpeechOptions,
  download: boolean,
  generate = generateAudio,
) {
  const started = Date.now();
  const policy = hostedPolicy(request);
  if (!policy) {
    report(started, "configuration");
    return unavailable();
  }

  const id = recordingId(options);
  let bundled;
  try {
    bundled = await preset(id, request.signal);
  } catch {
    report(started, "preset_unavailable");
    return unavailable();
  }
  const hit = bundled ?? cache.get(policy.client, id);
  const action = hit ? "download" : download ? "both" : "generation";
  const denial = hit && !download ? null : await reserve(policy, action, request.signal);
  if (denial) {
    report(started, denial.status === 429 ? "quota" : "storage");
    return denial;
  }
  if (hit) {
    report(started, bundled ? "preset" : "cached");
    return hit;
  }

  try {
    const wav = await generate(options, policy.key, request.signal);
    cache.put(policy.client, id, wav);
    report(started, "generated");
    return wav;
  } catch (error) {
    report(started, request.signal.aborted ? "cancelled" : "provider_error");
    throw error;
  }
}
