import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { hostedEnabled, hostedPolicy, reserve, retryAfter } from "../src/hosted/policy.ts";

delete process.env.FM_APPROVED_LIMITS;
delete process.env.VERCEL_ENV;

const settings: Record<string, string> = {
  FM_HOSTED: "1", FM_HOSTED_KEY: "example", FM_DAILY_LIMIT: "3",
  FM_WEEKLY_LIMIT: "2", POSTGRES_URL: "postgres://user:pass@db-pooler.example.invalid/db",
  VERCEL: "1", OPENAI_API_KEY: "",
};
const request = (ip = "192.0.2.1") => new Request("https://demo.invalid", {
  headers: { "x-vercel-forwarded-for": ip },
});

test("short links alone keep the sample path. Partial hosted settings cannot use a sample key", () => {
  for (const key of Object.keys(settings)) delete process.env[key];
  process.env.POSTGRES_URL = settings.POSTGRES_URL;
  assert.equal(hostedEnabled(), false);
  process.env.OPENAI_API_KEY = "sample";
  assert.equal(hostedEnabled(), false);
  for (const key of Object.keys(settings).filter(k => k.startsWith("FM_"))) {
    process.env[key] = "";
    assert.equal(hostedEnabled(), true);
    assert.equal(hostedPolicy(request()), null);
    process.env[key] = settings[key];
    assert.equal(hostedEnabled(), true);
    assert.equal(hostedPolicy(request()), null);
    delete process.env[key];
  }
  Object.assign(process.env, settings);
  assert.equal(hostedPolicy(request())?.client, createHash("sha256").update("192.0.2.1").digest("hex"));
  for (const bad of ["", "192.0.2.1,192.0.2.2", "unknown", "fe80::1%1"]) {
    assert.equal(hostedPolicy(request(bad)), null);
  }
  for (const key of Object.keys(settings)) {
    process.env[key] = key === "OPENAI_API_KEY" ? "wrong" : "";
    assert.equal(hostedPolicy(request()), null);
    process.env[key] = settings[key];
  }
  for (const url of ["invalid", "postgresql://user:pass@direct.example.invalid/db",
    "postgres://db-pooler.example.invalid/db", "https://user:pass@db-pooler.example.invalid/db"]) {
    process.env.POSTGRES_URL = url;
    assert.equal(hostedPolicy(request()), null);
  }
  process.env.POSTGRES_URL = settings.POSTGRES_URL;
  for (const bad of ["0", "-1", "1.5", "3x", "9999999999"]) {
    process.env.FM_DAILY_LIMIT = bad;
    assert.equal(hostedPolicy(request()), null);
  }
});

test("reset is UTC midnight, or Monday midnight for downloads", () => {
  const sunday = new Date("2026-12-20T23:59:59.500Z");
  const monday = new Date("2026-12-21T00:00:00Z");
  assert.equal(retryAfter("download", sunday), "1");
  assert.equal(retryAfter("download", monday), "604800");
  assert.equal(retryAfter("generation", monday), "86400");
});

test("a production pin cannot silently become a sample or be ignored outside the build", t => {
  const original = process.env;
  process.env = { NODE_ENV: "test", FM_APPROVED_LIMITS: "3/2", OPENAI_API_KEY: "fixture" };
  t.after(() => { process.env = original; });
  assert.equal(hostedEnabled(), true);
  assert.equal(hostedPolicy(request()), null);
  Object.assign(process.env, settings);
  assert.ok(hostedPolicy(request()));
  process.env.FM_DAILY_LIMIT = "30";
  assert.equal(hostedPolicy(request()), null);
  delete process.env.FM_APPROVED_LIMITS;
  process.env.VERCEL_ENV = "preview";
  assert.ok(hostedPolicy(request()));
  process.env.VERCEL_ENV = "production";
  assert.equal(hostedPolicy(request()), null);
});

test("storage failure and aborted admission fail closed without retries", async t => {
  Object.assign(process.env, settings);
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, _init: RequestInit) => { throw new Error("private"); });
  const policy = hostedPolicy(request());
  assert.ok(policy);
  const result = await reserve(policy, "both", new AbortController().signal);
  assert.equal(result?.status, 503);
  assert.equal(await result?.text(), "");
  assert.equal((await reserve(policy, "both", AbortSignal.abort()))?.status, 503);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[1]?.redirect, "error");
});
