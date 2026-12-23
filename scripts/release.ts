// The privileged job uses only Node built-ins and the checked-in manifest.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import pack from "./production-presets.json" with { type: "json" };

const repo = "openai/openai-fm";
const apex = "openai.fm";
const canonical = "www.openai.fm";
const shaPattern = /^[a-f0-9]{40}$/;
const deploymentPattern = /^dpl_[A-Za-z0-9]+$/;
const presets: Record<string, { sha256: string }> = pack.presets;

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

// Read Git objects, never untracked files, runner credentials or build output.
export function releaseFiles(revision: string) {
  if (!shaPattern.test(revision)) throw new Error("Expected an exact Git revision");
  const tree = execFileSync("git", ["ls-tree", "-rz", revision], { encoding: "utf8" });
  const sources = tree.split("\0").filter(Boolean).map(entry => {
    const match = /^100(?:644|755) blob ([a-f0-9]{40})\t([^\t\n]+)$/.exec(entry);
    if (!match) throw new Error("Expected regular files only");
    const [, blob, file] = match;
    if (file === ".env.example") return null;
    if (/(^|\/)(\.env[^/]*|\.vercel|hosted-presets|[^/]+\.pem)(\/|$)/i.test(file)) {
      throw new Error("Unexpected deployment input");
    }
    const data = execFileSync("git", ["cat-file", "blob", blob], { maxBuffer: 8_000_000 });
    return { file, data: data.toString("base64"), encoding: "base64" };
  }).filter(file => file !== null);
  // Vercel already holds these objects. A missing object must fail the release.
  const recordings = Object.entries(pack.presets).map(([id, { sha1, size }]) => ({
    file: `hosted-presets/${id}.wav`, sha: sha1, size,
  }));
  return [...sources, ...recordings];
}

type Deployment = {
  id: string;
  url: string;
  projectId?: string;
  project?: { id: string };
  readyState: string;
  target: string;
  meta: { githubCommitSha?: string };
};

async function api(path: string, body?: object) {
  const url = new URL(path, "https://api.vercel.com");
  url.searchParams.set("teamId", required("VERCEL_ORG_ID"));
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${required("VERCEL_TOKEN")}`,
      "content-type": "application/json",
    },
    body: body && JSON.stringify(body),
    redirect: "error", signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const code = (await response.json().catch(() => null))?.error?.code;
    const detail = typeof code === "string" && /^[a-z_]{1,60}$/i.test(code) ? code : "error";
    throw new Error(`Vercel ${path}: HTTP ${response.status} (${detail})`);
  }
  return response;
}

async function deployment(name: string): Promise<Deployment> {
  const d: Deployment = await (await api(`/v13/deployments/${name}`)).json();
  if ((d.projectId ?? d.project?.id) !== required("VERCEL_PROJECT_ID") ||
      !deploymentPattern.test(d.id) || d.target !== "production") {
    throw new Error("Unexpected deployment or project");
  }
  return d;
}

async function live() {
  const [root, www] = await Promise.all([deployment(apex), deployment(canonical)]);
  if (root.id !== www.id || root.readyState !== "READY" || www.readyState !== "READY") {
    throw new Error("Production domains do not agree on a ready deployment");
  }
  return www.id;
}

async function mainIsCurrent(revision: string) {
  const response = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/main`, {
    headers: { authorization: `Bearer ${required("GH_TOKEN")}` },
    redirect: "error", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Cannot confirm current main");
  const current = (await response.json()).object?.sha;
  if (!shaPattern.test(current)) throw new Error("Invalid main revision");
  return current === revision;
}

export async function probe(host: string, revision: string, bypass: string) {
  if (host !== canonical && !/^[a-z0-9-]+\.vercel\.app$/.test(host)) {
    throw new Error("Untrusted probe host");
  }
  async function request(domain: string, path: string, method = "GET") {
    const response = await fetch(`https://${domain}${path}`, {
      method, headers: { "x-vercel-protection-bypass": bypass },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(12_000),
    });
    if (response.headers.has("x-vercel-mitigated")) throw new Error("Edge challenge");
    return response;
  }
  if (host === canonical) {
    const redirect = await request(apex, "/");
    if (![301, 302, 307, 308].includes(redirect.status) ||
        redirect.headers.get("location") !== `https://${canonical}/`) {
      throw new Error("Unexpected apex redirect");
    }
  }
  const check = await request(host, "/api/hosted-check");
  if (check.status !== 200 || !/^application\/json\b/i.test(check.headers.get("content-type") ?? "") ||
      !check.headers.get("cache-control")?.split(",").some(v => v.trim().toLowerCase() === "no-store")) {
    throw new Error(`Hosted check unavailable or cacheable (HTTP ${check.status})`);
  }
  const data = await check.json().catch(() => null);
  if (data?.revision !== revision || data.id !== pack.defaultId ||
      data.sha256 !== presets[pack.defaultId].sha256) {
    throw new Error("Unexpected deployed revision or recording");
  }
  const page = await request(host, "/");
  const html = await page.text();
  const script = /<script [^>]*src="(\/_next\/static\/[^"]+\.js(?:\?[^"]*)?)"/.exec(html)?.[1];
  if (page.status !== 200 || !html.includes("<title>OpenAI.fm</title>") || !script ||
      !page.headers.get("content-security-policy")?.includes("frame-ancestors 'none'")) {
    throw new Error("Missing app shell or security policy");
  }
  const chunk = await request(host, script);
  if (chunk.status !== 200 || !chunk.headers.get("content-type")?.includes("javascript")) {
    throw new Error("App JavaScript unavailable");
  }
  // A valid but unused ID exercises the read-only database path.
  const share = await request(host, "/api/share?hash=00000000-0000-0000-0000-000000000000");
  if (share.status !== 404 || await share.text() !== "Not found") throw new Error("Share lookup failed");
  for (const path of ["/api/generate", "/api/share"]) {
    // No Origin or Sec-Fetch-Site. Hosted handlers must reject before any work.
    const rejection = await request(host, path, "POST");
    if (rejection.status !== 403) throw new Error(`Unexpected origin guard on ${path}`);
  }
  // POST would spend a download allowance if the origin check regressed.
  if ((await request(host, "/api/download")).status !== 405) {
    throw new Error("Unexpected download method guard");
  }
}

function report(line: string) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n\n`);
}

export async function release(revision: string) {
  if (!shaPattern.test(revision) || process.env.GITHUB_REPOSITORY !== repo ||
      process.env.GITHUB_REF !== "refs/heads/main" || process.env.GITHUB_EVENT_NAME !== "push") {
    throw new Error("Expected a main push");
  }
  const project = required("VERCEL_PROJECT_ID");
  const bypass = required("VERCEL_AUTOMATION_BYPASS_SECRET");
  if (!/^prj_[a-zA-Z0-9]+$/.test(project)) throw new Error("Invalid project");
  if (!await mainIsCurrent(revision)) throw new Error("Superseded before build. No deployment.");
  const previous = await live();
  report(`Previous deployment for rollback: ${previous}`);
  const response = await api("/v13/deployments?forceNew=1", {
    name: "openai-fm", project, target: "production", autoAssignCustomDomains: false,
    files: releaseFiles(revision),
    gitMetadata: { remoteUrl: `https://github.com/${repo}`, commitRef: "main", commitSha: revision, dirty: false },
    meta: { githubCommitSha: revision, githubCommitRef: "main", githubOrg: "openai", githubRepo: "openai-fm" },
    projectSettings: {
      skipGitConnectDuringLink: true,
      buildCommand: `node scripts/production-pack.ts ${revision} && npm run build`,
    },
  });
  const { id } = await response.json();
  if (!deploymentPattern.test(id)) throw new Error("Invalid candidate ID");
  report(`Candidate: ${id} for ${revision}`);
  for (let attempt = 0; ; attempt++) {
    const d = await deployment(id);
    if (d.id !== id || d.meta.githubCommitSha !== revision) throw new Error("Wrong candidate");
    if (d.readyState === "READY") {
      await probe(d.url, revision, bypass);
      break;
    }
    if (["ERROR", "CANCELED"].includes(d.readyState) || attempt >= 90) {
      throw new Error("Candidate failed or timed out");
    }
    await delay(5000);
  }
  report("Candidate passed hosted checks.");
  if (await live() !== previous) throw new Error("Production changed during the build");
  if (!await mainIsCurrent(revision)) throw new Error("Superseded during build. Left candidate staged.");
  // A lost response can still mean traffic switched. Always check both aliases.
  await api(`/v10/projects/${project}/promote/${id}`, {}).catch(() => {
    report("Promotion was not acknowledged. Checking live routing.");
  });
  for (let attempt = 0; ; attempt++) {
    try {
      if (await live() !== id) throw new Error("Domains have not switched");
      await probe(canonical, revision, bypass);
      if (await live() !== id) throw new Error("Production changed during verification");
      return report(`Verified ${revision} on both production domains.`);
    } catch (error) {
      if (attempt >= 5) {
        report(`Production verification failed. Inspect both domains before rolling back to ${previous}.`);
        throw error;
      }
      await delay(5000);
    }
  }
}

if (import.meta.main) await release(required("GITHUB_SHA"));
