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

export function requestLiteral(language: Language, options: SpeechOptions) {
  if (language === "curl") {
    // Quote the entire name=value argument so pasted scripts stay literal in sh.
    const { voice, input, prompt } = options;
    return Object.entries({ voice, input, prompt })
      .map(([name, value]) => `--data-urlencode '${name}=${value.replaceAll("'", "'\\''")}'`)
      .join(" \\\n  ");
  }

  const event = readingEvent(options);
  // Python and Ruby use the SDK's response.create helper, which adds the envelope.
  const body = language === "py" || language === "rb" ? event.response : event;
  const json = JSON.stringify(body, null, 2)
    .replaceAll("\u0085", "\\u0085")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029")
    .replaceAll("\ufeff", "\\ufeff");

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
