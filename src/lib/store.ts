import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import type { Language } from "./codeSnippet.ts";
import type { LibraryEntry } from "./types.ts";
import { loadShare } from "./share.ts";
import {
  DEFAULT_VOICE,
  getLibraryByPrompt,
  getRandomLibrarySet,
} from "./library.ts";

export interface AppState {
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

  private initialized = false;

  initialize(hosted: boolean) {
    if (this.initialized) return;
    this.initialized = true;
    // Set the default before either fragment or database links can resolve.
    if (hosted) this.store.setState({ voice: "marin" });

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
          const vibe = getLibraryByPrompt(data.prompt);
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
