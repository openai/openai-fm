import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { join } from "node:path";
import { wavHeader } from "../lib/generateAudio.ts";
import { LIBRARY } from "../lib/library.ts";
import { readingEvent, REALTIME_URL, type SpeechOptions } from "../lib/realtime.ts";

type Audio = Uint8Array<ArrayBuffer>;

function digest(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

export function recordingId(options: SpeechOptions) {
  return digest(["wav-v1", REALTIME_URL, readingEvent(options)]);
}

export const presetIds = new Set(Object.values(LIBRARY).map(entry =>
  recordingId({ input: entry.input, prompt: entry.prompt, voice: "marin" })
));

// Only reviewed, deployment-supplied recordings are eligible for shared reuse.
// No request can write a preset or supply a file path.
export async function preset(id: string, signal?: AbortSignal) {
  if (!presetIds.has(id)) return null;
  const timeout = AbortSignal.timeout(1000);
  const deadline = signal ? AbortSignal.any([timeout, signal]) : timeout;
  try {
    const bytes = await fs.readFile(join(process.cwd(), "hosted-presets", `${id}.wav`), {
      signal: deadline,
    });
    deadline.throwIfAborted();
    const length = bytes.length - 44;
    if (length <= 0 || length > 4_000_000 || length % 2 ||
        !bytes.subarray(0, 44).equals(wavHeader(length))) return null;
    return Uint8Array.from(bytes);
  } catch (error) {
    deadline.throwIfAborted();
    // An unavailable filesystem must not convert a free play into paid work.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

// Per-process reuse for the same client and exact reading only. Never share
// in-flight work because either caller can independently abort the provider.
export class RecordingCache {
  private entries = new Map<string, { wav: Audio; expires: number; timer: NodeJS.Timeout }>();
  private bytes = 0;

  private readonly maxBytes: number;
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxBytes = 32 * 1024 * 1024, maxEntries = 64, ttlMs = 15 * 60_000) {
    this.maxBytes = maxBytes;
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  private remove(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.bytes -= entry.wav.byteLength;
    this.entries.delete(key);
  }

  get(client: string, id: string) {
    const key = digest([client, id]);
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expires > Date.now()) return entry.wav;
    this.remove(key);
    return null;
  }

  put(client: string, id: string, wav: Audio) {
    if (!wav.byteLength || wav.byteLength > this.maxBytes) return;
    const key = digest([client, id]);
    this.remove(key);
    const timer = setTimeout(() => {
      if (this.entries.get(key)?.timer === timer) this.remove(key);
    }, this.ttlMs).unref();
    this.entries.set(key, { wav, timer, expires: Date.now() + this.ttlMs });
    this.bytes += wav.byteLength;
    for (const oldest of this.entries.keys()) {
      if (this.bytes <= this.maxBytes && this.entries.size <= this.maxEntries) break;
      this.remove(oldest);
    }
  }
}
