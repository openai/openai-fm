import assert from "node:assert/strict";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

// These cases must never send a request, even with a real local environment.
delete process.env.OPENAI_API_KEY;
const { POST } = tsRequire("../src/app/api/generate/route.ts", import.meta.url);
const options = { input: "Hello", prompt: "", voice: "cedar" };
function post(body, headers) {
  return POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      body,
      headers,
    })
  );
}

test("only accept same-origin, bounded URL-encoded generation parameters", async () => {
  assert.equal((await post("script")).status, 415);
  assert.equal(
    (
      await post(new URLSearchParams(options), {
        "sec-fetch-site": "cross-site",
      })
    ).status,
    403
  );
  for (const invalid of [
    { input: " " },
    { input: "x".repeat(1001) },
    { prompt: "y".repeat(1001) },
    { voice: "nova" },
    { voice: "unknown" },
    { extra: "z".repeat(24_000) },
  ]) {
    const res = await post(new URLSearchParams({ ...options, ...invalid }));
    assert.equal(res.status, 400);
  }
});

test("valid requests reach the missing-key check without contacting OpenAI", async () => {
  const text = "读".repeat(1000);
  for (const input of [options, { ...options, input: text, prompt: text }]) {
    const res = await post(new URLSearchParams(input));
    assert.equal(res.status, 503);
    assert.equal(await res.text(), "Audio generation is not configured");
  }
});
