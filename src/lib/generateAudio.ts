import { HttpsProxyAgent } from "https-proxy-agent";
import { getProxyForUrl } from "proxy-from-env";
import WebSocket from "ws";
import { readingEvent, REALTIME_URL, type SpeechOptions } from "./realtime";

// Keep a complete WAV below common serverless response limits.
const MAX_PCM_BYTES = 4_000_000;
const TIMEOUT_MS = 60_000;

export class GenerationError extends Error {
  constructor(public status = 502) {
    super("Audio generation failed");
  }
}

function connect(apiKey: string) {
  const proxy = getProxyForUrl(REALTIME_URL.replace("wss:", "https:"));
  return new WebSocket(REALTIME_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
    agent: proxy ? new HttpsProxyAgent(proxy) : undefined,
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

export async function generateAudio(
  options: SpeechOptions,
  apiKey: string,
  signal: AbortSignal,
  openSocket = connect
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
    socket.on("unexpected-response", (request, response) => {
      request.destroy();
      finish(new GenerationError(response.statusCode === 429 ? 429 : 502));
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
            finish(new GenerationError(event.error?.code === "rate_limit_exceeded" ? 429 : 502));
            break;
          case "response.done":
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
