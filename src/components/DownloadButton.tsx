import React, { useEffect, useRef, useState } from "react";
import { Download } from "./ui/Icons";
import { Button } from "./ui/Button";
import { appStore } from "@/lib/store";
import { downloadAudio } from "@/lib/downloadAudio";

const PlayingWaveform = ({
  audioLoaded,
  amplitudeLevels,
}: {
  audioLoaded: boolean;
  amplitudeLevels: number[];
}) => (
  <div className="w-[36px] h-[16px] relative left-[4px]">
    {amplitudeLevels.map((level, idx) => {
      const height = `${Math.min(Math.max(level * 30, 0.2), 1.9) * 100}%`;
      return (
        <div
          key={idx}
          className={`w-[2px] bg-white transition-all duration-150 rounded-[2px] absolute top-1/2 -translate-y-1/2 ${
            audioLoaded ? "opacity-100" : "animate-wave"
          }`}
          style={{
            height,
            animationDelay: `${idx * 0.15}s`,
            left: `${idx * 6}px`,
          }}
        />
      );
    })}
  </div>
);

export default function DownloadButton() {
  const latestAudioUrl = appStore.useState((s) => s.latestAudioUrl);
  const [loading, setLoading] = useState(false);
  const cached = useRef<{ url: string; blob: Blob } | null>(null);
  const pending = useRef<{ filename: string; timer: number } | null>(null);

  useEffect(() => {
    if (!latestAudioUrl || !("serviceWorker" in navigator)) return;

    const handler = (event: MessageEvent) => {
      const data = event.data;
      if (data?.type !== "ADD_TO_CACHE" || data.url !== latestAudioUrl) return;
      cached.current = { url: latestAudioUrl, blob: data.blob };
      if (pending.current) {
        const { filename, timer } = pending.current;
        clearTimeout(timer);
        pending.current = null;
        setLoading(false);
        try {
          downloadAudio(data.blob, filename);
        } catch {
          alert("Could not download audio. Please try again.");
        }
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);

    return () => {
      cached.current = null;
      if (pending.current) {
        clearTimeout(pending.current.timer);
        pending.current = null;
        setLoading(false);
      }
      navigator.serviceWorker.removeEventListener("message", handler);
    };
  }, [latestAudioUrl]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        // update file name when updating the service worker to avoid cache issues
        .register("/worker-fde83f8a10802a0aef280decffbc4f2c.js")
        .catch((err) => console.error("SW registration failed", err));
    }
  }, []);

  const handleDownload = async () => {
    const {
      selectedEntry,
      input,
      prompt,
      voice,
      latestAudioUrl: storeUrl,
    } = appStore.getState();

    const vibe =
      selectedEntry?.name.toLowerCase().replace(/ /g, "-") ?? "audio";

    const filename = `openai-fm-${voice}-${vibe}`;
    if (storeUrl && cached.current?.url !== storeUrl) {
      // A download during playback should reuse the in-flight generation.
      // Some browsers never send a service worker message after a failure.
      setLoading(true);
      const timer = window.setTimeout(() => {
        pending.current = null;
        setLoading(false);
        appStore.setState({ latestAudioUrl: null });
        alert("The audio was unavailable. Try Download again to regenerate it.");
      }, 30_000);
      pending.current = { filename, timer };
      return;
    }

    try {
      if (storeUrl && cached.current) {
        downloadAudio(cached.current.blob, filename);
        return;
      }

      setLoading(true);
      const form = new FormData();
      form.append("input", input);
      form.append("prompt", prompt);
      form.append("voice", voice);
      form.append("vibe", vibe);

      const res = await fetch("/api/generate", { method: "POST", body: form });
      if (!res.ok) throw new Error("Generation failed");
      downloadAudio(await res.blob(), filename);
    } catch {
      alert("Could not download audio. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button color="tertiary" onClick={handleDownload} disabled={loading}>
      {loading ? (
        <PlayingWaveform
          audioLoaded={false}
          amplitudeLevels={[0.04, 0.04, 0.04, 0.04, 0.04]}
        />
      ) : (
        <Download />
      )}{" "}
      <span className="uppercase hidden md:inline pr-3">Download</span>
    </Button>
  );
}
