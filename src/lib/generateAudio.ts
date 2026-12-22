import type { ClientRequest, IncomingMessage } from "node:http";
import { Agent } from "node:https";
import WebSocket from "ws";
import { readingEvent, REALTIME_URL, type SpeechOptions } from "./realtime.ts";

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
  return new WebSocket(REALTIME_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
    agent: realtimeAgent(process.env),
    maxPayload: 1024 * 1024,
    handshakeTimeout: 10_000,
    perMessageDeflate: false,
  });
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

interface RealtimeSocket {
  send(event: string): void;
  close(): void;
  terminate(): void;
  on(event: "open" | "error" | "close", listener: () => void): void;
  on(event: "message", listener: (data: WebSocket.RawData) => void): void;
  on(event: "unexpected-response", listener: (request: ClientRequest, response: IncomingMessage) => void): void;
}

export async function generateAudio(
  options: SpeechOptions,
  apiKey: string,
  signal: AbortSignal,
  openSocket: (key: string) => RealtimeSocket = connect
) {
  signal.throwIfAborted();
  const socket = openSocket(apiKey);
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const timeout = setTimeout(() => finish(new GenerationError(504)), TIMEOUT_MS);
    const abort = () => finish(new DOMException("Aborted", "AbortError"));

    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      if (error) {
        reject(error);
        socket.terminate();
      } else {
        resolve(Buffer.concat([wavHeader(size), ...chunks]));
        socket.close();
      }
    }

    signal.addEventListener("abort", abort, { once: true });
    socket.on("error", () => finish(new GenerationError()));
    socket.on("close", () => finish(new GenerationError()));
    socket.on("unexpected-response", async (request, response) => {
      const error = await handshakeError(response);
      request.destroy();
      finish(error);
    });
    socket.on("open", () => {
      socket.send(JSON.stringify(readingEvent(options)));
    });
    socket.on("message", (data) => {
      if (settled) return;
      try {
        const event = JSON.parse(data.toString());
        switch (event.type) {
          case "response.output_audio.delta": {
            if (typeof event.delta !== "string" || !event.delta) {
              throw new GenerationError();
            }
            const chunk = Buffer.from(event.delta, "base64");
            size += chunk.length;
            if (size > MAX_PCM_BYTES || chunk.toString("base64") !== event.delta) {
              throw new GenerationError();
            }
            chunks.push(chunk);
            break;
          }
          case "error":
            finish(realtimeError(event.error?.code));
            break;
          case "response.done":
            if (event.response.status === "failed") {
              finish(realtimeError(event.response.status_details?.error?.code));
              break;
            }
            // audio.done can precede a cancelled or incomplete response.
            if (event.response.status !== "completed" || !size || size % 2) {
              throw new GenerationError();
            }
            finish();
            break;
        }
      } catch {
        finish(new GenerationError());
      }
    });
  });
}
