import { useCallback, useEffect, useRef, useState } from "react";
import { downloadAudio } from "../lib/downloadAudio.ts";
import { MODEL_ACCESS_MESSAGE } from "../lib/realtime.ts";
import { appStore } from "../lib/store.ts";

const messages: Record<number | "model_not_found" | "generation" | "download" | "unavailable", string> = {
  generation: "This network has reached the demo’s daily generation limit.",
  download: "This network has reached the demo’s weekly download limit.",
  unavailable: "The demo is temporarily unavailable. Try again later.",
  model_not_found: MODEL_ACCESS_MESSAGE,
  400: "Check the voice, script and vibe and try again.",
  429: "Too many requests. Wait a moment and try again.",
  503: "Set a valid OpenAI API key on the server, then restart it.",
  504: "Generation timed out. Try a shorter script.",
};

function demoMessage(response: Response) {
  const code = response.headers.get("X-Demo-Error");
  if (response.status === 429 && (code === "generation" || code === "download")) return messages[code];
  if (response.status === 503) return messages.unavailable;
  return messages[response.status];
}

class DownloadDenied extends Error {}

async function requestAudio(signal: AbortSignal, hosted: boolean, download: boolean) {
  const { input, prompt, voice } = appStore.getState();
  const body = new URLSearchParams({ input, prompt, voice });
  if (hosted && download) body.set("intent", "download");
  const response = await fetch("/api/generate", {
    method: "POST",
    body,
    signal,
  });
  if (!response.ok) {
    if (hosted) {
      const message = demoMessage(response);
      if (download && message === messages.download) throw new DownloadDenied(message);
      throw new Error(message);
    }
    const denied = (response.status === 403 || response.status === 404) &&
      response.headers.get("X-Generation-Error") === "model_not_found";
    throw new Error(denied ? messages.model_not_found : messages[response.status]);
  }
  const blob = await response.blob();
  if (!blob.size || !blob.type.startsWith("audio/")) throw new Error();
  return blob;
}

type Recording = {
  controller: AbortController;
  audio: Promise<Blob>;
  blob?: Blob;
};

export function useRecording(hosted = false) {
  const [playback, setPlayback] = useState<"idle" | "loading" | "playing">("idle");
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const recording = useRef<Recording | null>(null);
  const pendingDownload = useRef<AbortController | null>(null);
  const context = useRef<AudioContext | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const empty = appStore.useState((state) => !state.input.trim());

  const stop = useCallback(() => {
    const audio = player.current;
    player.current = null;
    if (audio) {
      audio.pause();
      if (audio.src) URL.revokeObjectURL(audio.src);
    }
    setAnalyser(null);
    setPlayback("idle");
  }, []);

  const discard = useCallback(() => {
    recording.current?.controller.abort();
    recording.current = null;
    pendingDownload.current?.abort();
    pendingDownload.current = null;
    stop();
    setDownloading(false);
    setError("");
  }, [stop]);

  useEffect(() => {
    const unsubscribe = appStore.subscribe((next, prev) => {
      if (next.voice !== prev.voice || next.input !== prev.input || next.prompt !== prev.prompt) {
        discard();
      }
    });
    return () => {
      unsubscribe();
      discard();
      void context.current?.close();
      context.current = null;
    };
  }, [discard]);

  // A pending Play and a Download share one request, even before it resolves.
  function getRecording(exportToken?: AbortController) {
    setError("");
    if (!recording.current) {
      const controller = new AbortController();
      const audio = requestAudio(controller.signal, hosted, Boolean(exportToken)).catch(reason => {
        // A weekly denial reserved nothing. Honor a separate Play click that
        // joined the export, but never repeat an ambiguous or paid attempt.
        if (!(reason instanceof DownloadDenied) ||
            recording.current?.controller !== controller || !player.current) throw reason;
        if (pendingDownload.current === exportToken) {
          pendingDownload.current = null;
          setDownloading(false);
          setError(reason.message);
        }
        return requestAudio(controller.signal, hosted, false);
      });
      recording.current = { controller, audio };
    }
    return recording.current;
  }

  function fail(request: Recording, reason: unknown) {
    if (request !== recording.current) return;
    // A player error must not cancel an export awaiting approval.
    if (request.blob && pendingDownload.current) stop();
    else discard();
    const message = reason instanceof Error ? reason.message : "";
    setError(Object.values(messages).includes(message)
      ? message
      : "Audio unavailable. Try again or use a shorter script.");
  }

  async function play() {
    if (playback === "playing") return stop();
    if (playback === "loading") return pendingDownload.current ? stop() : discard();
    setPlayback("loading");

    const request = getRecording();
    const audio = new Audio();
    player.current = audio;
    const failed = (reason?: unknown) => {
      if (player.current === audio) fail(request, reason);
    };

    // Native playback must still work when Web Audio is unavailable or
    // suspended. Only connect the visualizer to a running context.
    try {
      if (typeof AudioContext !== "undefined") {
        context.current ??= new AudioContext();
        const ctx = context.current;
        if (ctx.state === "running") {
          const meter = ctx.createAnalyser();
          meter.fftSize = 256;
          meter.connect(ctx.destination);
          ctx.createMediaElementSource(audio).connect(meter);
          setAnalyser(meter);
        }
      }
    } catch {
      // The visualizer is optional.
    }

    try {
      // A second click must reach play() inside the user gesture, before any await.
      request.blob ??= await request.audio;
      if (player.current !== audio) return;
      audio.onerror = failed;
      audio.onplay = () => {
        if (player.current === audio) setPlayback("playing");
      };
      audio.onpause = audio.onended = () => {
        if (player.current !== audio) return;
        if (audio.error) failed();
        else stop();
      };
      audio.src = URL.createObjectURL(request.blob);
      await audio.play();
    } catch (reason) {
      if (player.current !== audio) return;
      if (request.blob && reason instanceof DOMException && reason.name === "NotAllowedError") {
        stop();
        setError("Playback was blocked. Press Play again to hear the recording.");
        return;
      }
      failed(reason);
    }
  }

  async function download() {
    if (pendingDownload.current) {
      pendingDownload.current.abort();
      pendingDownload.current = null;
      setDownloading(false);
      if (!player.current && !recording.current?.blob) discard();
      return;
    }

    // A cancelled download may be restarted while the same POST is in flight.
    const token = new AbortController();
    pendingDownload.current = token;
    const reuse = Boolean(recording.current);
    const request = getRecording(token);
    setDownloading(true);
    try {
      request.blob ??= await request.audio;
      if (pendingDownload.current !== token) return;
      // A fresh export reserved both actions on its generation request.
      if (hosted && reuse) {
        const approval = await fetch("/api/download", {
          method: "POST", signal: token.signal, redirect: "error",
        });
        if (pendingDownload.current !== token) return;
        if (approval.status !== 204) throw new Error(demoMessage(approval));
      }
      const { voice, selectedEntry } = appStore.getState();
      const vibe = selectedEntry?.name.toLowerCase().replace(/ /g, "-") ?? "audio";
      downloadAudio(request.blob, `openai-fm-${voice}-${vibe}`);
      pendingDownload.current = null;
      setDownloading(false);
    } catch (reason) {
      if (pendingDownload.current !== token) return;
      if (!request.blob) return fail(request, reason);
      // A failed export should not tear down a playing recording.
      pendingDownload.current = null;
      setDownloading(false);
      const message = reason instanceof Error ? reason.message : "";
      setError(Object.values(messages).includes(message) ? message : "Download unavailable. Try again.");
    }
  }

  const limited = error === messages.generation || error === messages.download;
  return { playback, downloading, analyser, play, download, error, empty, limited };
}
