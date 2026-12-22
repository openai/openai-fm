import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { require as tsRequire } from "tsx/cjs/api";

const source = new URL("../src/lib/share.ts", import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const params = { input: "Hello 🌍\nこんにちは", prompt: "A+B & #1", voice: "ash" };

function client(fetch) {
  const exports = {};
  runInNewContext(outputText, {
    exports, fetch, AbortSignal, URLSearchParams,
    require: () => tsRequire("../src/lib/speechOptions.ts", import.meta.url),
  });
  return exports;
}

test("without storage, Share creates a local fragment without sending the script", async (t) => {
  const fetch = t.mock.fn();
  const { createShareHash } = client(fetch);
  const hash = await createShareHash({ ...params, latestAudioUrl: "private" }, false);
  assert.equal(hash, new URLSearchParams(params).toString());
  const link = new URL("https://example.org/");
  link.hash = hash;
  const recipient = client(fetch);
  assert.deepEqual({ ...(await recipient.loadShare(link.hash.slice(1))) }, params);
  assert.equal(fetch.mock.callCount(), 0);
});

for (const [reason, reply] of Object.entries({
  "server error": () => new Response(null, { status: 500 }),
  "no database": () => new Response(null, { status: 204 }),
  "offline": () => Promise.reject(new Error("offline")),
  "missing ID": () => Response.json({}),
})) {
  test(`${reason} gives a link that opens without a lookup`, async (t) => {
    const fetch = t.mock.fn(reply);
    const { createShareHash, loadShare } = client(fetch);
    const hash = await createShareHash({ ...params, latestAudioUrl: "private" }, true);
    assert.equal(hash, new URLSearchParams(params).toString());
    assert.deepEqual({ ...(await loadShare(hash)) }, params);
    assert.equal(fetch.mock.callCount(), 1);
  });
}

test("stored links round-trip through the existing share endpoint", async (t) => {
  const id = "8f393d00-c869-446a-b41c-67cdc9449982";
  const fetch = t.mock.fn((_, options) => Response.json(options ? { id } : params));
  const { createShareHash, loadShare } = client(fetch);
  assert.equal(await createShareHash(params, true), id);
  assert.deepEqual({ ...(await loadShare(id)) }, params);
  const [post, get] = fetch.mock.calls;
  assert.equal(post.arguments[0], "/api/share");
  assert.equal(post.arguments[1].method, "POST");
  assert.deepEqual(JSON.parse(post.arguments[1].body), params);
  assert.equal(get.arguments[0], `/api/share?hash=${id}`);
});

test("invalid fragments are ignored locally", async () => {
  const { loadShare } = client(() => assert.fail("unexpected lookup"));
  assert.equal(await loadShare("input=hello&voice=ash"), null);
  assert.equal(await loadShare("input=hello&prompt=&voice=unknown"), null);
  assert.equal(await loadShare("unknown&hash=123"), null);
});

test("retired voices keep the same fallback for fragments and stored links", async () => {
  const saved = { ...params, voice: "coral", previousVoice: "nova" };
  const { loadShare } = client(() => Response.json(saved));
  const hash = new URLSearchParams({ ...params, voice: "nova" }).toString();
  assert.deepEqual(await loadShare(hash), saved);
  assert.deepEqual(await loadShare("8f393d00-c869-446a-b41c-67cdc9449982"), saved);
});
