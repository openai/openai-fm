import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { preset, presetIds, recordingId } from "../src/hosted/cache.ts";
import { hostedPolicy } from "../src/hosted/policy.ts";
import { DEFAULT_LIBRARY } from "../src/lib/library.ts";
import pack from "./production-presets.json" with { type: "json" };

export function checkManifest() {
  if (pack.defaultId !== recordingId({ ...DEFAULT_LIBRARY, voice: "marin" }) ||
      Object.keys(pack.presets).length !== presetIds.size) {
    throw new Error("Update the reviewed production presets for this library");
  }
  for (const [id, file] of Object.entries(pack.presets)) {
    if (!presetIds.has(id) || !/^[a-f0-9]{40}$/.test(file.sha1) ||
        !/^[a-f0-9]{64}$/.test(file.sha256) || !Number.isSafeInteger(file.size) ||
        file.size <= 44 || file.size > 4_000_044 || file.size % 2) {
      throw new Error(`Invalid production preset manifest entry: ${id}`);
    }
  }
}

export async function checkPack() {
  checkManifest();
  for (const [id, file] of Object.entries(pack.presets)) {
    const wav = await preset(id);
    if (!wav || wav.byteLength !== file.size ||
        createHash("sha256").update(wav).digest("hex") !== file.sha256 ||
        createHash("sha1").update(wav).digest("hex") !== file.sha1) {
      throw new Error(`Missing or changed production preset: ${id}`);
    }
  }
  console.log(`Verified ${presetIds.size} reviewed recordings.`);
}

export async function checkProduction(revision: string) {
  // Exercise the same policy parser as the API without reserving any quota.
  const request = new Request("https://www.openai.fm/", {
    headers: { "x-vercel-forwarded-for": "192.0.2.1" },
  });
  const policy = hostedPolicy(request);
  if (process.env.VERCEL_ENV !== "production" || !/^[0-9a-f]{40}$/.test(revision) ||
      process.env.VERCEL_GIT_COMMIT_SHA !== revision || !policy) {
    throw new Error("Invalid production settings or unexpected Git revision");
  }
  try {
    const sql = neon(policy.database, {
      fetchOptions: { signal: AbortSignal.timeout(10_000), cache: "no-store", redirect: "error" },
    });
    const [row] = await sql.query(readFileSync(new URL("./check-usage.sql", import.meta.url), "utf8"));
    if (row?.ready !== true) throw new Error();
  } catch {
    // Provider errors can include connection details. Keep them out of build logs.
    throw new Error("Production quota storage check failed");
  }
  console.log("Verified production limits and database permissions.");
}

if (import.meta.main) {
  await checkProduction(process.argv[2]);
  await checkPack();
}
