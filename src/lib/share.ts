import { parseSavedSpeechOptions } from "./speechOptions.ts";
import type { LibraryEntry } from "./types.ts";

type Share = Pick<LibraryEntry, "input" | "prompt" | "voice">;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function createShareHash(
  { input, prompt, voice }: Share,
  shortLinksEnabled: boolean
): Promise<string> {
  const params = { input, prompt, voice };
  if (!shortLinksEnabled) return new URLSearchParams(params).toString();

  try {
    const res = await fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout?.(5000),
    });
    if (res.ok && res.status !== 204) {
      const { id } = await res.json();
      if (typeof id === "string" && UUID.test(id)) return id;
    }
  } catch {
    // Short links are optional. The fragment can carry the settings directly.
  }
  return new URLSearchParams(params).toString();
}

export async function loadShare(
  hash: string
): Promise<(Share & { previousVoice?: string }) | null> {
  if (UUID.test(hash)) {
    const res = await fetch(`/api/share?hash=${hash}`);
    if (!res.ok) return null;
    const data = await res.json();
    // Older database links may already have been mapped to the fallback voice.
    return parseSavedSpeechOptions({
      ...data,
      voice: data?.previousVoice ?? data?.voice,
    });
  }

  // Each UTF-16 code unit needs at most nine characters after URL encoding.
  if (!hash.startsWith("input=") || hash.length > 20_000) return null;
  return parseSavedSpeechOptions(Object.fromEntries(new URLSearchParams(hash)));
}
