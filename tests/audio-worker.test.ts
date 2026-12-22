import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { GET as hosted } from "../src/app/worker-20260303-rate-limit.js/route.ts";
import { GET as first } from "../src/app/worker-444eae9e2e1bdd6edd8969f319655e70.js/route.ts";
import { GET as second } from "../src/app/worker-fde83f8a10802a0aef280decffbc4f2c.js/route.ts";

type Listener = (event: { waitUntil(promise: Promise<unknown>): void }) => void;

// Users can upgrade from older versions of the GET-to-POST worker.
for (const [name, getWorker] of Object.entries({ first, second, hosted })) {
  const response = await getWorker();
  const listeners: Record<string, Listener> = {};
  const calls: string[] = [];
  runInNewContext(await response.text(), {
    self: {
      addEventListener: (type: string, handler: Listener) => {
        listeners[type] = handler;
      },
      skipWaiting: async () => calls.push("skipWaiting"),
      registration: { unregister: async () => calls.push("unregister") },
    },
  });

  test(`${name} worker cannot generate audio on GET or byte-range retries`, () => {
    assert.equal(listeners.fetch, undefined);
  });

  test(`${name} worker takes over and unregisters on activation`, async () => {
    const pending: Promise<unknown>[] = [];
    const event = { waitUntil: (promise: Promise<unknown>) => pending.push(promise) };
    listeners.install(event);
    listeners.activate(event);
    assert.equal(pending.length, 2);
    await Promise.all(pending);
    assert.deepEqual(calls, ["skipWaiting", "unregister"]);
  });
}
