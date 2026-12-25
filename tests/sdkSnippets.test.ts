import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { WebSocketServer } from "ws";

import { generateAudio, wavHeader } from "../src/lib/generateAudio.ts";
import { getCodeSnippet } from "../src/lib/codeSnippet.ts";
import { sample, snippetSources } from "../src/lib/snippetSources.ts";
import { readingEvent, REALTIME_MODEL } from "../src/lib/realtime.ts";

// Exercise the installed SDK and standalone examples without a key or internet access.
test("the server and copied TypeScript confirm the selected voice before reading", async (t) => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  t.after(() => {
    for (const client of server.clients) client.terminate();
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseURL = `ws://127.0.0.1:${address.port}/v1`;
  const options = { ...sample, voice: "ash" };
  const session = (voice: string) => ({ type: "realtime", audio: { output: { voice } } });
  let confirmedVoice = options.voice;
  const requests: unknown[] = [];
  server.on("connection", (socket, request) => {
    socket.on("message", (data) => {
      const event = JSON.parse(data.toString());
      requests.push([request.url, event]);
      if (event.type === "session.update") {
        socket.send(JSON.stringify({ type: "session.updated", session: session(confirmedVoice) }));
        return;
      }
      for (const delta of ["AQI=", "AwQ="]) {
        socket.send(JSON.stringify({ type: "response.output_audio.delta", delta }));
      }
      socket.send(JSON.stringify({ type: "response.done", response: { status: "completed" } }));
    });
    socket.send(JSON.stringify({ type: "session.created" }));
  });

  const expected = Buffer.concat([wavHeader(4), Buffer.from([1, 2, 3, 4])]);
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    OPENAI_BASE_URL: baseURL,
    OPENAI_API_KEY: "test",
    HTTPS_PROXY: "http://127.0.0.1:9",
    NO_PROXY: "*",
  };
  const previous = process.env;
  process.env = env;
  try {
    const result = await generateAudio(options, "test", AbortSignal.timeout(5000));
    assert.deepEqual(result, expected);
  } finally {
    process.env = previous;
  }

  // Run a non-default selection with access to the repo's installed SDK.
  const cwd = await mkdtemp(join(process.cwd(), ".fm-example-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, "speech.mts"), getCodeSnippet("ts", options, snippetSources));
  const runExample = () => promisify(execFile)(process.execPath, [
    "--experimental-strip-types", "speech.mts",
  ], { cwd, env, timeout: 10000 });
  await runExample();
  assert.deepEqual(await readFile(join(cwd, "speech.wav")), expected);
  const url = `/v1/realtime?model=${REALTIME_MODEL}`;
  const update = [url, { type: "session.update", session: session(options.voice) }];
  const request = [url, readingEvent(options)];
  assert.deepEqual(requests, [update, request, update, request]);

  confirmedVoice = "marin";
  requests.length = 0;
  await assert.rejects(runExample(), /Session voice mismatch/);
  assert.deepEqual(requests, [update]);
});

test("the copied cURL command posts literal form fields and saves the WAV", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "fm-curl-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const wav = Buffer.concat([wavHeader(2), Buffer.from([1, 2])]);
  const requests: unknown[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({
      method: request.method,
      url: request.url,
      type: request.headers["content-type"],
      fields: Object.fromEntries(new URLSearchParams(body)),
    });
    response.writeHead(200, { "Content-Type": "audio/wav" });
    response.end(wav);
  });
  server.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  for (const options of [
    sample,
    { input: "@literal + & = 🎤", prompt: "", voice: "cedar" },
    {
      input: "a\0b\u001b[201~\r\n'&+",
      prompt: "Keep \u009b201~ and \u202e intact.",
      voice: "marin",
    },
    {
      input: "It's $(printf expanded) and `printf expanded`\n'quoted' $HOME",
      prompt: "Don't change \"quotes\" or C:\\audio.",
      voice: "alloy",
    },
  ]) {
    const command = getCodeSnippet("curl", options, snippetSources);
    assert.doesNotMatch(command.replaceAll("\n", ""), /[\p{Cc}\p{Bidi_Control}]/u);
    await promisify(execFile)("sh", ["-c", command], {
      cwd, env: { NODE_ENV: "test", PATH: process.env.PATH, HOME: cwd, OPENAI_FM_URL: origin }, timeout: 5000,
    });
    assert.deepEqual(requests.splice(0), [{
      method: "POST", url: "/api/generate",
      type: "application/x-www-form-urlencoded", fields: options,
    }]);
    assert.deepEqual(await readFile(join(cwd, "speech.wav")), wav);
  }
});
