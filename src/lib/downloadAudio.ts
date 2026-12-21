// The server detects the browser engine. Its format may differ from what the
// browser brand suggests, so keep the MIME type with the bytes until download.
export function downloadAudio(blob: Blob, filename: string) {
  const type = blob.type.split(";")[0];
  if (!blob.size || (type !== "audio/wav" && type !== "audio/mpeg")) {
    throw new Error("Unexpected audio response");
  }

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = `${filename}.${type === "audio/wav" ? "wav" : "mp3"}`;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    URL.revokeObjectURL(url);
  }
}
