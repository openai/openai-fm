import { readingEvent, REALTIME_URL, type SpeechOptions } from "./realtime.ts";

export function getCodeSnippet(language: string, options: SpeechOptions): string {
  const event = JSON.stringify(readingEvent(options), null, 2);
  switch (language) {
    case "py":
      return `# python -m pip install "websockets>=15"
import base64
import json
import os
import wave
from websockets.sync.client import connect

url = "${REALTIME_URL}"
headers = {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]}
request = ${event}

audio = bytearray()
with connect(url, additional_headers=headers) as ws:
    ws.send(json.dumps(request))
    while True:
        event = json.loads(ws.recv(timeout=60))
        if event["type"] == "response.output_audio.delta":
            audio.extend(base64.b64decode(event["delta"]))
        elif event["type"] == "error":
            raise RuntimeError(event["error"]["message"])
        elif event["type"] == "response.done":
            if event["response"]["status"] != "completed" or not audio:
                raise RuntimeError("No complete recording")
            break

with wave.open("speech.wav", "wb") as output:
    output.setparams((1, 2, 24000, 0, "NONE", "NONE"))
    output.writeframes(audio)
`;
    case "ts":
      return `// npm install ws
// npm install -D @types/node @types/ws
// Save as speech.mts and run with node speech.mts
import { writeFileSync } from "node:fs";
import WebSocket from "ws";

const url = "${REALTIME_URL}";
const request = ${event};
const socket = new WebSocket(url, {
  headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY },
});
const chunks: Buffer[] = [];
const timer = setTimeout(() => socket.terminate(), 60000);
socket.on("open", () => socket.send(JSON.stringify(request)));
socket.on("close", () => {
  clearTimeout(timer);
  if (!completed) process.exitCode = 1;
});
socket.on("error", (error) => console.error(error.message));

let completed = false;
socket.on("message", (data) => {
  const event = JSON.parse(data.toString());
  if (event.type === "response.output_audio.delta") {
    chunks.push(Buffer.from(event.delta, "base64"));
  } else if (event.type === "error") {
    console.error(event.error.message);
    socket.close();
  } else if (event.type === "response.done") {
    socket.close();
    const audio = Buffer.concat(chunks);
    if (event.response.status !== "completed" || !audio.length) {
      console.error("No complete recording");
      return;
    }

    // RIFF/WAVE with one channel of 16-bit PCM at 24 kHz.
    const header = Buffer.alloc(44);
    header.write("RIFF");
    header.writeUInt32LE(36 + audio.length, 4);
    header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(24000, 24);
    header.writeUInt32LE(48000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(audio.length, 40);
    writeFileSync("speech.wav", Buffer.concat([header, audio]));
    completed = true;
  }
});
`;
    case "json":
      return event;
    default:
      return "";
  }
}
