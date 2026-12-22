import assert from "node:assert/strict";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

// Never use a developer’s database in the no-storage tests.
delete process.env.POSTGRES_URL;

const { parseSpeechOptions } = tsRequire(
  "../src/lib/speechOptions.ts",
  import.meta.url
);
const { GET, POST } = tsRequire("../src/app/api/share/route.ts", import.meta.url);
const url = "http://localhost/api/share";
const options = { input: "Let's go!", prompt: "", voice: "coral" };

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
    const res = await POST(new Request(url, { method: "POST", body }));
    assert.equal(res.status, 400);
  }
});

test("missing or malformed share IDs never trigger a database lookup", async () => {
  for (const suffix of ["", "?hash=", "?hash=not-a-uuid"]) {
    assert.equal((await GET(new Request(url + suffix))).status, 404);
  }
});

test("without storage, valid requests use the short-link fallback responses", async () => {
  const write = new Request(url, { method: "POST", body: JSON.stringify(options) });
  const read = new Request(`${url}?hash=${crypto.randomUUID()}`);
  assert.equal((await POST(write)).status, 204);
  assert.equal((await GET(read)).status, 404);
});

test("only old shared links can fall back from a retired voice", () => {
  const { parseSavedSpeechOptions } = tsRequire("../src/lib/speechOptions.ts", import.meta.url);
  for (const voice of ["fable", "nova", "onyx"]) {
    const saved = { ...options, voice };
    assert.equal(parseSpeechOptions(saved), null);
    assert.deepEqual(parseSavedSpeechOptions(saved), {
      ...options, voice: "coral", previousVoice: voice,
    });
  }
  assert.equal(parseSavedSpeechOptions({ ...options, voice: "fake" }), null);
});
