import assert from "node:assert/strict";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

const { getCodeSnippet } = tsRequire("../src/lib/codeSnippet.ts", import.meta.url);

// Shared links can carry values that the voice picker would never produce.
const options = {
  voice: 'quote" and apostrophe\' and `backtick`\nnext line',
  input: 'She said "hello"\nC:\\audio\\test 🎙️',
  prompt: 'Use "quotes" and ${literal} text.\nEnd with "',
};

test("Python exports each option as a single escaped string", () => {
  const lines = getCodeSnippet("py", options).split("\n").map((s) => s.trim());
  assert.ok(lines.includes(`voice=${JSON.stringify(options.voice)},`));
  assert.ok(lines.includes(`input = ${JSON.stringify(options.input)}`));
  assert.ok(lines.includes(`instructions = ${JSON.stringify(options.prompt)}`));
});

test("JavaScript exports each option as a single escaped string", () => {
  const lines = getCodeSnippet("js", options).split("\n").map((s) => s.trim());
  assert.ok(lines.includes(`voice: ${JSON.stringify(options.voice)},`));
  assert.ok(lines.includes(`const input = ${JSON.stringify(options.input)};`));
  assert.ok(lines.includes(`const instructions = ${JSON.stringify(options.prompt)};`));
});
