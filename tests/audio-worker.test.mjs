import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

// Users can upgrade from older versions of the GET-to-POST worker.
for (const name of [
  "worker-20260303-rate-limit.js",
  "worker-444eae9e2e1bdd6edd8969f319655e70.js",
  "worker-fde83f8a10802a0aef280decffbc4f2c.js",
]) {
  const url = new URL("../public/" + name, import.meta.url);
  const listeners = {};
  const calls = [];
  runInNewContext(readFileSync(url, "utf8"), {
    self: {
      addEventListener: (type, handler) => (listeners[type] = handler),
      skipWaiting: async () => calls.push("skipWaiting"),
      registration: { unregister: async () => calls.push("unregister") },
    },
  });

  test(`${name} cannot generate audio on GET or byte-range retries`, () => {
    assert.equal(listeners.fetch, undefined);
  });

  test(`${name} takes over and unregisters on activation`, async () => {
    const pending = [];
    const event = { waitUntil: (promise) => pending.push(promise) };
    listeners.install(event);
    listeners.activate(event);
    assert.equal(pending.length, 2);
    await Promise.all(pending);
    assert.deepEqual(calls, ["skipWaiting", "unregister"]);
  });
}
