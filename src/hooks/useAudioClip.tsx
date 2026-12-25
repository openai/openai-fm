import { useEffect } from "react";

const CLIPS: Record<string, HTMLAudioElement> = {};

export const useAudioClip = (path: string) => {
  useEffect(() => {
    if (CLIPS[path]) {
      return;
    }

    // Audio(url) already preloads. A later load() can interrupt the first press.
    CLIPS[path] = new Audio(path);
  }, [path]);

  return () => {
    const audio = CLIPS[path];

    if (!audio) {
      return;
    }

    audio.volume = 0.2;
    audio.currentTime = 0;
    void audio.play().catch(() => {
      // Button sounds are optional. The browser may block or interrupt them.
    });
  };
};
