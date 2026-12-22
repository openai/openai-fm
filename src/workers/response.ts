import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";

// Next prerenders both legacy URLs at build time. Older registrations expect
// a classic script and must not be redirected to a different worker URL.
export async function GET() {
  const source = await readFile(join(process.cwd(), "src/workers/retire.ts"), "utf8");
  return new Response(stripTypeScriptTypes(source), {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
}
