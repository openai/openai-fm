import assert from "node:assert/strict";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

const { getCodeSnippet } = tsRequire(
  "../src/lib/codeSnippet.ts",
  import.meta.url
);

test("Realtime exports preserve apostrophes and literal shell syntax", () => {
  const input = "It's a test: $(printf injected) 'quoted'";
  const prompt = "Don't change the speaker's words.\nUse a calm voice.";
  const options = { input, prompt, voice: "alloy" };
  const event = getCodeSnippet("json", options);
  const { response } = JSON.parse(event);

  assert.equal(response.input[0].content[0].text, input);
  assert.ok(response.instructions.endsWith(prompt));
  assert.equal(response.audio.output.voice, options.voice);
  for (const language of ["py", "js"]) {
    assert.ok(getCodeSnippet(language, options).includes(`request = ${event}`));
  }
});

for (const language of ["py", "js"]) {
  test(`${language} Realtime snippet keeps the voice in a single string literal`, () => {
    for (const voice of ['alloy" + injected() + "', "alloy' + injected() + '", "a\\b\nc", "alloy"]) {
      const options = { input: "Hello", prompt: "", voice };
      const event = getCodeSnippet("json", options);
      assert.equal(JSON.parse(event).response.audio.output.voice, voice);
      assert.ok(getCodeSnippet(language, options).includes(`request = ${event}`));
    }
  });
}
