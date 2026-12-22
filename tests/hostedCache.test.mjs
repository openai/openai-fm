import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

const { preset, presetIds, recordingId, RecordingCache } = tsRequire("../src/hosted/cache.ts", import.meta.url);
const { LIBRARY } = tsRequire("../src/lib/library.ts", import.meta.url);
const { wavHeader } = tsRequire("../src/lib/generateAudio.ts", import.meta.url);

test("only the full preset with Marin can read a valid packaged WAV", async t => {
  const folder = await mkdtemp(join(tmpdir(), "fm-test-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, "hosted-presets"));
  t.mock.method(process, "cwd", () => folder);
  const options = { ...LIBRARY.Calm, voice: "marin" };
  const id = recordingId(options);
  assert.equal(presetIds.size, Object.keys(LIBRARY).length);
  for (const change of [{ prompt: "" }, { voice: "cedar" }, { input: "Different" }]) {
    assert.equal(presetIds.has(recordingId({ ...options, ...change })), false);
  }
  assert.equal(await preset("../arbitrary"), null);
  assert.equal(await preset(id), null);
  const file = join(folder, "hosted-presets", id + ".wav");
  await writeFile(file, "invalid");
  assert.equal(await preset(id), null);
  const wav = Buffer.concat([wavHeader(2), Buffer.alloc(2)]);
  await writeFile(file, wav);
  assert.deepEqual(await preset(id), Uint8Array.from(wav));
});

test("dynamic reuse is client-specific, time-limited and bounded by bytes and entries", t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const cache = new RecordingCache(4, 2, 100);
  const bytes = new Uint8Array(2);
  cache.put("a", "1", bytes);
  cache.put("a", "1", bytes);
  assert.equal(cache.get("b", "1"), null);
  assert.equal(cache.get("a", "2"), null);
  cache.put("a", "2", bytes);
  assert.equal(cache.get("a", "1"), bytes);
  cache.put("a", "3", new Uint8Array(1));
  assert.equal(cache.get("a", "1"), null);
  cache.put("a", "4", new Uint8Array(4));
  assert.equal(cache.get("a", "3"), null);
  cache.put("a", "5", new Uint8Array(5));
  assert.equal(cache.get("a", "5"), null);
  assert.equal(cache.get("a", "4").length, 4);
  now = 100;
  assert.equal(cache.get("a", "4"), null);
});
