import assert from "node:assert/strict";
import https from "node:https";
import { test } from "node:test";
import { POST as download } from "../src/app/api/download/route.ts";
import { POST as generate } from "../src/app/api/generate/route.ts";
import { POST as share } from "../src/app/api/share/route.ts";

Object.assign(process.env, {
  FM_HOSTED: "1", FM_HOSTED_KEY: "example", FM_DAILY_LIMIT: "3", FM_WEEKLY_LIMIT: "2",
  OPENAI_API_KEY: "", VERCEL: "1", POSTGRES_URL: "postgres://user:pass@db-pooler.example.invalid/db",
});

const options = { input: "private script", prompt: "", voice: "cedar" };
const form = new URLSearchParams(options);
function request(body?: BodyInit, headers: Record<string, string> = {}) {
  return new Request("https://internal.invalid/", {
    method: "POST", body,
    headers: {
      host: "demo.invalid", origin: "https://demo.invalid",
      "x-vercel-forwarded-for": "192.0.2.1", ...headers,
    },
  });
}

function decision(value: string) {
  return Response.json({
    fields: [{ name: "decision", dataTypeID: 25 }, { name: "checked_at", dataTypeID: 1184 }],
    rows: [[value, "2026-12-20 23:59:59.5+00"]], command: "SELECT", rowCount: 1,
  });
}

test("a slow upload cannot start a reservation or paid generation", async t => {
  const sql = t.mock.method(globalThis, "fetch", async () => decision("allowed"));
  const provider = t.mock.method(https, "request", () => { throw new Error(); });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const pending = generate(request(form));
  now += 6000;
  assert.equal((await pending).status, 503);
  assert.equal(sql.mock.callCount(), 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("cross-origin, invalid or untrusted requests cannot reach storage", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error(); });
  const untrustedHeaders: Record<string, string>[] = [
    { origin: "null" },
    { origin: "https://elsewhere.invalid" },
    { "sec-fetch-site": "cross-site" },
  ];
  for (const post of [generate, share, download]) {
    const unknown = request(form);
    unknown.headers.delete("origin");
    assert.equal((await post(unknown)).status, 403);
    for (const headers of untrustedHeaders) {
      assert.equal((await post(request(form, headers))).status, 403);
    }
  }
  assert.equal((await share(request(JSON.stringify(options)))).status, 415);
  assert.equal((await share(request(JSON.stringify({ ...options, data: "a".repeat(25000) }),
    { "content-type": "application/json" }))).status, 400);
  assert.equal((await generate(request(form, { "x-vercel-forwarded-for": "" }))).status, 503);
  assert.equal((await generate(request("oops"))).status, 415);
  assert.equal(fetch.mock.callCount(), 0);
});

test("quota denials, unknown results and database failures never open a paid socket", async t => {
  const socket = t.mock.method(https, "request", () => { throw new Error(); });
  const log = t.mock.method(console, "info", () => {});
  const actions: (string | null)[][] = [];
  let result: string | null = "generation";
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.ok(typeof init.body === "string");
    const { params } = JSON.parse(init.body);
    actions.push(params.slice(1));
    if (!result) throw new Error("private failure");
    return decision(result);
  });
  const denied = await generate(request(form));
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get("X-Demo-Error"), "generation");
  assert.equal(denied.headers.get("Retry-After"), "1");
  result = "download";
  assert.equal((await generate(request(new URLSearchParams({ ...options, intent: "download" })))).status, 429);
  const weekly = await download(request());
  assert.equal(weekly.status, 429);
  assert.equal(weekly.headers.get("Retry-After"), "1");
  assert.deepEqual(actions, [["3", null], ["3", "2"], [null, "2"]]);
  result = "allowed";
  assert.equal((await download(request())).status, 204);
  for (result of ["invalid", null]) {
    const failure = await generate(request(form));
    assert.equal(failure.status, 503);
    assert.equal(failure.headers.get("X-Demo-Error"), "unavailable");
  }
  assert.equal(socket.mock.callCount(), 0);
  assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c => c.arguments)), /private|192\.0|example/);
});
