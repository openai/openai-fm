import assert from "node:assert/strict";
import { test } from "node:test";
import { createShareHash, loadShare } from "../src/lib/share.ts";

const params = { input: "Hello 🌍\nこんにちは", prompt: "A+B & #1", voice: "ash" };
const state = { ...params, latestAudioUrl: "private" };

test("without storage, Share creates a local fragment without sending the script", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"));
  const hash = await createShareHash(state, false);
  assert.equal(hash, new URLSearchParams(params).toString());
  const link = new URL("https://example.org/");
  link.hash = hash;
  assert.deepEqual(await loadShare(link.hash.slice(1)), params);
  assert.equal(fetch.mock.callCount(), 0);
});

for (const [reason, reply] of Object.entries({
  "server error": () => new Response(null, { status: 500 }),
  "no database": () => new Response(null, { status: 204 }),
  "offline": () => Promise.reject(new Error("offline")),
  "missing ID": () => Response.json({}),
})) {
  test(`${reason} gives a link that opens without a lookup`, async (t) => {
    const fetch = t.mock.method(globalThis, "fetch", reply);
    const hash = await createShareHash(state, true);
    assert.equal(hash, new URLSearchParams(params).toString());
    assert.deepEqual(await loadShare(hash), params);
    assert.equal(fetch.mock.callCount(), 1);
  });
}

test("stored links round-trip through the existing share endpoint", async (t) => {
  const id = "8f393d00-c869-446a-b41c-67cdc9449982";
  const fetch = t.mock.method(globalThis, "fetch", (_: string, options?: RequestInit) =>
    Response.json(options ? { id } : params)
  );
  assert.equal(await createShareHash(params, true), id);
  assert.deepEqual(await loadShare(id), params);
  const [post, get] = fetch.mock.calls;
  assert.equal(post.arguments[0], "/api/share");
  assert.equal(post.arguments[1]?.method, "POST");
  assert.equal(typeof post.arguments[1]?.body, "string");
  assert.deepEqual(JSON.parse(String(post.arguments[1]?.body)), params);
  assert.equal(get.arguments[0], `/api/share?hash=${id}`);
});

test("invalid fragments are ignored locally", async (t) => {
  t.mock.method(globalThis, "fetch", () => assert.fail("unexpected lookup"));
  assert.equal(await loadShare("input=hello&voice=ash"), null);
  assert.equal(await loadShare("input=hello&prompt=&voice=unknown"), null);
  assert.equal(await loadShare("unknown&hash=123"), null);
});

test("retired voices keep the same fallback for fragments and stored links", async (t) => {
  const saved = { ...params, voice: "coral", previousVoice: "nova" };
  t.mock.method(globalThis, "fetch", () => Response.json(saved));
  const hash = new URLSearchParams({ ...params, voice: "nova" }).toString();
  assert.deepEqual(await loadShare(hash), saved);
  assert.deepEqual(await loadShare("8f393d00-c869-446a-b41c-67cdc9449982"), saved);
});
