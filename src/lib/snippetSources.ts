import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requestLiteral, type Language, type SnippetSources } from "./codeSnippet.ts";
import { REALTIME_MODEL } from "./realtime.ts";

// Keep the examples runnable on their own. Only replace the reference request.
export const sample = {
  voice: "marin",
  input: "Hello from OpenAI FM.",
  prompt: "Speak clearly.",
};

function source(language: Language, file: string) {
  const parts = file.replaceAll("\r\n", "\n").split(requestLiteral(language, sample));
  if (parts.length !== 2 || (language !== "curl" && !file.includes(`"${REALTIME_MODEL}"`))) {
    throw new Error(`The ${language} example is out of sync with the Realtime request`);
  }
  return { before: parts[0], after: parts[1] };
}

const directory = join(process.cwd(), "examples");
export const snippetSources: SnippetSources = {
  py: source("py", readFileSync(join(directory, "speech.py"), "utf8")),
  ts: source("ts", readFileSync(join(directory, "speech.mts"), "utf8")),
  cs: source("cs", readFileSync(join(directory, "speech.cs"), "utf8")),
  java: source("java", readFileSync(join(directory, "Speech.java"), "utf8")),
  go: source("go", readFileSync(join(directory, "speech.go"), "utf8")),
  rb: source("rb", readFileSync(join(directory, "speech.rb"), "utf8")),
  curl: source("curl", readFileSync(join(directory, "speech.sh"), "utf8")),
};
