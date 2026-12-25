import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { get } from "node:https";
import { createServer } from "node:net";
import { test } from "node:test";
import { generateAudio, realtimeAgent } from "../src/lib/generateAudio.ts";
import { readingEvent } from "../src/lib/realtime.ts";

const options = { input: "Hello?", prompt: "Slowly", voice: "ash" };
const update = {
  type: "session.update",
  session: { type: "realtime", audio: { output: { voice: options.voice } } },
};
const confirmed = { type: "session.updated", session: update.session };

test("Realtime tunnels HTTPS through the configured proxy and respects NO_PROXY", async (t) => {
  // Use the same loopback listener as the proxy and the destination. A tunnel
  // starts with CONNECT, while a direct connection starts with a TLS handshake.
  const packets: Buffer[] = [];
  const server = createServer((socket) => {
    socket.once("data", (packet) => {
      packets.push(Buffer.from(packet));
      socket.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const host = `127.0.0.1:${address.port}`;
  const proxy = `http://${host}`;
  const probe = (env: Record<string, string>) => new Promise<Error>((resolve) => {
    // The listener disconnects after the first packet in both cases.
    const agent = realtimeAgent({ NODE_ENV: "test", ...env });
    get(`https://${host}/`, { agent }).on("error", resolve);
  });
  await probe({ HTTPS_PROXY: proxy });
  await probe({ ALL_PROXY: proxy });
  await probe({ npm_config_https_proxy: proxy, NO_PROXY: "localhost 127.0.0.1" });
  assert.equal(packets.length, 3);
  for (const packet of packets.slice(0, 2)) {
    assert.ok(packet.toString().startsWith(`CONNECT ${host} HTTP/`));
  }
  assert.equal(packets[2][0], 0x16);
  assert.equal(realtimeAgent({ NODE_ENV: "test" }), undefined);
  assert.throws(() => realtimeAgent({ NODE_ENV: "test", HTTPS_PROXY: "socks://localhost" }), /Unsupported/);
});

function connect() {
  const controller = new AbortController();
  const sent: unknown[] = [];
  const socket = new class extends EventEmitter {
    terminate() { this.emit("close"); }
  }();
  const rt = Object.assign(new EventEmitter(), {
    socket,
    send(event: unknown) { sent.push(event); },
    close() { socket.emit("close"); },
  });
  const result = generateAudio(options, "mock", controller.signal, () => rt);
  socket.emit("open");
  const message = (event: { type: string; [key: string]: unknown }) => rt.emit(event.type, event);
  const delta = (bytes: number[] | Buffer) => message({
    type: "response.output_audio.delta",
    delta: Buffer.from(bytes).toString("base64"),
  });
  const done = (status: string) => message({ type: "response.done", response: { status } });
  return { controller, rt, socket, result, sent, message, delta, done };
}

function reading() {
  const request = connect();
  request.message(confirmed);
  return request;
}

test("only a matching session update starts one reading with the selected voice", async () => {
  const { sent, result, delta, message, done } = connect();
  message({ type: "session.created", session: update.session });
  assert.deepEqual(sent, [update]);
  message(confirmed);
  message(confirmed);
  const request = readingEvent(options);
  assert.deepEqual(sent, [update, request]);
  const { response } = request;
  assert.equal(response.input[0].content[0].text, options.input);
  assert.equal(response.audio.output.voice, "ash");
  assert.match(response.instructions, /Slowly/);
  delta([1, 2]);
  delta([3, 4]);
  message({ type: "response.output_audio.done" });
  done("completed");
  const wav = Buffer.from(await result);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ");
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), 4);
  assert.deepEqual([...wav.subarray(44)], [1, 2, 3, 4]);
});

test("a missing or wrong session voice or premature audio fails before requesting a reading", async () => {
  for (const event of [
    { type: "session.updated" },
    { type: "session.updated", session: { type: "realtime", audio: {} } },
    { type: "session.updated", session: { type: "realtime", audio: { output: { voice: "marin" } } } },
    { type: "response.output_audio.delta", delta: "AQI=" },
  ]) {
    const { sent, result, message } = connect();
    message(event);
    await assert.rejects(result, { status: 502, message: "Audio generation failed" });
    message(confirmed);
    assert.deepEqual(sent, [update]);
  }
});

test("late acknowledgements cannot start cancelled, failed or timed-out readings", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const aborted = connect();
  aborted.controller.abort();
  await assert.rejects(aborted.result, { name: "AbortError" });
  const failed = connect();
  failed.message({ type: "error", error: { code: "rate_limit_exceeded" } });
  await assert.rejects(failed.result, { status: 429 });
  const expired = connect();
  t.mock.timers.tick(60_000);
  await assert.rejects(expired.result, { status: 504 });
  for (const request of [aborted, failed, expired]) {
    request.message(confirmed);
    assert.deepEqual(request.sent, [update]);
  }
});

test("session setup and audio generation share the same deadline", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { message, result } = connect();
  t.mock.timers.tick(59_000);
  message(confirmed);
  t.mock.timers.tick(1_000);
  await assert.rejects(result, { status: 504 });
});

test("no partial, empty, corrupt or oversized recordings escape", async () => {
  const failures: ((request: ReturnType<typeof reading>) => void)[] = [
    ({ done }) => done("completed"),
    ({ delta, done }) => { delta([1]); done("completed"); },
    ({ delta, message, done }) => {
      delta([1, 2]);
      message({ type: "response.output_audio.done" });
      done("incomplete");
    },
    ({ delta }) => delta(Buffer.alloc(4_000_002)),
    ({ message }) => message({ type: "response.output_audio.delta", delta: "QQ?!Q=" }),
    ({ message }) => message({ type: "response.done" }),
    ({ socket }) => socket.emit("close"),
    ({ rt }) => rt.emit("error", new Error("private")),
  ];
  for (const simulate of failures) {
    const request = reading();
    simulate(request);
    await assert.rejects(request.result, { status: 502, message: "Audio generation failed" });
  }
});

test("Realtime errors and failed readings classify codes without returning partial audio", async () => {
  for (const [code, status] of [
    ["invalid_api_key", 503],
    ["model_not_found", 404],
    ["rate_limit_exceeded", 429],
    ["other", 502],
  ]) {
    const error = { code, message: "private" };
    for (const event of [
      { type: "error", error },
      { type: "response.done", response: { status: "failed", status_details: { error } } },
    ]) {
      const { delta, message, result } = reading();
      delta([1, 2]);
      message(event);
      await assert.rejects(result, {
        status,
        code: code === "model_not_found" ? code : undefined,
        message: "Audio generation failed",
      });
    }
  }
});

test("rate limits, caller abort and deadline all close the connection", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const rate = reading();
  rate.message({ type: "error", error: { code: "rate_limit_exceeded" } });
  await assert.rejects(rate.result, { status: 429 });

  const cancelled = reading();
  const terminate = t.mock.method(cancelled.socket, "terminate");
  cancelled.controller.abort();
  await assert.rejects(cancelled.result, { name: "AbortError" });
  assert.equal(terminate.mock.callCount(), 1);

  const slow = reading();
  t.mock.timers.tick(60_000);
  await assert.rejects(slow.result, { status: 504 });
});
