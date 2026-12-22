// Two 1,000-character fields can expand to 18 KB when URL encoded.
// Count streamed bytes so the limit also applies without Content-Length.
export async function readSpeechBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(chunks, size).toString("utf8");
    size += value.byteLength;
    if (size > 24_000) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}
