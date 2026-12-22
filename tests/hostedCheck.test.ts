import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GET } from "../src/app/api/hosted-check/route.ts";
import { presetIds, recordingId } from "../src/hosted/cache.ts";
import { DEFAULT_LIBRARY } from "../src/lib/library.ts";
import { wavHeader } from "../src/lib/generateAudio.ts";

test("a missing probe asset never reaches generation or storage", async t => {
  const folder = await mkdtemp(join(tmpdir(), "fm-check-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  t.mock.method(process, "cwd", () => folder);
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error(); });
  const socket = t.mock.method(https, "request", () => { throw new Error(); });
  const request = new Request("https://demo.invalid/api/hosted-check", {
    headers: { "x-vercel-forwarded-for": "192.0.2.2" },
  });
  for (const key of ["FM_HOSTED", "FM_HOSTED_KEY", "FM_DAILY_LIMIT", "FM_WEEKLY_LIMIT"]) {
    delete process.env[key];
  }
  assert.equal((await GET(request)).status, 404);
  const revision = "f".repeat(40);
  Object.assign(process.env, {
    VERCEL_GIT_COMMIT_SHA: revision, VERCEL: "1", FM_HOSTED: "1", FM_HOSTED_KEY: "mock",
    POSTGRES_URL: "postgres://user:pass@db-pooler.example.invalid/db",
    OPENAI_API_KEY: "", FM_DAILY_LIMIT: "3", FM_WEEKLY_LIMIT: "2",
  });
  const missing = await GET(request);
  assert.equal(missing.status, 503);
  assert.equal(missing.headers.get("cache-control"), "no-store");
  const id = recordingId({ ...DEFAULT_LIBRARY, voice: "marin" });
  const wav = Buffer.concat([wavHeader(2), Buffer.alloc(2)]);
  await mkdir(join(folder, "hosted-presets"));
  await writeFile(join(folder, "hosted-presets", `${id}.wav`), wav);
  const hit = await GET(request);
  assert.equal(hit.headers.get("cache-control"), "no-store");
  assert.deepEqual(await hit.json(), { revision, id, sha256: createHash("sha256").update(wav).digest("hex") });
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(socket.mock.callCount(), 0);
});

test("Node can list every expected preset directly from the TypeScript checker", () => {
  const result = spawnSync(process.execPath, ["scripts/verify-hosted.ts", "--list"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const files = result.stdout.trim().split("\n").map(line => line.split(" ").at(-1));
  assert.deepEqual(files, Array.from(presetIds, id => `${id}.wav`));
});

test("deployment arguments cannot accidentally select a local check", () => {
  const revision = "a".repeat(40);
  for (const args of [[], ["", revision], ["--list", revision], ["https://demo.invalid", ""]]) {
    const result = spawnSync(process.execPath, ["scripts/verify-hosted.ts", ...args], { encoding: "utf8" });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Expected --list/);
  }
});
