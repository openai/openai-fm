import React, { useState, useRef } from "react";
import { Play } from "./ui/Icons";
import { Button } from "./ui/Button";
import { appStore } from "@/lib/store";
import s from "./ui/Footer.module.css";

const IS_SAFARI = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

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
            audioLoaded ? "opacity-100" : s["animate-wave"]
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

export default function PlayButton() {
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioLoaded, setAudioLoaded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [amplitudeLevels, setAmplitudeLevels] = useState<number[]>(
    new Array(5).fill(0)
  );
  const amplitudeIntervalRef = useRef<number | null>(null);
  const useStaticAnimation = IS_SAFARI || IS_IOS;

  const generateRandomAmplitudes = () =>
    Array(5)
      .fill(0)
      .map(() => Math.random() * 0.06);

  const handleSubmit = async () => {
    const { input, prompt, voice } = appStore.getState();

    if (audioLoading) return;

    // toggle off if already playing
    if (audioRef.current) {
      if (isPlaying) {
        URL.revokeObjectURL(audioRef.current.src);
        audioRef.current.pause();
        setIsPlaying(false);
        setAudioLoaded(false);
        audioRef.current = null;
        if (amplitudeIntervalRef.current) {
          clearInterval(amplitudeIntervalRef.current);
          amplitudeIntervalRef.current = null;
        }
      }
      return;
    }

    setAudioLoading(true);
    appStore.setState({ latestAudioUrl: null });

    try {
      const url = new URL("/api/generate", window.location.origin);
      url.searchParams.append("input", input);
      url.searchParams.append("prompt", prompt);
      url.searchParams.append("voice", voice);
      url.searchParams.append("generation", crypto.randomUUID());
      const audioUrl = url.toString();

      // reset any old sampler
      if (amplitudeIntervalRef.current !== null) {
        clearInterval(amplitudeIntervalRef.current);
        amplitudeIntervalRef.current = null;
      }

      const audio = new Audio();
      audio.preload = "none";
      audioRef.current = audio;

      // for non‑iOS/Safari, hook up WebAudio analyzer
      if (!useStaticAnimation && typeof AudioContext !== "undefined") {
        audioContextRef.current ??= new AudioContext();
      }
      const ctx = audioContextRef.current;
      const analyse = ctx?.state === "running";
      if (analyse) {
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        analyserRef.current = analyser;
      }

      const sample = () => {
        if (!analyse) {
          setAmplitudeLevels(generateRandomAmplitudes());
          return;
        }
        if (!analyserRef.current) return;
        const data = new Uint8Array(analyserRef.current.fftSize);
        analyserRef.current.getByteTimeDomainData(data);
        const avg =
          data.reduce((sum, v) => sum + Math.abs(v - 128), 0) /
          analyserRef.current.fftSize;
        const amp = avg / 128;
        setAmplitudeLevels((prev) => [...prev.slice(1), amp]);
      };

      const fail = () => {
        if (audioRef.current !== audio) return;
        clearSampling();
        appStore.setState({ latestAudioUrl: null });
        alert("Error generating audio");
      };

      audio.onplay = () => {
        if (audioRef.current !== audio) return;
        amplitudeIntervalRef.current = window.setInterval(sample, 100);
        setIsPlaying(true);
        setAudioLoaded(true);
        setAudioLoading(false);
      };

      const clearSampling = () => {
        if (audioRef.current !== audio) return;
        URL.revokeObjectURL(audio.src);
        setAudioLoading(false);
        setAudioLoaded(false);
        audioRef.current = null;
        if (amplitudeIntervalRef.current !== null) {
          clearInterval(amplitudeIntervalRef.current);
          amplitudeIntervalRef.current = null;
        }
        setIsPlaying(false);
      };

      audio.onerror = fail;
      audio.onpause = () => (audio.error ? fail() : clearSampling());
      audio.onended = clearSampling;
      if (navigator.serviceWorker?.controller) {
        appStore.setState({ latestAudioUrl: audioUrl });
        audio.src = audioUrl;
      } else {
        // Without a worker, a long script can exceed the server's URL limit.
        const response = await fetch(url.pathname, {
          method: "POST",
          body: url.searchParams,
        });
        if (!response.ok) return fail();
        const blob = await response.blob();
        if (!blob.size || !blob.type.startsWith("audio/")) return fail();
        audio.src = URL.createObjectURL(blob);
      }
      await audio.play().catch(fail);
    } catch (err) {
      console.error("Error generating speech:", err);
      audioRef.current = null;
      appStore.setState({ latestAudioUrl: null });
      alert("Error generating audio");
      setAudioLoading(false);
      setAudioLoaded(false);
      setIsPlaying(false);
    }
  };

  return (
    <Button
      color="primary"
      onClick={handleSubmit}
      selected={audioLoading || isPlaying}
      className="relative"
    >
      {isPlaying ? (
        <PlayingWaveform
          audioLoaded={audioLoaded}
          amplitudeLevels={amplitudeLevels}
        />
      ) : audioLoading ? (
        <PlayingWaveform
          audioLoaded={false}
          amplitudeLevels={[0.032, 0.032, 0.032, 0.032, 0.032]}
        />
      ) : (
        <Play />
      )}
      <span className="uppercase hidden md:inline pr-3">
        {isPlaying ? "Stop" : audioLoading ? "Busy" : "Play"}
      </span>
    </Button>
  );
}
