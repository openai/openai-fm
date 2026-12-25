import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { Readable } from "node:stream";
import { test } from "node:test";
import { POST } from "../src/app/api/generate/route.ts";

// These cases must never send a request, even with a real local environment.
for (const key of ["FM_PUBLIC_ORIGIN", "FM_HOSTED", "FM_HOSTED_KEY", "FM_DAILY_LIMIT", "FM_WEEKLY_LIMIT", "FM_APPROVED_LIMITS", "OPENAI_API_KEY", "POSTGRES_URL"]) {
  delete process.env[key];
}
// A developer's ws:// override would bypass the mocked HTTPS transport.
process.env.OPENAI_BASE_URL = "https://realtime.invalid/v1";
const options = { input: "Hello", prompt: "", voice: "cedar" };
function post(body: BodyInit, headers?: HeadersInit) {
  return POST(
    new Request("http://localhost/api/generate", {
      method: "POST",
      body,
      headers,
    })
  );
}

test("reject unexpected origins before reading the script or contacting the provider", async t => {
  const provider = t.mock.method(https, "request", () => { throw new Error("unexpected request"); });
  process.env.OPENAI_API_KEY = "mock";
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  for (const origin of ["null", "", "http://elsewhere.invalid", "https://localhost",
    "http://localhost:3001", "http://localhost/", "http://localhost, http://localhost"]) {
    for (const site of [undefined, "same-origin", "none"]) {
      const req = new Request("http://localhost/api/generate", {
        method: "POST",
        body: new URLSearchParams(options),
        headers: { origin, ...(site && { "sec-fetch-site": site }) },
      });
      assert.equal((await POST(req)).status, 403, origin);
      assert.equal(req.bodyUsed, false);
    }
  }
  assert.equal(provider.mock.callCount(), 0);
});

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
  const invalidFields: Record<string, string>[] = [
    { input: " " },
    { input: "x".repeat(1001) },
    { prompt: "y".repeat(1001) },
    { voice: "nova" },
    { voice: "unknown" },
    { extra: "z".repeat(24_000) },
  ];
  for (const invalid of invalidFields) {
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

test("only explicit key and model errors get guidance on a rejected handshake", async (t) => {
  // Let ws handle the upgrade request but replace the network transport.
  let response: Readable & { statusCode: number; headers: object };
  t.mock.method(https, "request", () => {
    return new class extends EventEmitter {
      end() { queueMicrotask(() => this.emit("response", response)); }
      setHeader() {}
      abort() {}
      destroy() {}
    }();
  });
  process.env.OPENAI_API_KEY = "mock";
  t.after(() => { delete process.env.OPENAI_API_KEY; });
  const denial = JSON.stringify({ error: { code: "model_not_found", message: "private" } });
  const invalidKey = JSON.stringify({ error: { code: "invalid_api_key", message: "private" } });
  for (const [statusCode, body, status, code = null] of [
    [401, invalidKey, 503],
    [403, invalidKey, 503],
    [401, "<html>private</html>", 502],
    [401, denial, 502],
    [401, " ".repeat(8192) + invalidKey, 502],
    [404, invalidKey, 404],
    [429, invalidKey, 429],
    [403, denial, 403, "model_not_found"],
    [404, denial, 404, "model_not_found"],
    [403, '{"error":{"code":"other"}}', 403],
    [404, "<html>private</html>", 404],
    [403, " ".repeat(32_000) + denial, 403],
    [429, denial, 429],
    [500, denial, 502],
  ] as const) {
    response = Object.assign(
      Readable.from([Buffer.from(body.slice(0, 8)), Buffer.from(body.slice(8))]),
      { statusCode, headers: {} }
    );
    const res = await post(new URLSearchParams(options));
    assert.equal(res.status, status);
    assert.equal(res.headers.get("X-Generation-Error"), code);
    const text = await res.text();
    assert.doesNotMatch(text, /private/);
    if (code) assert.match(text, /access to gpt-realtime-2\.1-mini/);
    else assert.equal(text, "Audio generation failed");
  }
});
