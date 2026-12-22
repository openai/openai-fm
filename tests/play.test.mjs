import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = new URL("../src/components/PlayButton.tsx", import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    jsx: ts.JsxEmit.React,
  },
});

// Keep hook values between clicks and control the order of media events.
function player() {
  const state = { input: "あ".repeat(999), prompt: "い".repeat(999), voice: "coral" };
  const appStore = {
    getState: () => state,
    setState: (update) => Object.assign(state, update),
  };
  const hooks = [];
  let index;
  const react = {
    useRef: (current) => (hooks[index++] ??= { current }),
    useState(value) {
      const ref = react.useRef(value);
      return [ref.current, (next) => (ref.current = next)];
    },
    default: { createElement: (_, props, ...children) => ({ props, children }) },
  };
  const intervals = new Set();
  const page = {
    exports: {},
    require: (name) => (name === "react" ? react : { appStore }),
    navigator: { userAgent: "Safari", serviceWorker: { controller: {} } },
    URL, crypto, state, intervals,
    window: {
      location: { origin: "https://example.org" },
      setInterval: (fn) => { intervals.add(fn); return fn; },
    },
    clearInterval: (fn) => intervals.delete(fn),
    alerts: 0,
    alert: () => page.alerts++,
    Audio: class {
      constructor() { page.audio = this; }
      set src(url) {
        this.url = url;
        if (this.autoplay) this.play().catch(() => {});
      }
      get src() { return this.url; }
      async play() { this.onplay(); }
      pause() {}
    },
  };
  const render = () => {
    index = 0;
    return page.exports.default();
  };
  page.click = () => render().props.onClick();
  page.label = () => render().children.at(-1).children[0];
  page.load = () => runInNewContext(outputText, page);
  return page;
}

test("an error before onplay does not block the next click", async () => {
  const p = player();
  p.load();
  const normalPlay = p.Audio.prototype.play;
  p.Audio.prototype.play = async function () {
    this.onerror();
    throw new Error("media unavailable");
  };
  await p.click();
  const first = p.audio;
  p.Audio.prototype.play = normalPlay;
  await p.click();
  assert.notEqual(p.audio, first);
  assert.equal(p.label(), "Stop");
  assert.equal(p.alerts, 1);
});

test("a media error releases Play, even when pause arrives first", async () => {
  const p = player();
  p.load();
  await p.click();
  const old = p.audio;
  old.error = {};
  old.onpause();
  old.onerror();
  assert.equal(p.label(), "Play");
  assert.equal(p.state.latestAudioUrl, null);
  assert.equal(p.intervals.size, 0);
  await p.click();
  old.onerror();
  old.onplay();
  old.onended();
  assert.equal(p.label(), "Stop");
  assert.equal(p.state.latestAudioUrl, p.audio.src);
  assert.equal(p.intervals.size, 1);
  assert.equal(p.alerts, 1);
});

test("rejected play can be retried without a media error event", async () => {
  const p = player();
  p.load();
  const play = p.Audio.prototype.play;
  p.Audio.prototype.play = () => Promise.reject(new Error("blocked"));
  await p.click();
  assert.equal(p.label(), "Play");
  assert.equal(p.state.latestAudioUrl, null);
  p.Audio.prototype.play = play;
  await p.click();
  assert.equal(p.label(), "Stop");
});

test("a suspended analyser leaves native audio connected", async () => {
  const p = player();
  p.navigator.userAgent = "Chrome";
  p.AudioContext = class { state = "suspended"; };
  p.load();
  await p.click();
  assert.equal(p.label(), "Stop");
});

test("before worker activation, long scripts use one POST and release the blob on Stop", async () => {
  const p = player();
  p.navigator.serviceWorker.controller = null;
  let calls = 0;
  p.fetch = async (url, options) => {
    calls++;
    assert.equal(url, "/api/generate");
    assert.equal(options.method, "POST");
    for (const key of ["input", "prompt", "voice"]) {
      assert.equal(options.body.get(key), p.state[key]);
    }
    return new Response("audio", { headers: { "Content-Type": "audio/wav" } });
  };
  p.load();
  await p.click();
  assert.equal(p.label(), "Stop");
  assert.equal(calls, 1);
  const src = p.audio.src;
  assert.match(src, /^blob:/);
  await p.click();
  await assert.rejects(fetch(src));
});

for (const [name, response] of Object.entries({
  "API failure": () => new Response(null, { status: 429 }),
  HTML: () => new Response("error", { headers: { "Content-Type": "text/html" } }),
  "empty audio": () => new Response(null, { headers: { "Content-Type": "audio/wav" } }),
  "network failure": () => Promise.reject(new Error("offline")),
})) {
  test(name + " before worker activation releases Play", async () => {
    const p = player();
    p.navigator.serviceWorker.controller = null;
    p.fetch = response;
    p.load();
    await p.click();
    assert.equal(p.alerts, 1);
    assert.equal(p.label(), "Play");
    p.navigator.serviceWorker.controller = {};
    await p.click();
    assert.equal(p.label(), "Stop");
  });
}
