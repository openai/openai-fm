import type { ClientRequest, IncomingMessage } from "node:http";
import { Agent } from "node:https";
import OpenAI from "openai";
import type { OpenAIRealtimeError } from "openai/realtime/index";
import { OpenAIRealtimeWS } from "openai/realtime/ws";
import type {
  ResponseAudioDeltaEvent,
  ResponseDoneEvent,
  SessionUpdatedEvent,
  SessionUpdateEvent,
} from "openai/resources/realtime/realtime";
import { readingEvent, REALTIME_MODEL, type SpeechOptions } from "./realtime.ts";

// Keep a complete WAV below common serverless response limits.
const MAX_PCM_BYTES = 4_000_000;
const TIMEOUT_MS = 60_000;

export class GenerationError extends Error {
  readonly status: number;
  readonly code?: "model_not_found";

  constructor(status = 502, code?: "model_not_found") {
    super("Audio generation failed");
    this.status = status;
    this.code = code;
  }
}

function realtimeError(code: unknown) {
  if (code === "invalid_api_key") return new GenerationError(503);
  if (code === "model_not_found") return new GenerationError(404, code);
  return new GenerationError(code === "rate_limit_exceeded" ? 429 : 502);
}

async function handshakeError(response: IncomingMessage) {
  const status = response.statusCode;
  if (status !== 401 && status !== 403 && status !== 404) {
    return new GenerationError(status === 429 ? 429 : 502);
  }

  // A proxy can also reject the handshake. Only trust an explicit error code
  // in a small JSON response, and never forward the upstream message.
  const fallback = new GenerationError(status === 401 ? 502 : status);
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > 8192) return fallback;
      chunks.push(chunk);
    }
    const code = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.error?.code;
    if (status !== 404 && code === "invalid_api_key") return realtimeError(code);
    if (status !== 401 && code === "model_not_found") return new GenerationError(status, code);
  } catch {
    // Keep the generic response for truncated or non-JSON rejections.
  }
  return fallback;
}

// Keep the npm and ALL_PROXY fallbacks used by existing installations.
export function realtimeAgent(env: NodeJS.ProcessEnv) {
  const setting = (name: string) => env[name] || env[name.toUpperCase()];
  const proxy = setting("npm_config_https_proxy") || setting("https_proxy") ||
    setting("npm_config_proxy") || setting("all_proxy");
  if (!proxy) return;

  const url = new URL(proxy.includes("://") ? proxy : `https://${proxy}`);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Unsupported HTTPS proxy protocol");
  }
  const bypass = setting("npm_config_no_proxy") || setting("no_proxy");
  return new Agent({
    proxyEnv: {
      NODE_ENV: env.NODE_ENV,
      HTTPS_PROXY: url.href,
      NO_PROXY: bypass?.replace(/\s+/g, ","),
    },
  });
}

function connect(apiKey: string) {
  const client = new OpenAI({ apiKey });
  return new OpenAIRealtimeWS(
    {
      model: REALTIME_MODEL,
      options: {
        // Explicit ws:// endpoints use HTTP and cannot take an HTTPS agent.
        agent: new URL(client.baseURL).protocol === "ws:" ? undefined : realtimeAgent(process.env),
        maxPayload: 1024 * 1024,
        handshakeTimeout: 10_000,
        perMessageDeflate: false,
      },
    },
    client
  );
}

export function wavHeader(size: number) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + size, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(48000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(size, 40);
  return header;
}

interface RealtimeConnection {
  send(event: SessionUpdateEvent | ReturnType<typeof readingEvent>): void;
  close(): void;
  on(event: "error", listener: (error: OpenAIRealtimeError) => void): void;
  on(event: "session.updated", listener: (event: SessionUpdatedEvent) => void): void;
  on(event: "response.output_audio.delta", listener: (event: ResponseAudioDeltaEvent) => void): void;
  on(event: "response.done", listener: (event: ResponseDoneEvent) => void): void;
  socket: {
    terminate(): void;
    once(event: "open", listener: () => void): void;
    on(event: "close", listener: () => void): void;
    on(event: "unexpected-response", listener: (request: ClientRequest, response: IncomingMessage) => void): void;
  };
}

export async function generateAudio(
  options: SpeechOptions,
  apiKey: string,
  signal: AbortSignal,
  openConnection: (key: string) => RealtimeConnection = connect
) {
  signal.throwIfAborted();
  const rt = openConnection(apiKey);
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let phase: "connecting" | "configuring" | "reading" | "settled" = "connecting";
    const timeout = setTimeout(() => finish(new GenerationError(504)), TIMEOUT_MS);
    const abort = () => finish(new DOMException("Aborted", "AbortError"));

    function finish(error?: Error) {
      if (phase === "settled") return;
      phase = "settled";
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      if (error) {
        reject(error);
        rt.socket.terminate();
      } else {
        resolve(Buffer.concat([wavHeader(size), ...chunks]));
        rt.close();
      }
    }

    signal.addEventListener("abort", abort, { once: true });
    rt.on("error", (error) => finish(realtimeError(error.error?.code)));
    rt.socket.on("close", () => finish(new GenerationError()));
    rt.socket.on("unexpected-response", async (request, response) => {
      const error = await handshakeError(response);
      request.destroy();
      finish(error);
    });
    rt.socket.once("open", () => {
      if (phase !== "connecting") return;
      // A response-only override can drift toward the session's default voice.
      phase = "configuring";
      rt.send({
        type: "session.update",
        session: { type: "realtime", audio: { output: { voice: options.voice } } },
      });
    });
    rt.on("session.updated", ({ session }) => {
      if (phase !== "configuring") return;
      if (session?.type !== "realtime" || session.audio?.output?.voice !== options.voice) {
        return finish(new GenerationError());
      }
      phase = "reading";
      rt.send(readingEvent(options));
    });
    rt.on("response.output_audio.delta", ({ delta }) => {
      if (phase !== "reading" || typeof delta !== "string" || !delta) {
        return finish(new GenerationError());
      }
      const chunk = Buffer.from(delta, "base64");
      size += chunk.length;
      if (size > MAX_PCM_BYTES || chunk.toString("base64") !== delta) {
        return finish(new GenerationError());
      }
      chunks.push(chunk);
    });
    rt.on("response.done", ({ response }) => {
      if (response?.status === "failed") {
        return finish(realtimeError(response.status_details?.error?.code));
      }
      // audio.done can precede a cancelled or incomplete response.
      if (response?.status !== "completed" || !size || size % 2) {
        return finish(new GenerationError());
      }
      finish();
    });
  });
}
