import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSavedSpeechOptions, parseSpeechOptions } from "../src/lib/speechOptions.ts";
import { GET, POST } from "../src/app/api/share/route.ts";

// Never use a developer’s database in the no-storage tests.
for (const key of ["FM_PUBLIC_ORIGIN", "FM_HOSTED", "FM_HOSTED_KEY", "FM_DAILY_LIMIT", "FM_WEEKLY_LIMIT", "FM_APPROVED_LIMITS", "OPENAI_API_KEY", "POSTGRES_URL"]) {
  delete process.env[key];
}

const url = "http://localhost/api/share";
const options = { input: "Let's go!", prompt: "", voice: "coral" };
const json = { "content-type": "application/json; charset=utf-8" };

test("reject invalid write requests before parsing or sending SQL", async t => {
  process.env.POSTGRES_URL = "postgresql://test:mock@db.example.invalid/fm";
  t.after(() => { delete process.env.POSTGRES_URL; });
  const storage = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected query"); });
  for (const [headers, status] of [
    [{ ...json, origin: "http://elsewhere.invalid" }, 403],
    [{ ...json, origin: "null" }, 403],
    [{ ...json, "sec-fetch-site": "cross-site" }, 403],
    [{ ...json, "sec-fetch-site": "same-site" }, 403],
    [{ "content-type": "text/plain" }, 415],
    [{ "content-type": "application/x-www-form-urlencoded" }, 415],
    [{ "content-type": "multipart/form-data" }, 415],
    [{ "content-type": "application/jsonp" }, 415],
    [{}, 415],
  ] as const) {
    const req = new Request(url, {
      method: "POST", body: Buffer.from(JSON.stringify(options)), headers,
    });
    assert.equal((await POST(req)).status, status);
    assert.equal(req.bodyUsed, false);
  }
  assert.equal(storage.mock.callCount(), 0);
});

test("accept only the expected fields from stored shares and cap both text fields", () => {
  assert.deepEqual(parseSpeechOptions({ ...options, id: "ignored" }), options);
  const long = "x".repeat(1001);
  assert.deepEqual(parseSpeechOptions({ ...options, input: long, prompt: long }), {
    ...options,
    input: long.slice(0, 1000),
    prompt: long.slice(0, 1000),
  });
});

test("reject malformed JSON, invalid fields and unknown voices before writing", async () => {
  const invalid = [
    null, [], {}, { ...options, input: 1 }, { ...options, prompt: null },
    { ...options, voice: ["coral"] }, { ...options, voice: 'coral"' },
  ];
  for (const value of invalid) {
    assert.equal(parseSpeechOptions(value), null);
  }
  for (const body of ["{", ...invalid.map((value) => JSON.stringify(value))]) {
    const res = await POST(new Request(url, { method: "POST", headers: json, body }));
    assert.equal(res.status, 400);
  }
});

test("reject an oversized share while reading it, even without Content-Length", async () => {
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from(JSON.stringify(options)));
      controller.enqueue(Buffer.alloc(24_000, " "));
    },
  });
  const init = { method: "POST", headers: json, body, duplex: "half" };
  const res = await POST(new Request(url, init));
  assert.equal(res.status, 400);
});

test("Neon stores parameters separately and returns rows for existing short links", async (t) => {
  process.env.POSTGRES_URL = "postgresql://test:mock@db.example.invalid/fm";
  t.after(() => { delete process.env.POSTGRES_URL; });
  type Query = { query: string; params: string[] };
  const saved = new Map<string, string[]>();
  const requests: Query[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    assert.ok(typeof init.body === "string");
    const { query, params }: Query = JSON.parse(init.body);
    requests.push({ query, params });
    const [id, ...values] = params;
    if (query.startsWith("INSERT")) {
      saved.set(id, values);
      return Response.json({ fields: [], rows: [] });
    }
    const fields = ["input", "prompt", "voice"].map((name) => ({ name, dataTypeID: 25 }));
    return Response.json({ fields, rows: saved.has(id) ? [saved.get(id)] : [] });
  });

  const write = await POST(new Request(url, {
    method: "POST", headers: { ...json, origin: "http://localhost" }, body: JSON.stringify(options),
  }));
  assert.equal(write.status, 200);
  const { id } = await write.json();
  assert.deepEqual(requests[0].params, [id, options.input, options.prompt, options.voice]);
  assert.ok(!requests[0].query.includes(options.input));
  const read = () => GET(new Request(`${url}?hash=${id}`));
  assert.deepEqual(await (await read()).json(), options);
  assert.deepEqual(requests[1].params, [id]);

  saved.set(id, [options.input, options.prompt, "nova"]);
  assert.deepEqual(await (await read()).json(), { ...options, previousVoice: "nova" });
  saved.delete(id);
  assert.equal((await read()).status, 404);
});

test("missing or malformed share IDs never trigger a database lookup", async () => {
  for (const suffix of ["", "?hash=", "?hash=not-a-uuid"]) {
    assert.equal((await GET(new Request(url + suffix))).status, 404);
  }
});

test("an aborted write cannot start a storage request", async t => {
  process.env.POSTGRES_URL = "postgresql://test:mock@db.example.invalid/fm";
  t.after(() => { delete process.env.POSTGRES_URL; });
  const storage = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected query"); });
  const write = new Request(url, {
    method: "POST", headers: json, signal: AbortSignal.abort(), body: JSON.stringify(options),
  });
  assert.equal((await POST(write)).status, 500);
  assert.equal(storage.mock.callCount(), 0);
});

test("without storage, valid requests use the short-link fallback responses", async () => {
  const write = new Request(url, { method: "POST", headers: json, body: JSON.stringify(options) });
  const read = new Request(`${url}?hash=${crypto.randomUUID()}`);
  assert.equal((await POST(write)).status, 204);
  assert.equal((await GET(read)).status, 404);
});

test("only old shared links can fall back from a retired voice", () => {
  for (const voice of ["fable", "nova", "onyx"]) {
    const saved = { ...options, voice };
    assert.equal(parseSpeechOptions(saved), null);
    assert.deepEqual(parseSavedSpeechOptions(saved), {
      ...options, voice: "coral", previousVoice: voice,
    });
  }
  assert.equal(parseSavedSpeechOptions({ ...options, voice: "fake" }), null);
});
