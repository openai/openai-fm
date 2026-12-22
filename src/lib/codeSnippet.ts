import { readingEvent, type SpeechOptions } from "./realtime.ts";

export const languages = {
  py: "Python",
  ts: "TypeScript",
  cs: "C# (.NET)",
  java: "Java",
  go: "Go",
  rb: "Ruby",
  curl: "cURL",
} as const;

export type Language = keyof typeof languages;
export type SnippetSources = Record<Language, { before: string; after: string }>;

// Shared text can include terminal controls, including the end-of-paste sequence.
const controls = /[\p{Cc}\p{Bidi_Control}\u2028\u2029\ufeff]/u;

export function requestLiteral(language: Language, options: SpeechOptions) {
  // A shared script can be cut inside a surrogate pair. Replace only lone
  // surrogates, matching the browser's URLSearchParams conversion.
  const { voice } = options;
  const input = options.input.replace(/\p{Surrogate}/gu, "\ufffd");
  const prompt = options.prompt.replace(/\p{Surrogate}/gu, "\ufffd");
  if (language === "curl") {
    return Object.entries({ voice, input, prompt })
      .map(([name, value]) => {
        if (controls.test(value)) {
          return `--data-raw '${new URLSearchParams({ [name]: value })}'`;
        }
        return `--data-urlencode '${name}=${value.replaceAll("'", "'\\''")}'`;
      })
      .join(" \\\n  ");
  }

  const event = readingEvent({ voice, input, prompt });
  // Python and Ruby use the SDK's response.create helper, which adds the envelope.
  const body = language === "py" || language === "rb" ? event.response : event;
  const json = JSON.stringify(body, null, 2).replace(new RegExp(controls, "gu"), (character) => {
    // JSON.stringify already escapes newlines inside strings. Keep its formatting.
    if (character === "\n") return character;
    return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });

  // Go raw strings cannot contain backticks. Java text blocks process escapes.
  if (language === "go") return json.replaceAll("`", "\\u0060");
  if (language === "java") return json.replaceAll("\\", "\\\\");
  return json;
}

export function getCodeSnippet(
  language: Language,
  options: SpeechOptions,
  sources: SnippetSources
) {
  const { before, after } = sources[language];
  return before + requestLiteral(language, options) + after;
}
