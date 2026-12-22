import { MAX_INPUT_LENGTH, MAX_PROMPT_LENGTH, VOICES } from "./library";

// Check both incoming submissions and records saved by previous app versions.
export function parseSpeechOptions(value: unknown) {
  if (
    !value ||
    typeof value !== "object" ||
    !("input" in value) ||
    !("prompt" in value) ||
    !("voice" in value)
  ) {
    return null;
  }
  const { input, prompt, voice } = value;
  if (
    typeof input !== "string" ||
    typeof prompt !== "string" ||
    typeof voice !== "string" ||
    !VOICES.includes(voice)
  ) {
    return null;
  }

  return {
    input: input.slice(0, MAX_INPUT_LENGTH),
    prompt: prompt.slice(0, MAX_PROMPT_LENGTH),
    voice,
  };
}
