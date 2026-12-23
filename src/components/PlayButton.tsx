import { useEffect, useState } from "react";
import { useMessages } from "@/lib/store";
import { Play } from "./ui/Icons";
import { Button } from "./ui/Button";
import type { useRecording } from "@/hooks/useRecording";
import s from "./ui/Footer.module.css";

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
          // biome-ignore lint/suspicious/noArrayIndexKey: Each bar is a fixed display slot. Only its height changes.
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

export default function PlayButton({
  recording,
}: {
  recording: ReturnType<typeof useRecording>;
}) {
  const t = useMessages();
  const { analyser, playback, play, empty } = recording;
  const [levels, setLevels] = useState([0, 0, 0, 0, 0]);
  const label = playback === "playing" ? t.stop : playback === "loading" ? t.cancel : t.play;

  useEffect(() => {
    if (!analyser) return;
    const data = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(data);
      const sum = data.reduce((total, value) => total + Math.abs(value - 128), 0);
      setLevels((old) => [...old.slice(1), sum / data.length / 128]);
    }, 100);
    return () => {
      clearInterval(timer);
      analyser.disconnect();
    };
  }, [analyser]);

  return (
    <Button
      color="primary"
      onClick={play}
      disabled={empty}
      aria-label={label}
      selected={playback !== "idle"}
      className="relative"
    >
      {playback === "idle" ? <Play /> : (
        <PlayingWaveform
          audioLoaded={!!analyser}
          amplitudeLevels={analyser ? levels : [0.032, 0.032, 0.032, 0.032, 0.032]}
        />
      )}
      <span className="uppercase hidden md:inline pr-3">{label}</span>
    </Button>
  );
}
