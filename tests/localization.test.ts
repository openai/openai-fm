import assert from "node:assert/strict";
import { test } from "node:test";
import { japanese } from "../src/lib/japanese.ts";
import { LIBRARY, MAX_INPUT_LENGTH, MAX_PROMPT_LENGTH } from "../src/lib/library.ts";
import { messages } from "../src/lib/messages.ts";
import { createShareHash, loadShare } from "../src/lib/share.ts";

test("every English preset has a shareable Japanese counterpart", async () => {
  assert.deepEqual(Object.keys(japanese).sort(), Object.keys(LIBRARY).sort());
  const prompts = new Set<string>();
  for (const [name, entry] of Object.entries(japanese)) {
    assert.equal(entry.name, name);
    assert.ok(entry.label.trim());
    assert.match(entry.input, /[ぁ-ん]/);
    assert.match(entry.prompt, /[ぁ-ん]/);
    assert.ok(entry.input.length <= MAX_INPUT_LENGTH);
    assert.ok(entry.prompt.length <= MAX_PROMPT_LENGTH);
    assert.ok(!prompts.has(entry.prompt));
    prompts.add(entry.prompt);
    const { input, prompt, voice } = entry;
    const hash = await createShareHash(entry, false);
    const shared = await loadShare(hash);
    assert.equal(shared?.input, input);
    assert.equal(shared?.prompt, prompt);
    assert.equal(shared?.voice, voice);
  }
});

test("Japanese covers the same controls and audio errors as English", () => {
  assert.deepEqual(Object.keys(messages.ja).sort(), Object.keys(messages.en).sort());
  assert.deepEqual(Object.keys(messages.ja.audio).sort(), Object.keys(messages.en.audio).sort());
});
