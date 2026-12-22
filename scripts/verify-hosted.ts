import { createHash } from "node:crypto";
import { preset, recordingId } from "../src/hosted/cache.ts";
import { LIBRARY, DEFAULT_LIBRARY } from "../src/lib/library.ts";
import type { LibraryEntry } from "../src/lib/types.ts";

const args = process.argv.slice(2);
const [target, revision] = args;
const local = args.length === 1 && (target === "--list" || target === "--local");
if (!local && (args.length !== 2 || !target || !URL.canParse(target) ||
    !target.startsWith("https://") || new URL(target).origin !== target || !/^[a-f0-9]{40}$/.test(revision))) {
  throw new Error("Expected --list, --local, or an HTTPS origin and full Git commit SHA");
}
const idFor = (entry: LibraryEntry) => recordingId({ ...entry, voice: "marin" });

if (target === "--list") {
  for (const entry of Object.values(LIBRARY)) {
    console.log(entry.name, `${idFor(entry)}.wav`);
  }
} else {
  for (const entry of Object.values(LIBRARY)) {
    if (!await preset(idFor(entry))) throw new Error(`Invalid or missing recording for ${entry.name}`);
  }
  console.log("All local Marin presets passed WAV validation.");
  if (!local) {
    const url = new URL(target);
    const id = idFor(DEFAULT_LIBRARY);
    const wav = await preset(id);
    if (!wav) throw new Error("Missing default preset");
    const sha256 = createHash("sha256").update(wav).digest("hex");
    const response = await fetch(new URL("/api/hosted-check", url), {
      signal: AbortSignal.timeout(10000), redirect: "error", cache: "no-store",
    });
    if (!response.ok || !response.headers.get("cache-control")?.includes("no-store")) {
      throw new Error(`Hosted check failed or is cacheable. HTTP ${response.status}`);
    }
    const data = await response.json();
    if (data.revision !== revision || data.id !== id || data.sha256 !== sha256) {
      throw new Error("Deployment revision or preset differs from the verified local pack");
    }
    console.log("Verified deployed revision and default preset.");
  }
}
