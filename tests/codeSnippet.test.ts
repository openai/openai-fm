import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { getCodeSnippet, languages, type Language } from "../src/lib/codeSnippet.ts";
import { sample, snippetSources } from "../src/lib/snippetSources.ts";
import { readingEvent } from "../src/lib/realtime.ts";
import { LIBRARY, VOICES } from "../src/lib/library.ts";
import { parseSavedSpeechOptions } from "../src/lib/speechOptions.ts";

const files: Record<Language, string> = {
  py: "speech.py", ts: "speech.mts", cs: "speech.cs",
  java: "Speech.java", go: "speech.go", rb: "speech.rb", curl: "speech.sh",
};

test("the picker reproduces the runnable source files byte for byte", () => {
  assert.deepEqual(Object.keys(languages), Object.keys(files));
  for (const language of Object.keys(files) as Language[]) {
    const filename = files[language];
    const source = readFileSync(new URL(`../examples/${filename}`, import.meta.url), "utf8")
      .replaceAll("\r\n", "\n");
    assert.equal(getCodeSnippet(language, sample, snippetSources), source);
    assert.doesNotMatch(source, /Authorization|wss:\/\//);
  }
});

for (const language of Object.keys(languages) as Language[]) {
  if (language === "curl") continue;
  test(`${language} preserves the server request for presets and literal text`, () => {
    const { before, after } = snippetSources[language];
    const params = language === "py" || language === "rb";
    for (const options of [
      ...Object.values(LIBRARY),
      {
        voice: 'alloy" + injected() + "',
        input: "It's a test: $(printf injected) 'quoted'\nC:\\audio\\test 🎙️",
        prompt: `Use \`quotes\`, """ and \${literal} #{literal} $&.\nJSON\nEnd with "\u2028\ufeff`,
      },
      { voice: "a\\b\nc", input: "Hello?", prompt: "" },
      { voice: "marin", input: "a\0b\u001b[201~", prompt: "A\u009b\u202eB" },
    ]) {
      const event = readingEvent(options);
      const code = getCodeSnippet(language, options, snippetSources);
      assert.ok(code.startsWith(before) && code.endsWith(after));
      let literal = code.slice(before.length, code.length - after.length);
      assert.doesNotMatch(literal.replaceAll("\n", ""), /[\p{Cc}\p{Bidi_Control}]/u);
      if (language === "java") literal = literal.replaceAll("\\\\", "\\");
      if (language === "go") assert.ok(!literal.includes("`"));
      if (language === "rb") assert.doesNotMatch(literal, /^JSON$/m);
      if (language === "cs" || language === "java") assert.ok(!literal.includes('"""'));
      assert.deepEqual(JSON.parse(literal), params ? event.response : event);
    }
  });
}

test("an emoji split at a shared text limit matches the browser's form submission", () => {
  const text = `${"a".repeat(999)}🎙`;
  const options = parseSavedSpeechOptions({ voice: "marin", input: text, prompt: text });
  assert.ok(options);
  const { voice, input, prompt } = options;
  const form = new URLSearchParams({ voice, input, prompt });
  const submitted = { voice, input: form.get("input") ?? "", prompt: form.get("prompt") ?? "" };
  for (const language of Object.keys(languages) as Language[]) {
    assert.equal(
      getCodeSnippet(language, options, snippetSources),
      getCodeSnippet(language, submitted, snippetSources)
    );
  }
});

test("all presets fit the generation controls and use Realtime voices", () => {
  for (const { input, prompt, voice } of Object.values(LIBRARY)) {
    assert.ok(VOICES.includes(voice), voice);
    assert.ok(input.length <= 1000 && prompt.length <= 1000);
  }
});
