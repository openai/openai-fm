import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { get } from "node:https";
import { createServer } from "node:net";
import { test } from "node:test";
import { require as tsRequire } from "tsx/cjs/api";

const { generateAudio, realtimeAgent } = tsRequire("../src/lib/generateAudio.ts", import.meta.url);
const { readingEvent } = tsRequire("../src/lib/realtime.ts", import.meta.url);
const options = { input: "Hello?", prompt: "Slowly", voice: "marin" };

test("Realtime tunnels HTTPS through the configured proxy and respects NO_PROXY", async (t) => {
  // Use the same loopback listener as the proxy and the destination. A tunnel
  // starts with CONNECT, while a direct connection starts with a TLS handshake.
  const packets = [];
  const server = createServer((socket) => {
    socket.once("data", (packet) => {
      packets.push(packet);
      socket.end();
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const host = `127.0.0.1:${server.address().port}`;
  const proxy = `http://${host}`;
  const probe = (env) => new Promise((resolve) => {
    // The listener disconnects after the first packet in both cases.
    get(`https://${host}/`, { agent: realtimeAgent(env) }).on("error", resolve);
  });
  await probe({ HTTPS_PROXY: proxy });
  await probe({ ALL_PROXY: proxy });
  await probe({ npm_config_https_proxy: proxy, NO_PROXY: "localhost 127.0.0.1" });
  assert.equal(packets.length, 3);
  for (const packet of packets.slice(0, 2)) {
    assert.ok(packet.toString().startsWith(`CONNECT ${host} HTTP/`));
  }
  assert.equal(packets[2][0], 0x16);
  assert.equal(realtimeAgent({}), undefined);
  assert.throws(() => realtimeAgent({ HTTPS_PROXY: "socks://localhost" }), /Unsupported/);
});

function reading() {
  const controller = new AbortController();
  const socket = new EventEmitter();
  const sent = [];
  socket.send = (event) => sent.push(JSON.parse(event));
  socket.terminate = () => socket.emit("close");
  socket.close = () => socket.emit("close");
  const result = generateAudio(options, "mock", controller.signal, () => socket);
  socket.emit("open");
  const message = (event) => socket.emit("message", JSON.stringify(event));
  const delta = (bytes) => message({
    type: "response.output_audio.delta",
    delta: Buffer.from(bytes).toString("base64"),
  });
  const done = (status) => message({ type: "response.done", response: { status } });
  return { controller, socket, result, sent, message, delta, done };
}

test("one independent reading produces an ordered mono 24 kHz PCM WAV", async () => {
  const { sent, result, delta, message, done } = reading();
  assert.deepEqual(sent, [readingEvent(options)]);
  const { response } = sent[0];
  assert.equal(response.input[0].content[0].text, options.input);
  assert.equal(response.audio.output.voice, "marin");
  assert.match(response.instructions, /Slowly/);
  delta([1, 2]);
  delta([3, 4]);
  message({ type: "response.output_audio.done" });
  done("completed");
  const wav = await result;
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ");
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), 4);
  assert.deepEqual([...wav.subarray(44)], [1, 2, 3, 4]);
});

test("no partial, empty, corrupt or oversized recordings escape", async () => {
  for (const simulate of [
    ({ done }) => done("completed"),
    ({ delta, done }) => { delta([1]); done("completed"); },
    ({ delta, message, done }) => {
      delta([1, 2]);
      message({ type: "response.output_audio.done" });
      done("incomplete");
    },
    ({ delta }) => delta(Buffer.alloc(4_000_002)),
    ({ message }) => message({ type: "response.output_audio.delta", delta: "QQ?!Q=" }),
    ({ socket }) => socket.emit("message", "{"),
    ({ socket }) => socket.emit("close"),
    ({ socket }) => socket.emit("error", new Error("private")),
  ]) {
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
