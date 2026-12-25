import assert from "node:assert/strict";
import fs from "node:fs/promises";
import https from "node:https";
import { test } from "node:test";
import { POST as download } from "../src/app/api/download/route.ts";
import { POST as generate } from "../src/app/api/generate/route.ts";
import { POST as share } from "../src/app/api/share/route.ts";
import { hostedRecording } from "../src/hosted/recording.ts";
import { wavHeader } from "../src/lib/generateAudio.ts";
import { DEFAULT_LIBRARY } from "../src/lib/library.ts";

delete process.env.FM_APPROVED_LIMITS;
delete process.env.VERCEL_ENV;
Object.assign(process.env, {
  OPENAI_BASE_URL: "https://realtime.invalid/v1",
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

test("hosted share writes require working ingress and policy without spending audio quota", async t => {
  const storage = t.mock.method(globalThis, "fetch", async (_url: string, _init: RequestInit) =>
    Response.json({ fields: [], rows: [] }));
  const write = (ip: string) => share(request(JSON.stringify(options), {
    "content-type": "application/json", "x-vercel-forwarded-for": ip,
  }));
  assert.equal((await write("")).status, 503);
  assert.equal(storage.mock.callCount(), 0);
  assert.equal((await write("192.0.2.1")).status, 200);
  assert.equal(storage.mock.callCount(), 1);
  const init = storage.mock.calls[0].arguments[1];
  assert.ok(init);
  assert.match(String(init.body), /INSERT INTO shares/);
  assert.equal(init.redirect, "error");
  assert.ok(init.signal instanceof AbortSignal);
});

test("quota denials, unknown results and database failures never open a paid socket", async t => {
  const socket = t.mock.method(https, "request", () => { throw new Error(); });
  const log = t.mock.method(console, "info", () => {});
  const actions: (string | null)[][] = [];
  let result: string | null = "generation";
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.ok(typeof init.body === "string");
    const { params, query } = JSON.parse(init.body);
    assert.match(query, /public\.fm_reserve\(\s*\$1::text,\s*\$2::integer,\s*\$3::integer\s*\)/);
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

test("only successful recordings are reused and exporting a hit still checks storage", async t => {
  const provider = t.mock.fn(async () => new Uint8Array([1, 2]));
  const sql = t.mock.method(globalThis, "fetch", async () => decision("allowed"));
  const log = t.mock.method(console, "info", (_message: string, _details: { outcome: string }) => {});
  const record = (download = false) => hostedRecording(request(), options, download, provider);
  await assert.rejects(hostedRecording(request(), options, false, async () => { throw new Error(); }));
  const result = await record();
  assert.deepEqual(result, new Uint8Array([1, 2]));
  assert.deepEqual(await record(), result);
  assert.equal(sql.mock.callCount(), 2);
  assert.equal(provider.mock.callCount(), 1);
  sql.mock.mockImplementation(async () => decision("download"));
  const denied = await record(true);
  assert.ok(denied instanceof Response);
  assert.equal(denied.status, 429);
  assert.equal(provider.mock.callCount(), 1);
  assert.deepEqual(log.mock.calls.map(c => c.arguments[1].outcome),
    ["provider_error", "generated", "cached", "quota"]);
});

test("an interrupted preset read cannot fall back to a paid generation", async t => {
  t.mock.method(fs, "readFile", async () => { throw new DOMException("Timed out", "AbortError"); });
  const sql = t.mock.method(globalThis, "fetch", async () => decision("allowed"));
  const provider = t.mock.fn(async () => assert.fail("unexpected provider"));
  const result = await hostedRecording(request(), { ...DEFAULT_LIBRARY, voice: "marin" }, false, provider);
  assert.ok(result instanceof Response);
  assert.equal(result.status, 503);
  assert.equal(sql.mock.callCount(), 0);
  assert.equal(provider.mock.callCount(), 0);
});

test("bundled playback is free but both export paths reserve a download", async t => {
  const { input, prompt } = DEFAULT_LIBRARY;
  const body = new URLSearchParams({ input, prompt, voice: "marin" });
  const wav = Buffer.concat([wavHeader(2), Buffer.alloc(2)]);
  t.mock.method(fs, "readFile", async () => wav);
  const socket = t.mock.method(https, "request", () => { throw new Error("unexpected provider"); });
  const actions: (string | null)[][] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.ok(typeof init.body === "string");
    actions.push(JSON.parse(init.body).params.slice(1));
    return decision(actions.length === 1 ? "allowed" : "download");
  });

  const play = await generate(request(body));
  assert.deepEqual(Buffer.from(await play.arrayBuffer()), wav);
  assert.equal(actions.length, 0);
  assert.equal((await download(request())).status, 204);
  assert.equal((await download(request())).status, 429);
  body.set("intent", "download");
  const denied = await generate(request(body));
  assert.equal(denied.status, 429);
  assert.equal(denied.body, null);
  assert.deepEqual(actions, [[null, "2"], [null, "2"], [null, "2"]]);
  assert.equal(socket.mock.callCount(), 0);
});
