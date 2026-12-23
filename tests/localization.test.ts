import assert from "node:assert/strict";
import { test } from "node:test";
import { LIBRARY, MAX_INPUT_LENGTH, MAX_PROMPT_LENGTH } from "../src/lib/library.ts";
import { findPreset, isLocale, locales } from "../src/lib/messages.ts";
import { createShareHash, loadShare } from "../src/lib/share.ts";

test("stored language preferences only accept supported locale IDs", () => {
  for (const id of Object.keys(locales)) assert.ok(isLocale(id));
  for (const value of [null, "", "unknown", "constructor", "__proto__"]) {
    assert.equal(isLocale(value), false);
  }
});

for (const [id, { messages, library }] of Object.entries(locales)) {
  test(`${id} covers every control and audio error`, () => {
    const english = locales.en.messages;
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(english).sort());
    assert.deepEqual(Object.keys(messages.audio).sort(), Object.keys(english.audio).sort());
    assert.ok(messages.voiceFallback("nova", "coral").includes("nova"));
    assert.ok(messages.voiceFallback("nova", "coral").includes("coral"));
  });

  test(`${id} presets preserve IDs and survive sharing`, async () => {
    assert.deepEqual(Object.keys(library).sort(), Object.keys(LIBRARY).sort());
    const labels = new Set<string>();
    for (const [name, entry] of Object.entries(library)) {
      assert.equal(entry.name, name);
      assert.equal(entry.voice, LIBRARY[name].voice);
      assert.ok(entry.label.trim());
      assert.ok(!labels.has(entry.label));
      labels.add(entry.label);
      const { input, prompt, voice } = entry;
      assert.ok(input.trim() && input.length <= MAX_INPUT_LENGTH);
      assert.ok(prompt.trim() && prompt.length <= MAX_PROMPT_LENGTH);
      if (id !== "en") {
        assert.notEqual(input, LIBRARY[name].input);
        assert.notEqual(prompt, LIBRARY[name].prompt);
      }
      const shared = await loadShare(await createShareHash(entry, false));
      assert.equal(shared?.input, input);
      assert.equal(shared?.prompt, prompt);
      assert.equal(shared?.voice, voice);
      assert.equal(findPreset(prompt), entry);
    }
  });
}
