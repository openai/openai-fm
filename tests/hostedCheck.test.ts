import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkProduction } from "../scripts/production-pack.ts";
import { GET } from "../src/app/api/hosted-check/route.ts";
import { presetIds, recordingId } from "../src/hosted/cache.ts";
import { DEFAULT_LIBRARY } from "../src/lib/library.ts";
import { wavHeader } from "../src/lib/generateAudio.ts";

test("production rejects quota drift before the database and checks privileges privately", async t => {
  const revision = "c".repeat(40);
  const original = process.env;
  process.env = {
    ...original, VERCEL: "1", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: revision,
    OPENAI_API_KEY: "", FM_HOSTED: "1", FM_HOSTED_KEY: "fixture",
    POSTGRES_URL: "postgres://user:pass@db-pooler.example.invalid/db",
    FM_DAILY_LIMIT: "7", FM_WEEKLY_LIMIT: "4",
  };
  t.after(() => { process.env = original; });
  const replies = [[], [["f"]], [["t"]]];
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.equal(init.redirect, "error");
    assert.ok(init.signal);
    const { query } = JSON.parse(String(init.body));
    assert.match(query, /has_function_privilege/);
    const rows = replies.shift();
    if (!rows) throw new Error("private provider error");
    return Response.json({ fields: [{ name: "ready", dataTypeID: 16 }], rows });
  });
  for (const approved of ["", "70/4", "7/40", "4/7", "07/4"]) {
    process.env.FM_APPROVED_LIMITS = approved;
    await assert.rejects(checkProduction(revision), /Invalid production settings/);
  }
  delete process.env.FM_APPROVED_LIMITS;
  await assert.rejects(checkProduction(revision), /Invalid production settings/);
  process.env.FM_APPROVED_LIMITS = "7/4";
  await assert.rejects(checkProduction("d".repeat(40)), /Invalid production settings/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(checkProduction(revision), /quota storage check failed/);
  await assert.rejects(checkProduction(revision), /quota storage check failed/);
  await checkProduction(revision);
  await assert.rejects(checkProduction(revision), { message: "Production quota storage check failed" });
  assert.equal(fetch.mock.callCount(), 4);
});

test("a missing probe asset never reaches generation or storage", async t => {
  const folder = await mkdtemp(join(tmpdir(), "fm-check-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  t.mock.method(process, "cwd", () => folder);
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error(); });
  const socket = t.mock.method(https, "request", () => { throw new Error(); });
  const request = new Request("https://demo.invalid/api/hosted-check", {
    headers: { "x-vercel-forwarded-for": "192.0.2.2" },
  });
  for (const key of ["FM_HOSTED", "FM_HOSTED_KEY", "FM_DAILY_LIMIT", "FM_WEEKLY_LIMIT", "FM_APPROVED_LIMITS", "VERCEL_ENV", "OPENAI_API_KEY"]) {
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
  const original = process.env;
  process.env = { ...original, VERCEL_ENV: "production", FM_APPROVED_LIMITS: "3/2" };
  t.after(() => { process.env = original; });
  assert.equal((await GET(request)).status, 200);
  process.env.FM_WEEKLY_LIMIT = "22";
  const drift = await GET(request);
  assert.equal(drift.status, 503);
  assert.equal(await drift.text(), "");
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
