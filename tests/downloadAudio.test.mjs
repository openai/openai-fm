import assert from "node:assert/strict";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

const { downloadAudio } = tsRequire("../src/lib/downloadAudio.ts", import.meta.url);

test("reject non-audio and empty responses before creating links", () => {
  for (const blob of [
    new Blob(["error"], { type: "text/plain" }),
    new Blob([], { type: "audio/wav" }),
  ]) {
    assert.throws(() => downloadAudio(blob, "test"), /Unexpected audio/);
  }
});

test("name the download from the blob type and release the URL even if clicking fails", (t) => {
  const urls = [];
  const revoked = [];
  const saved = [];
  let fail = false;
  t.mock.method(URL, "createObjectURL", () => {
    const url = `blob:audio-${urls.length}`;
    urls.push(url);
    return url;
  });
  t.mock.method(URL, "revokeObjectURL", (url) => revoked.push(url));
  const attached = new Set();
  globalThis.document = {
    body: { appendChild(link) { attached.add(link); } },
    createElement() {
      return {
        click() {
          if (fail) throw new Error("Click failed");
          saved.push(this.download);
        },
        remove() { attached.delete(this); },
      };
    },
  };
  t.after(() => { delete globalThis.document; });

  for (const type of ["audio/mpeg", "audio/wav;rate=24000"]) {
    downloadAudio(new Blob(["audio"], { type }), "test");
  }
  assert.deepEqual(saved, ["test.mp3", "test.wav"]);
  fail = true;
  const audio = new Blob(["audio"], { type: "audio/wav" });
  assert.throws(() => downloadAudio(audio, "test"), /Click failed/);
  assert.equal(attached.size, 0);
  assert.deepEqual(revoked, urls);
});
