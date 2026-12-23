import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { checkManifest } from "../scripts/production-pack.ts";
import pack from "../scripts/production-presets.json" with { type: "json" };
import { probe, release } from "../scripts/release.ts";

const revision = existsSync(".git") ? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() : "a".repeat(40);
const candidate = "openai-candidate.vercel.app";
const canonical = "www.openai.fm";
const expected = {
  revision, id: pack.defaultId,
  sha256: Object.entries(pack.presets).find(([id]) => id === pack.defaultId)?.[1].sha256,
};

test("the production manifest matches the current readings and default voice", checkManifest);

function site(url: URL, options?: RequestInit) {
  assert.equal(options?.redirect, "manual");
  const headers = new Headers(options?.headers);
  assert.equal(headers.get("x-vercel-protection-bypass"), "verification");
  assert.equal(headers.has("authorization"), false);
  if (url.hostname === "openai.fm") return Response.redirect("https://www.openai.fm/", 308);
  assert.ok([candidate, canonical].includes(url.hostname));
  if (options?.method === "POST") {
    assert.ok(["/api/generate", "/api/share"].includes(url.pathname));
    assert.equal(options.body, undefined);
    return new Response(null, { status: 403 });
  }
  switch (url.pathname) {
    case "/api/hosted-check":
      return Response.json(expected, { headers: { "cache-control": "private, no-store" } });
    case "/":
      return new Response('<title>OpenAI.fm</title><script src="/_next/static/client.js"></script>', {
        headers: { "content-security-policy": "frame-ancestors 'none'" },
      });
    case "/_next/static/client.js":
      return new Response("", { headers: { "content-type": "application/javascript" } });
    case "/api/share":
      assert.equal(url.search, "?hash=00000000-0000-0000-0000-000000000000");
      return new Response("Not found", { status: 404 });
    case "/api/download":
      return new Response(null, { status: 405 });
    default:
      throw new Error("Unexpected request");
  }
}

test("release checks never follow redirects, accept challenges or trust an arbitrary host", async t => {
  const headers = { "cache-control": "no-store" };
  const failures = [
    Response.redirect("https://example.org/"),
    new Response(null, { status: 429, headers: { "x-vercel-mitigated": "challenge" } }),
    new Response(null, { status: 503 }),
    Response.json(expected),
    Response.json({ ...expected, revision: "0".repeat(40) }, { headers }),
    Response.json({ ...expected, sha256: "0".repeat(64) }, { headers }),
    Response.json({ ...expected, id: "0".repeat(64) }, { headers }),
  ];
  const stub = t.mock.method(globalThis, "fetch", async () => failures.shift());
  await assert.rejects(probe("example.vercel.app.attacker.test", revision, "verification"), /Untrusted/);
  assert.equal(stub.mock.callCount(), 0);
  while (failures.length) {
    await assert.rejects(probe(candidate, revision, "verification"), /Hosted check|Unexpected deployed|challenge/);
  }
});

const scenarios = ["healthy", "stale", "broken", "drift", "failed", "lost-response"] as const;

function simulate(t: TestContext, scenario: typeof scenarios[number]) {
  const env = {
    GITHUB_REPOSITORY: "openai/openai-fm", GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "push",
    GH_TOKEN: "github", VERCEL_ORG_ID: "team_test", VERCEL_PROJECT_ID: "prj_test",
    VERCEL_TOKEN: "deploy", VERCEL_AUTOMATION_BYPASS_SECRET: "verification",
  };
  const original = process.env;
  process.env = { ...original, ...env };
  delete process.env.GITHUB_STEP_SUMMARY;
  t.after(() => { process.env = original; });
  const events: string[] = [];
  let active = "dpl_previous";
  t.mock.method(globalThis, "fetch", async (input: string | URL, options?: RequestInit) => {
    const url = new URL(input);
    const headers = new Headers(options?.headers);
    if (url.host === "api.github.com") {
      assert.equal(headers.get("authorization"), "Bearer github");
      assert.equal(options?.redirect, "error");
      assert.equal(url.pathname, "/repos/openai/openai-fm/git/ref/heads/main");
      return Response.json({ object: { sha: scenario === "stale" && events.length ? "b".repeat(40) : revision } });
    }
    if (url.host !== "api.vercel.com") {
      if (url.pathname === "/api/hosted-check") {
        events.push(url.host);
        if (scenario === "broken") return new Response(null, { status: 503 });
      }
      return site(url, options);
    }
    assert.equal(headers.get("authorization"), "Bearer deploy");
    assert.equal(options?.redirect, "error");
    assert.equal(url.searchParams.get("teamId"), "team_test");
    if (url.pathname === "/v13/deployments") {
      const body = JSON.parse(String(options?.body));
      assert.equal(body.autoAssignCustomDomains, false);
      assert.equal(body.target, "production");
      assert.equal(body.gitMetadata.commitSha, revision);
      assert.equal(body.gitMetadata.remoteUrl, "https://github.com/openai/openai-fm");
      assert.equal(body.projectSettings.buildCommand, `node scripts/production-pack.ts ${revision} && npm run build`);
      assert.ok(body.files.some((f: { file: string }) => f.file === "scripts/check-usage.sql"));
      assert.equal(body.files.some((f: { file: string }) => f.file.includes(".env")), false);
      const recordings = body.files.filter((f: { file: string }) => f.file.startsWith("hosted-presets/"));
      assert.equal(recordings.length, Object.keys(pack.presets).length);
      assert.ok(recordings.every((f: { sha: string }) => /^[0-9a-f]{40}$/.test(f.sha)));
      events.push("create");
      return Response.json({ id: "dpl_candidate" });
    }
    if (url.pathname === "/v10/projects/prj_test/promote/dpl_candidate") {
      events.push("promote");
      active = "dpl_candidate";
      if (scenario === "lost-response") throw new Error("timeout");
      return new Response(null, { status: 202 });
    }
    const staged = url.pathname === "/v13/deployments/dpl_candidate";
    if (scenario === "drift" && staged) active = "dpl_other";
    return Response.json({
      projectId: "prj_test", target: "production", url: candidate, id: staged ? "dpl_candidate" : active,
      meta: { githubCommitSha: revision }, readyState: staged && scenario === "failed" ? "ERROR" : "READY",
    });
  });
  return events;
}

for (const scenario of scenarios) {
  test(`production rollout from Git: ${scenario}`, { skip: !existsSync(".git") }, async t => {
    const events = simulate(t, scenario);
    if (scenario === "healthy" || scenario === "lost-response") {
      await release(revision);
      assert.deepEqual(events, ["create", candidate, "promote", canonical]);
    } else {
      await assert.rejects(release(revision), /Superseded|Hosted check|Production changed|Candidate failed/);
      assert.ok(events.includes("create"));
      assert.ok(!events.includes("promote"));
    }
  });
}
