import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { require as tsRequire } from "tsx/cjs/api";
import ts from "typescript";

const { MODEL_ACCESS_MESSAGE } = tsRequire("../src/lib/realtime.ts", import.meta.url);
const source = new URL("../src/hooks/useRecording.ts", import.meta.url);
const { outputText } = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});

function ok() {
  return new Response("audio", { headers: { "Content-Type": "audio/wav" } });
}

// Keep hook values between clicks and control the order of media events.
function player(hosted = false) {
  const state = { input: "あ".repeat(999), prompt: "い".repeat(999), voice: "coral" };
  const appStore = {
    getState: () => state,
    useState: (selector) => selector(state),
    subscribe: (fn) => { page.changed = fn; return () => { page.changed = null; }; },
  };
  const hooks = [];
  let index;
  const react = {
    useRef: (current) => (hooks[index++] ??= { current }),
    useState(value) {
      const ref = react.useRef(value);
      return [ref.current, (next) => (ref.current = next)];
    },
    useCallback: (callback) => callback,
    useEffect: (callback) => { page.cleanup ??= callback(); },
  };
  const page = {
    exports: {},
    downloads: 0,
    require: (name) => name === "react" ? react : {
      appStore,
      MODEL_ACCESS_MESSAGE,
      downloadAudio: () => { page.downloads++; },
    },
    navigator: { serviceWorker: { controller: {} } },
    URL, URLSearchParams, AbortController, DOMException, state,
    fetch: ok,
    Audio: class {
      constructor() { page.audio = this; }
      async play() { this.onplay(); }
      pause() {}
    },
  };
  runInNewContext(outputText, page);
  page.render = () => {
    index = 0;
    return page.exports.useRecording(hosted);
  };
  page.click = () => page.render().play();
  return page;
}

test("an error before onplay does not block the next click", async () => {
  const p = player();
  const normalPlay = p.Audio.prototype.play;
  p.Audio.prototype.play = async function () {
    this.onerror();
    throw new Error("media unavailable");
  };
  await p.click();
  const first = p.audio;
  assert.ok(p.render().error);
  p.Audio.prototype.play = normalPlay;
  await p.click();
  assert.notEqual(p.audio, first);
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
  p.cleanup();
});

test("a media error releases Play even when pause arrives first", async () => {
  const p = player();
  await p.click();
  const old = p.audio;
  old.error = {};
  old.onpause();
  old.onerror();
  assert.equal(p.render().playback, "idle");
  assert.ok(p.render().error);
  await assert.rejects(fetch(old.src));
  await p.click();
  old.onerror();
  old.onplay();
  old.onended();
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
  p.cleanup();
});

test("rejected play can be retried without a media error event", async () => {
  const p = player();
  const play = p.Audio.prototype.play;
  p.Audio.prototype.play = () => Promise.reject(new Error("blocked"));
  await p.click();
  assert.equal(p.render().playback, "idle");
  assert.ok(p.render().error);
  p.Audio.prototype.play = play;
  await p.click();
  assert.equal(p.render().playback, "playing");
  p.cleanup();
});

test("retrying blocked playback plays synchronously without a second POST", async (t) => {
  const p = player();
  p.fetch = t.mock.fn(ok);
  const play = p.Audio.prototype.play;
  p.Audio.prototype.play = () => Promise.reject(new DOMException("Blocked", "NotAllowedError"));
  await p.click();
  assert.equal(p.render().playback, "idle");
  assert.match(p.render().error, /Play again/);
  await assert.rejects(fetch(p.audio.src));

  const retry = t.mock.fn(play);
  p.Audio.prototype.play = retry;
  const result = p.click();
  // Even awaiting an already resolved promise would delay play past this point.
  assert.equal(retry.mock.callCount(), 1);
  await result;
  assert.equal(p.fetch.mock.callCount(), 1);
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
  p.cleanup();
});

test("a suspended analyser leaves native audio connected", async () => {
  const p = player();
  p.AudioContext = class { state = "suspended"; close() {} };
  await p.click();
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().analyser, null);
  await p.click();
  p.cleanup();
});

for (const controller of [null, {}]) {
  test(`long scripts use one POST and release the blob on Stop (worker ${!!controller})`, async () => {
    const p = player();
    p.navigator.serviceWorker.controller = controller;
    let calls = 0;
    p.fetch = async (url, options) => {
      calls++;
      assert.equal(url, "/api/generate");
      assert.equal(options.method, "POST");
      for (const key of ["input", "prompt", "voice"]) {
        assert.equal(options.body.get(key), p.state[key]);
      }
      return ok();
    };
    await p.click();
    assert.equal(p.render().playback, "playing");
    assert.equal(calls, 1);
    const src = p.audio.src;
    assert.match(src, /^blob:/);
    await p.click();
    await assert.rejects(fetch(src));
    await p.click();
    assert.equal(calls, 1);
    p.cleanup();
  });
}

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
    await p.click();
    assert.ok(p.render().error);
    assert.equal(p.render().playback, "idle");
    p.fetch = ok;
    await p.click();
    assert.equal(p.render().playback, "playing");
    p.cleanup();
  });
}

test("an old model rejection cannot interrupt a new recording", async (t) => {
  const p = player();
  t.after(() => p.cleanup());
  const denied = () => new Response("private", {
    status: 404, headers: { "X-Generation-Error": "model_not_found" },
  });
  p.fetch = denied;
  await p.click();
  assert.equal(p.render().error, MODEL_ACCESS_MESSAGE);
  const { promise, resolve } = Promise.withResolvers();
  p.fetch = () => promise;
  const pending = p.click();
  p.changed({ ...p.state, input: "new" }, p.state);
  p.fetch = ok;
  await p.click();
  resolve(denied());
  await pending;
  assert.equal(p.render().error, "");
  assert.equal(p.render().playback, "playing");
});

test("a late response cannot take over playback after an edit", async () => {
  const p = player();
  let release;
  let signal;
  p.fetch = (_, options) => {
    signal = options.signal;
    return new Promise((resolve) => { release = resolve; });
  };
  const first = p.click();
  const oldAudio = p.audio;
  p.changed({ ...p.state, input: "new" }, p.state);
  assert.equal(signal.aborted, true);
  p.fetch = ok;
  await p.click();
  release(ok());
  await first;
  assert.equal(oldAudio.src, undefined);
  assert.equal(p.render().playback, "playing");
  p.cleanup();
});

test("Play and Download finish from one POST and an edit replaces the recording", async (t) => {
  const p = player();
  t.after(() => p.cleanup());
  const { promise, resolve } = Promise.withResolvers();
  p.fetch = t.mock.fn(() => promise);
  const pending = [p.click(), p.render().download()];
  assert.equal(p.render().downloading, true);
  resolve(ok());
  await Promise.all(pending);
  assert.equal(p.fetch.mock.callCount(), 1);
  assert.equal(p.fetch.mock.calls[0].arguments[1].method, "POST");
  assert.equal(p.downloads, 1);
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().downloading, false);
  await p.click();

  const previous = { ...p.state };
  p.state.input = "Updated";
  p.changed(p.state, previous);
  p.fetch.mock.mockImplementation(ok);
  await p.render().download();
  await p.click();
  assert.equal(p.fetch.mock.callCount(), 2);
  assert.equal(p.fetch.mock.calls[1].arguments[1].body.get("input"), "Updated");
  assert.equal(p.downloads, 2);
  assert.equal(p.render().playback, "playing");
});

test("a rejected key releases Play and Download for retry without exposing details", async (t) => {
  const p = player();
  t.after(() => p.cleanup());
  p.fetch = t.mock.fn(() => new Response("private key details", { status: 503 }));
  await Promise.all([p.click(), p.render().download()]);
  assert.equal(p.fetch.mock.callCount(), 1);
  assert.match(p.render().error, /valid OpenAI API key/);
  assert.doesNotMatch(p.render().error, /private key details/);
  assert.equal(p.render().playback, "idle");
  assert.equal(p.render().downloading, false);
  assert.equal(p.downloads, 0);

  p.fetch.mock.mockImplementation(ok);
  await p.render().download();
  await p.click();
  assert.equal(p.fetch.mock.callCount(), 2);
  assert.equal(p.downloads, 1);
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
});

test("Play can recover from cancellation followed by a rate limit", async (t) => {
  const p = player();
  t.after(() => p.cleanup());
  const { promise, resolve } = Promise.withResolvers();
  p.fetch = t.mock.fn(ok);
  p.fetch.mock.mockImplementationOnce(() => promise);
  p.fetch.mock.mockImplementationOnce(() => new Response(null, { status: 429 }), 1);
  const pending = p.click();
  await p.click();
  assert.equal(p.fetch.mock.calls[0].arguments[1].signal.aborted, true);
  await p.click();
  resolve(ok());
  await pending;
  assert.equal(p.render().playback, "idle");
  assert.match(p.render().error, /Too many requests/);
  await p.click();
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
  assert.equal(p.fetch.mock.callCount(), 3);
});

for (const first of ["play", "download"]) {
  for (const cancel of ["play", "download"]) {
    test(`start ${first} first, then cancel only ${cancel} during generation`, async (t) => {
      const page = player();
      const { promise, resolve } = Promise.withResolvers();
      page.fetch = t.mock.fn(() => promise);
      const other = first === "play" ? "download" : "play";
      const pending = [page.render()[first](), page.render()[other]()];
      await page.render()[cancel]();
      assert.equal(page.fetch.mock.calls[0].arguments[1].signal.aborted, false);
      resolve(ok());
      await Promise.all(pending);
      assert.equal(page.fetch.mock.callCount(), 1);
      assert.equal(page.downloads, cancel === "play" ? 1 : 0);
      assert.equal(page.render().playback, cancel === "play" ? "idle" : "playing");
      assert.equal(page.render().downloading, false);
      assert.equal(page.render().error, "");
      page.cleanup();
    });
  }
}

test("cancelling both actions aborts generation when the last one cancels", async () => {
  const page = player();
  const { promise, resolve } = Promise.withResolvers();
  let signal;
  page.fetch = (_, options) => { signal = options.signal; return promise; };
  const pending = [page.click(), page.render().download()];
  await page.render().download();
  assert.equal(signal.aborted, false);
  await page.click();
  assert.equal(signal.aborted, true);
  resolve(ok());
  await Promise.all(pending);
  assert.equal(page.downloads, 0);
  assert.equal(page.render().playback, "idle");
  page.cleanup();
});

test("hosted exports reserve once per click and denial preserves playback", async t => {
  const p = player(true);
  t.after(() => p.cleanup());
  const calls = [];
  p.fetch = (url, options) => {
    calls.push([url, options.body?.get("intent")]);
    return url === "/api/generate" ? ok() :
      new Response(null, { status: 429, headers: { "X-Demo-Error": "download" } });
  };
  await p.render().download();
  await p.click();
  await p.render().download();
  assert.deepEqual(calls, [["/api/generate", "download"], ["/api/download", undefined]]);
  assert.equal(p.downloads, 1);
  assert.equal(p.render().playback, "playing");
  assert.ok(p.render().limited);
  assert.match(p.render().error, /weekly/);
});

test("a cancelled hosted authorization cannot download a later recording", async t => {
  const p = player(true);
  t.after(() => p.cleanup());
  await p.click();
  const { promise, resolve } = Promise.withResolvers();
  const auth = Promise.withResolvers();
  p.fetch = (_, options) => {
    auth.resolve(options.signal);
    return promise;
  };
  const pending = p.render().download();
  const signal = await auth.promise;
  await p.render().download();
  assert.equal(signal.aborted, true);
  p.fetch = () => new Response(null, { status: 204 });
  await p.render().download();
  resolve(new Response(null, { status: 204 }));
  await pending;
  assert.equal(p.downloads, 1);
  assert.equal(p.render().playback, "playing");
});

test("hosted errors separate demo quotas, upstream limits and storage failures", async t => {
  const p = player(true);
  t.after(() => p.cleanup());
  for (const [status, code, expected] of [
    [429, "generation", /daily/],
    [429, "", /Too many/],
    [503, "unavailable", /temporarily/],
  ]) {
    p.fetch = () => new Response("private", { status, headers: { "X-Demo-Error": code } });
    await p.click();
    assert.match(p.render().error, expected);
    assert.equal(p.render().limited, code === "generation");
  }
});

test("cancelling a hosted export after Stop keeps the completed recording", async t => {
  const p = player(true);
  t.after(() => p.cleanup());
  const calls = [];
  const started = Promise.withResolvers();
  const auth = Promise.withResolvers();
  p.fetch = url => {
    calls.push(url);
    if (url === "/api/generate") return ok();
    started.resolve();
    return auth.promise;
  };
  await p.click();
  await p.click();
  const pending = p.render().download();
  await started.promise;
  await p.render().download();
  await p.click();
  auth.resolve(new Response(null, { status: 204 }));
  await pending;
  assert.equal(p.downloads, 0);
  assert.equal(p.render().playback, "playing");
  assert.deepEqual(calls, ["/api/generate", "/api/download"]);
});

for (const scenario of ["play", "cancel", "unavailable"]) {
  test(`a Play joining a hosted export respects the result and cancellation (${scenario})`, async t => {
    const p = player(true);
    t.after(() => p.cleanup());
    const initial = Promise.withResolvers();
    const calls = [];
    p.fetch = (_, { body }) => {
      calls.push(body.get("intent"));
      return calls.length === 1 ? initial.promise : ok();
    };
    const pending = [p.render().download(), p.click()];
    if (scenario === "cancel") await p.click();
    initial.resolve(new Response(null, {
      status: scenario === "unavailable" ? 503 : 429,
      headers: { "X-Demo-Error": scenario === "unavailable" ? "unavailable" : "download" },
    }));
    await Promise.all(pending);
    assert.equal(p.downloads, 0);
    assert.equal(p.render().downloading, false);
    assert.equal(p.render().playback, scenario === "play" ? "playing" : "idle");
    assert.deepEqual(calls, scenario === "play" ? ["download", null] : ["download"]);
    assert.match(p.render().error, scenario === "unavailable" ? /temporarily/ : /weekly/);
  });
}

for (const retry of [false, true]) {
  test(`a cancelled export's late denial leaves Play and any replacement alone (retry=${retry})`, async t => {
    const p = player(true);
    t.after(() => p.cleanup());
    const first = Promise.withResolvers();
    const calls = [];
    p.fetch = (url, { body }) => {
      calls.push(url);
      if (url === "/api/download") return new Response(null, { status: 204 });
      return body.has("intent") ? first.promise : ok();
    };
    const pending = [p.render().download(), p.click()];
    await p.render().download();
    if (retry) pending.push(p.render().download());
    first.resolve(new Response(null, { status: 429, headers: { "X-Demo-Error": "download" } }));
    await Promise.all(pending);
    assert.equal(p.render().error, "");
    assert.equal(p.render().playback, "playing");
    assert.equal(p.render().downloading, false);
    assert.equal(p.downloads, retry ? 1 : 0);
    assert.deepEqual(calls, ["/api/generate", "/api/generate", ...(retry ? ["/api/download"] : [])]);
  });
}

test("a playback error does not cancel an independent export awaiting approval", async t => {
  const p = player(true);
  t.after(() => p.cleanup());
  await p.click();
  const started = Promise.withResolvers();
  const auth = Promise.withResolvers();
  p.fetch = (_, { signal }) => {
    started.resolve(signal);
    return auth.promise;
  };
  const pending = p.render().download();
  const signal = await started.promise;
  p.audio.onerror();
  assert.equal(p.render().playback, "idle");
  assert.equal(p.render().downloading, true);
  assert.equal(signal.aborted, false);
  auth.resolve(new Response(null, { status: 204 }));
  await pending;
  assert.equal(p.downloads, 1);
  assert.equal(p.render().downloading, false);
});
