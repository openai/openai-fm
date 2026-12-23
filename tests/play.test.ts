import assert from "node:assert/strict";
import { mock, test, type TestContext } from "node:test";
import { locales } from "../src/lib/messages.ts";
import { MODEL_ACCESS_MESSAGE, type SpeechOptions } from "../src/lib/realtime.ts";

type RecordingFetch = (url: string, options: {
  method: string;
  signal: AbortSignal;
  body?: URLSearchParams;
}) => Response | Promise<Response>;

function ok() {
  return new Response("audio", { headers: { "Content-Type": "audio/wav" } });
}

// Node isolates test files. Reset the simulated hooks and media elements for
// each test, while importing the same ESM hook that runs in the browser.
let current: ReturnType<typeof createPlayer>;
mock.module("react", {
  exports: {
    useRef: (value: unknown) => current.ref(value),
    useState(value: unknown) {
      const ref = current.ref(value);
      return [ref.current, (next: unknown) => { ref.current = next; }];
    },
    useCallback: (callback: unknown) => callback,
    useEffect(effect: () => () => void) {
      current.cleanup ??= effect();
    },
  },
});
mock.module("../src/lib/store.ts", {
  exports: {
    useMessages: () => locales.en.messages,
    appStore: {
      getState: () => current.state,
      useState: (select: (state: SpeechOptions) => boolean) => select(current.state),
      subscribe(listener: (next: SpeechOptions, previous: SpeechOptions) => void) {
        current.changed = listener;
        return () => { current.changed = undefined; };
      },
    },
  },
});
mock.module("../src/lib/downloadAudio.ts", {
  exports: { downloadAudio() { current.downloads++; } },
});

const { useRecording } = await import("../src/hooks/useRecording.ts");
const readBlob = globalThis.fetch;

function createPlayer(t: TestContext, hosted: boolean) {
  const state = { input: "あ".repeat(999), prompt: "い".repeat(999), voice: "coral" };
  const hooks: { current: unknown }[] = [];
  let index = 0;
  let audio: Audio;
  class Audio {
    src!: string;
    error?: object;
    onplay!: () => void;
    onpause!: () => void;
    onerror!: () => void;
    onended!: () => void;
    constructor() { audio = this; }
    async play() { this.onplay(); }
    pause() {}
  }

  const serviceWorker: { controller: object | null } = { controller: {} };
  const fetch = t.mock.fn<RecordingFetch>(ok);
  t.mock.method(globalThis, "fetch", fetch);
  Reflect.set(globalThis, "Audio", Audio);
  Reflect.set(navigator, "serviceWorker", serviceWorker);
  t.after(() => {
    current.cleanup?.();
    Reflect.deleteProperty(globalThis, "Audio");
    Reflect.deleteProperty(globalThis, "AudioContext");
    Reflect.deleteProperty(navigator, "serviceWorker");
  });

  return {
    state, fetch, serviceWorker, Audio,
    downloads: 0,
    get audio() { return audio; },
    changed: undefined as ((next: SpeechOptions, previous: SpeechOptions) => void) | undefined,
    cleanup: undefined as (() => void) | undefined,
    ref(value: unknown) {
      hooks[index] ??= { current: value };
      return hooks[index++];
    },
    render() {
      index = 0;
      // biome-ignore lint/correctness/useHookAtTopLevel: This test renderer supplies the mocked React hooks above.
      return useRecording(hosted);
    },
    click() { return this.render().play(); },
  };
}

function player(t: TestContext, hosted = false) {
  current = createPlayer(t, hosted);
  return current;
}

test("an error before onplay does not block the next click", async (t) => {
  const p = player(t);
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
});

test("a media error releases Play even when pause arrives first", async (t) => {
  const p = player(t);
  await p.click();
  const old = p.audio;
  old.error = {};
  old.onpause();
  old.onerror();
  assert.equal(p.render().playback, "idle");
  assert.ok(p.render().error);
  await assert.rejects(readBlob(old.src));
  await p.click();
  old.onerror();
  old.onplay();
  old.onended();
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
});

test("rejected play can be retried without a media error event", async (t) => {
  const p = player(t);
  const play = p.Audio.prototype.play;
  p.Audio.prototype.play = () => Promise.reject(new Error("blocked"));
  await p.click();
  assert.equal(p.render().playback, "idle");
  assert.ok(p.render().error);
  p.Audio.prototype.play = play;
  await p.click();
  assert.equal(p.render().playback, "playing");
});

test("retrying blocked playback plays synchronously without a second POST", async (t) => {
  const p = player(t);
  const play = p.Audio.prototype.play;
  p.Audio.prototype.play = () => Promise.reject(new DOMException("Blocked", "NotAllowedError"));
  await p.click();
  assert.equal(p.render().playback, "idle");
  assert.match(p.render().error, /Play again/);
  await assert.rejects(readBlob(p.audio.src));

  const retry = t.mock.fn(play);
  p.Audio.prototype.play = retry;
  const result = p.click();
  // Even awaiting an already resolved promise would delay play past this point.
  assert.equal(retry.mock.callCount(), 1);
  await result;
  assert.equal(p.fetch.mock.callCount(), 1);
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().error, "");
});

test("a suspended analyser leaves native audio connected", async (t) => {
  const p = player(t);
  Reflect.set(globalThis, "AudioContext", class { state = "suspended"; close() {} });
  await p.click();
  assert.equal(p.render().playback, "playing");
  assert.equal(p.render().analyser, null);
  await p.click();
});

for (const controller of [null, {}]) {
  test(`long scripts use one POST and release the blob on Stop (worker ${!!controller})`, async (t) => {
    const p = player(t);
    p.serviceWorker.controller = controller;
    let calls = 0;
    p.fetch.mock.mockImplementation(async (url, options) => {
      calls++;
      assert.equal(url, "/api/generate");
      assert.equal(options.method, "POST");
      for (const key of ["input", "prompt", "voice"] as const) {
        assert.equal(options.body?.get(key), p.state[key]);
      }
      return ok();
    });
    await p.click();
    assert.equal(p.render().playback, "playing");
    assert.equal(calls, 1);
    const src = p.audio.src;
    assert.match(src, /^blob:/);
    await p.click();
    await assert.rejects(readBlob(src));
    await p.click();
    assert.equal(calls, 1);
  });
}

for (const [name, response] of Object.entries({
  "API failure": () => new Response(null, { status: 429 }),
  HTML: () => new Response("error", { headers: { "Content-Type": "text/html" } }),
  "empty audio": () => new Response(null, { headers: { "Content-Type": "audio/wav" } }),
  "network failure": () => Promise.reject(new Error("offline")),
})) {
  test(`${name} before worker activation releases Play`, async (t) => {
    const p = player(t);
    p.serviceWorker.controller = null;
    p.fetch.mock.mockImplementation(response);
    await p.click();
    assert.ok(p.render().error);
    assert.equal(p.render().playback, "idle");
    p.fetch.mock.mockImplementation(ok);
    await p.click();
    assert.equal(p.render().playback, "playing");
  });
}

test("an old model rejection cannot interrupt a new recording", async (t) => {
  const p = player(t);
  const denied = () => new Response("private", {
    status: 404, headers: { "X-Generation-Error": "model_not_found" },
  });
  p.fetch.mock.mockImplementation(denied);
  await p.click();
  assert.equal(p.render().error, MODEL_ACCESS_MESSAGE);
  const { promise, resolve } = Promise.withResolvers<Response>();
  p.fetch.mock.mockImplementation(() => promise);
  const pending = p.click();
  assert.ok(p.changed);
  p.changed({ ...p.state, input: "new" }, p.state);
  p.fetch.mock.mockImplementation(ok);
  await p.click();
  resolve(denied());
  await pending;
  assert.equal(p.render().error, "");
  assert.equal(p.render().playback, "playing");
});

test("a late response cannot take over playback after an edit", async (t) => {
  const p = player(t);
  const { promise, resolve } = Promise.withResolvers<Response>();
  p.fetch.mock.mockImplementation(() => promise);
  const first = p.click();
  const oldAudio = p.audio;
  const { signal } = p.fetch.mock.calls[0].arguments[1];
  assert.ok(p.changed);
  p.changed({ ...p.state, input: "new" }, p.state);
  assert.equal(signal.aborted, true);
  p.fetch.mock.mockImplementation(ok);
  await p.click();
  resolve(ok());
  await first;
  assert.equal(oldAudio.src, undefined);
  assert.equal(p.render().playback, "playing");
});

test("Play and Download finish from one POST and an edit replaces the recording", async (t) => {
  const p = player(t);
  const { promise, resolve } = Promise.withResolvers<Response>();
  p.fetch.mock.mockImplementation(() => promise);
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
  assert.ok(p.changed);
  p.changed(p.state, previous);
  p.fetch.mock.mockImplementation(ok);
  await p.render().download();
  await p.click();
  assert.equal(p.fetch.mock.callCount(), 2);
  assert.equal(p.fetch.mock.calls[1].arguments[1].body?.get("input"), "Updated");
  assert.equal(p.downloads, 2);
  assert.equal(p.render().playback, "playing");
});

test("a rejected key releases Play and Download for retry without exposing details", async (t) => {
  const p = player(t);
  p.fetch.mock.mockImplementation(() => new Response("private key details", { status: 503 }));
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
  const p = player(t);
  const { promise, resolve } = Promise.withResolvers<Response>();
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

for (const first of ["play", "download"] as const) {
  for (const cancel of ["play", "download"] as const) {
    test(`start ${first} first, then cancel only ${cancel} during generation`, async (t) => {
      const page = player(t);
      const { promise, resolve } = Promise.withResolvers<Response>();
      page.fetch.mock.mockImplementation(() => promise);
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
    });
  }
}

test("cancelling both actions aborts generation when the last one cancels", async (t) => {
  const page = player(t);
  const { promise, resolve } = Promise.withResolvers<Response>();
  page.fetch.mock.mockImplementation(() => promise);
  const pending = [page.click(), page.render().download()];
  const { signal } = page.fetch.mock.calls[0].arguments[1];
  await page.render().download();
  assert.equal(signal.aborted, false);
  await page.click();
  assert.equal(signal.aborted, true);
  resolve(ok());
  await Promise.all(pending);
  assert.equal(page.downloads, 0);
  assert.equal(page.render().playback, "idle");
});

test("hosted exports reserve once per click and denial preserves playback", async t => {
  const p = player(t, true);
  const calls: [string, string | null | undefined][] = [];
  p.fetch.mock.mockImplementation((url, options) => {
    calls.push([url, options.body?.get("intent")]);
    return url === "/api/generate" ? ok() :
      new Response(null, { status: 429, headers: { "X-Demo-Error": "download" } });
  });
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
  const p = player(t, true);
  await p.click();
  const { promise, resolve } = Promise.withResolvers<Response>();
  const auth = Promise.withResolvers<AbortSignal>();
  p.fetch.mock.mockImplementation((_, options) => {
    auth.resolve(options.signal);
    return promise;
  });
  const pending = p.render().download();
  const signal = await auth.promise;
  await p.render().download();
  assert.equal(signal.aborted, true);
  p.fetch.mock.mockImplementation(() => new Response(null, { status: 204 }));
  await p.render().download();
  resolve(new Response(null, { status: 204 }));
  await pending;
  assert.equal(p.downloads, 1);
  assert.equal(p.render().playback, "playing");
});

test("hosted errors separate demo quotas, upstream limits and storage failures", async t => {
  const p = player(t, true);
  for (const [status, code, expected] of [
    [429, "generation", /daily/],
    [429, "", /Too many/],
    [503, "unavailable", /temporarily/],
  ] as const) {
    p.fetch.mock.mockImplementation(() => new Response("private", { status, headers: { "X-Demo-Error": code } }));
    await p.click();
    assert.match(p.render().error, expected);
    assert.equal(p.render().limited, code === "generation");
  }
});

test("cancelling a hosted export after Stop keeps the completed recording", async t => {
  const p = player(t, true);
  const calls: string[] = [];
  const started = Promise.withResolvers<void>();
  const auth = Promise.withResolvers<Response>();
  p.fetch.mock.mockImplementation(url => {
    calls.push(url);
    if (url === "/api/generate") return ok();
    started.resolve();
    return auth.promise;
  });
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
    const p = player(t, true);
    const initial = Promise.withResolvers<Response>();
    const calls: (string | null)[] = [];
    p.fetch.mock.mockImplementation((_, { body }) => {
      assert.ok(body);
      calls.push(body.get("intent"));
      return calls.length === 1 ? initial.promise : ok();
    });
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
    const p = player(t, true);
    const first = Promise.withResolvers<Response>();
    const calls: string[] = [];
    p.fetch.mock.mockImplementation((url, { body }) => {
      calls.push(url);
      if (url === "/api/download") return new Response(null, { status: 204 });
      assert.ok(body);
      return body.has("intent") ? first.promise : ok();
    });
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
  const p = player(t, true);
  await p.click();
  const started = Promise.withResolvers<AbortSignal>();
  const auth = Promise.withResolvers<Response>();
  p.fetch.mock.mockImplementation((_, { signal }) => {
    started.resolve(signal);
    return auth.promise;
  });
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
