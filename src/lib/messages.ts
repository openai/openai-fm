import { LIBRARY } from "./library.ts";
import * as ja from "./locales/ja.ts";
import * as zh from "./locales/zh-Hans.ts";
import * as ko from "./locales/ko.ts";
import * as hi from "./locales/hi.ts";
import * as fr from "./locales/fr.ts";
import * as es from "./locales/es.ts";
import { MODEL_ACCESS_MESSAGE } from "./realtime.ts";
import type { LibraryEntry } from "./types.ts";

const english = {
  audio: {
    generation: "This network has reached the demo’s daily generation limit.",
    download: "This network has reached the demo’s weekly download limit.",
    unavailable: "The demo is temporarily unavailable. Try again later.",
    model: MODEL_ACCESS_MESSAGE,
    invalid: "Check the voice, script and vibe and try again.",
    busy: "Too many requests. Wait a moment and try again.",
    key: "Set a valid OpenAI API key on the server, then restart it.",
    timeout: "Generation timed out. Try a shorter script.",
    failed: "Audio unavailable. Try again or use a shorter script.",
    blocked: "Playback was blocked. Press Play again to hear the recording.",
    downloadFailed: "Download unavailable. Try again.",
  },
  language: "Display language",
  back: "Back to voice editor",
  intro: "Try AI-generated voices with the OpenAI Realtime API. Check the recording against your script before sharing.",
  start: "Start building",
  showCode: "Show code",
  voice: "Voice",
  randomVoice: "Select random voice",
  vibe: "Vibe",
  refresh: "Generate new list of vibes",
  script: "Script",
  reset: "Reset",
  play: "Play",
  stop: "Stop",
  cancel: "Cancel",
  download: "Download",
  cancelDownload: "Cancel download",
  docs: "Docs",
  build: "Build with the Realtime API",
  share: "Share",
  shareTitle: "Share Link",
  shareLink: "Share link",
  shareDescription: "Copy the link below to share with others.",
  linkFailed: "Copy failed. Copy the selected link manually.",
  close: "Close",
  codeLanguage: "Code language",
  snippet: "Code snippet",
  copy: "Copy",
  copied: "Copied",
  codeFailed: "Copy failed. Select the code above and copy it manually.",
  voiceFallback: (previous: string, current: string) =>
    `The shared voice ${previous} is unavailable. Using ${current} instead.`,
};

type Preset = LibraryEntry & { label: string };
type Translation = Pick<Preset, "label" | "input" | "prompt">;

function catalog(
  name: string,
  { messages, presets }: { messages: typeof english; presets?: Record<string, Translation> },
) {
  // Keep the original names and voices for preset selection and download filenames.
  const library: Record<string, Preset> = {};
  for (const [id, entry] of Object.entries(presets ?? LIBRARY)) {
    library[id] = { ...LIBRARY[id], label: id, ...entry };
  }
  return { name, messages, library };
}

export const locales = {
  en: catalog("English", { messages: english }),
  ja: catalog("日本語", ja),
  "zh-Hans": catalog("简体中文", zh),
  ko: catalog("한국어", ko),
  hi: catalog("हिन्दी", hi),
  fr: catalog("Français", fr),
  es: catalog("Español", es),
};

export type Locale = keyof typeof locales;

export function isLocale(value: string | null): value is Locale {
  return value !== null && Object.hasOwn(locales, value);
}

export function findPreset(prompt: string): LibraryEntry | null {
  for (const { library } of Object.values(locales)) {
    const match = Object.values(library).find((entry) => entry.prompt === prompt);
    if (match) return match;
  }
  return null;
}
