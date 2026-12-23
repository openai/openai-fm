import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { Language } from "./codeSnippet.ts";
import { japanese } from "./japanese.ts";
import { messages, type Locale } from "./messages.ts";
import type { LibraryEntry } from "./types.ts";
import { loadShare } from "./share.ts";
import {
  DEFAULT_VOICE,
  LIBRARY,
  getLibraryByPrompt,
  getRandomLibrarySet,
} from "./library.ts";

const LOCALE_KEY = "openai-fm.locale";

export function presetForLocale(name: string, locale: Locale): LibraryEntry {
  return locale === "ja" ? japanese[name] : LIBRARY[name];
}

export interface AppState {
  locale: Locale;
  fromShare: boolean;
  voice: string;
  previousVoice?: string;
  input: string;
  inputDirty: boolean;
  prompt: string;
  codeView: Language;
  selectedEntry: LibraryEntry | null;
  librarySet: LibraryEntry[];
}

const INITIAL_STATE: AppState = {
  locale: "en",
  fromShare: false,
  voice: DEFAULT_VOICE,
  input: "",
  inputDirty: false,
  prompt: "",
  codeView: "py",
  selectedEntry: null,
  librarySet: [],
};

class AppStore {
  private store = create(immer(() => INITIAL_STATE));

  constructor() {
    this.store.setState((draft) => {
      const randomSet = getRandomLibrarySet();
      draft.librarySet = randomSet;
      draft.selectedEntry = randomSet[0];
      draft.input = randomSet[0].input;
      draft.prompt = randomSet[0].prompt;
    });
  }

  setLocale(locale: Locale) {
    this.store.setState((draft) => {
      if (draft.locale === locale) return;
      draft.locale = locale;
      // Only replace an untouched example. A shared reading belongs to its author.
      if (draft.fromShare || !draft.selectedEntry || draft.input !== draft.selectedEntry.input) return;
      const entry = presetForLocale(draft.selectedEntry.name, locale);
      draft.selectedEntry = entry;
      draft.input = entry.input;
      draft.prompt = entry.prompt;
    });
    document.documentElement.lang = locale;
    try {
      window.localStorage.setItem(LOCALE_KEY, locale);
    } catch {
      // Storage can be disabled. The choice still applies to this tab.
    }
  }

  private initialized = false;

  initialize(hosted: boolean) {
    if (this.initialized) return;
    this.initialized = true;
    // Set the default before either fragment or database links can resolve.
    if (hosted) this.store.setState({ voice: "marin" });

    try {
      if (window.localStorage.getItem(LOCALE_KEY) === "ja") this.setLocale("ja");
    } catch {
      // Keep the English default when storage is unavailable.
    }

    const hash = window.location.hash.slice(1);
    if (!hash) {
      return;
    }

    loadShare(hash)
      .then((data) => {
        if (!data) return;
        this.store.setState((draft) => {
          draft.input = data.input;
          draft.prompt = data.prompt;
          draft.voice = data.voice;
          draft.previousVoice = data.previousVoice;
          draft.fromShare = true;
          const vibe = getLibraryByPrompt(data.prompt) ??
            Object.values(japanese).find((entry) => entry.prompt === data.prompt) ?? null;
          draft.selectedEntry = vibe;
          draft.inputDirty = data.input !== vibe?.input;
          if (vibe && !draft.librarySet.some((entry) => entry.name === vibe.name)) {
            draft.librarySet[0] = vibe;
          }
        });
      })
      .catch((err) => {
        console.error("Error loading shared params:", err);
      });
  }

  useState = this.store;
  setState = this.store.setState;
  getState = this.store.getState;
  subscribe = this.store.subscribe;
}

export const appStore = new AppStore() as Readonly<AppStore>;

export function useMessages() {
  return appStore.useState((state) => messages[state.locale]);
}
