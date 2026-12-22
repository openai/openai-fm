import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const assets = new URL("../public/", import.meta.url);
const worker = readdirSync(assets).find((name) => /^worker-.*\.js$/.test(name));
const script = readFileSync(new URL(worker, assets), "utf8");

async function requestAudio(range, generate) {
  const url =
    "https://example.org/api/generate?input=hello&voice=coral&generation=1";
  const messages = [];
  let notify;
  const cached = new Promise((resolve) => { notify = resolve; });
  const client = { postMessage: (message) => { messages.push(message); notify(); } };
  const listeners = {};

  let response;
  runInNewContext(script, {
    self: {
      addEventListener: (name, handler) => (listeners[name] = handler),
      clients: { matchAll: async () => [client] },
    },
    fetch: generate,
    URL,
    FormData,
    Response,
  });
  listeners.fetch({
    request: new Request(url, { headers: range ? { Range: range } : {} }),
    clientId: "player",
    respondWith: (value) => (response = value),
  });
  return { response: await response, messages, url, cached };
}

test("a browser retry at a byte offset never triggers another generation", async () => {
  const { response } = await requestAudio("bytes=120039-", () => {
    assert.fail("Cannot resume generated speech with a new POST");
  });
  assert.equal(response.status, 416);
});

for (const range of [undefined, "bytes=0-", "bytes=0-1"]) {
  test(`initial request (${range ?? "no range"}) streams the original response`, async () => {
    const audio = new Response("audio", {
      headers: { "Content-Type": "audio/wav" },
    });
    let calls = 0;
    const { response, messages, url, cached } = await requestAudio(
      range,
      async (endpoint, options) => {
        calls++;
        assert.equal(endpoint, "https://example.org/api/generate");
        assert.equal(options.method, "POST");
        assert.equal(options.body.get("input"), "hello");
        assert.equal(options.body.get("voice"), "coral");
        return audio;
      }
    );
    assert.equal(calls, 1);
    assert.equal(response, audio);
    assert.equal(await response.text(), "audio");
    if (range === "bytes=0-1") {
      assert.equal(messages.length, 0);
    } else {
      await cached;
      assert.equal(messages.length, 1);
      assert.equal(messages[0].url, url);
      assert.equal(messages[0].type, "ADD_TO_CACHE");
      assert.equal(await messages[0].blob.text(), "audio");
    }
  });
}
