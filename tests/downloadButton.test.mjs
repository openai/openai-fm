import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { act, create } from "react-test-renderer";
import { require as tsRequire } from "tsx/cjs/api";
import ts from "typescript";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../src/hooks/useRecording.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

const helper = ts.transpileModule(
  readFileSync(new URL("../src/lib/downloadAudio.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }
).outputText;

for (const failure of [
  "setup", "network", "http", "body", "empty audio", "HTML", "url", "append", "click",
]) {
  test(`download recovers from ${failure} failure and permits retry`, async () => {
    let fail = true;
    let downloads = 0;
    const createdUrls = [];
    const revokedUrls = [];
    const attached = new Set();
    const exports = {};
    const state = { input: "hello", prompt: "calm", voice: "alloy" };
    const context = {
      exports,
      require: (name) => {
        if (name === "@/lib/realtime") return tsRequire("../src/lib/realtime.ts", import.meta.url);
        if (name === "@/lib/store") {
          return {
            appStore: {
              useState: (select) => select(state),
              getState: () => state,
              subscribe: () => () => {},
            },
          };
        }
        if (name === "@/lib/downloadAudio") {
          const sandbox = { exports: {}, URL: context.URL, document: context.document };
          vm.runInNewContext(helper, sandbox);
          return sandbox.exports;
        }
        return require(name);
      },
      AbortController,
      URLSearchParams: class extends URLSearchParams {
        constructor(params) {
          super(params);
          if (fail && failure === "setup") throw new Error("cannot build form");
        }
      },
      URL: {
        createObjectURL: () => {
          if (fail && failure === "url") throw new Error("cannot create URL");
          const url = `blob:audio-${createdUrls.length}`;
          createdUrls.push(url);
          return url;
        },
        revokeObjectURL: (url) => revokedUrls.push(url),
      },
      document: {
        createElement: () => {
          const link = {
            click: () => {
              if (fail && failure === "click") throw new Error("download blocked");
              downloads++;
            },
            remove: () => attached.delete(link),
          };
          return link;
        },
        body: {
          appendChild: (link) => {
            if (fail && failure === "append") throw new Error("cannot attach link");
            attached.add(link);
          },
          removeChild: (link) => attached.delete(link),
        },
      },
      fetch: async () => {
        if (fail && failure === "network") throw new Error("offline");
        const httpError = fail && failure === "http";
        return {
          ok: !httpError,
          status: httpError ? 500 : 200,
          blob: async () => {
            if (fail && failure === "body") throw new Error("interrupted body");
            if (fail && failure === "empty audio") return new Blob([], { type: "audio/wav" });
            if (fail && failure === "HTML") return new Blob(["<html>"], { type: "text/html" });
            return new Blob(["audio"], { type: "audio/mpeg" });
          },
        };
      },
      console: { error: () => {} },
    };
    vm.runInNewContext(compiled, context);
    let recording;
    function Consumer() {
      recording = exports.useRecording();
      return null;
    }

    let renderer;
    try {
      await act(async () => { renderer = create(React.createElement(Consumer)); });
      await act(async () => { await recording.download(); });
      assert.equal(downloads, 0, "an error must not be saved as audio");
      assert.equal(recording.downloading, false);
      assert.ok(recording.error);
      if (failure === "empty audio" || failure === "HTML") {
        assert.equal(createdUrls.length, 0, "invalid audio must not get a download URL");
      }
      assert.equal(attached.size, 0, "failed downloads must not leave anchors");
      assert.deepStrictEqual(revokedUrls, createdUrls, "failed downloads must release created URLs");
      fail = false;
      await act(async () => { await recording.download(); });
      assert.equal(downloads, 1);
      assert.equal(recording.error, "");
      assert.equal(attached.size, 0, "successful downloads must remove anchors");
      assert.deepStrictEqual(revokedUrls, createdUrls, "successful downloads must release created URLs");
      assert.equal(recording.downloading, false);
    } finally {
      if (renderer) await act(async () => renderer.unmount());
    }
  });
}
