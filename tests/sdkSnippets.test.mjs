import assert from "node:assert/strict";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

const { getCodeSnippet } = tsRequire(
  "../src/lib/codeSnippet.ts",
  import.meta.url
);
const { readingEvent, REALTIME_URL } = tsRequire(
  "../src/lib/realtime.ts",
  import.meta.url
);
const { LIBRARY, VOICES } = tsRequire("../src/lib/library.ts", import.meta.url);

test("the examples and the server send the same event for every preset and literal", () => {
  for (const options of [
    ...Object.values(LIBRARY),
    {
      voice: "quote\" and apostrophe' and `backtick`\nnext line",
      input: 'She said "hello"\nC:\\audio\\test 🎙️',
      prompt: 'Use "quotes" and ${literal} text.\nEnd with "',
    },
  ]) {
    const event = getCodeSnippet("json", options);
    assert.deepEqual(JSON.parse(event), readingEvent(options));
    for (const lang of ["js", "py"]) {
      const code = getCodeSnippet(lang, options);
      assert.ok(code.includes(REALTIME_URL));
      assert.ok(code.includes(`request = ${event}`));
      assert.ok(code.includes("response.output_audio.delta"));
      assert.ok(code.includes("speech.wav"));
    }
  }
});

test("all presets fit the generation controls and use Realtime voices", () => {
  for (const { input, prompt, voice } of Object.values(LIBRARY)) {
    assert.ok(VOICES.includes(voice), voice);
    assert.ok(input.length <= 1000 && prompt.length <= 1000);
  }
});
