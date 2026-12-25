"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import {
  getRandomLibrarySet,
  getRandomVoice,
  LIBRARY,
  MAX_INPUT_LENGTH,
  MAX_PROMPT_LENGTH,
  VOICES,
} from "../lib/library";
import { Block } from "./ui/Block";
import { Footer } from "./ui/Footer";
import { Header } from "./ui/Header";
import { Regenerate, Shuffle } from "./ui/Icons";
import { useBodyScrollable } from "@/hooks/useBodyScrollable";
import { Button, ButtonLED } from "./ui/Button";
import { getCodeSnippet, type SnippetSources } from "@/lib/codeSnippet";
import { appStore } from "@/lib/store";

const DevMode = dynamic(() =>
  import("./ui/DevMode").then((mod) => mod.DevMode)
);

export default function TtsPage({
  hosted,
  shortLinksEnabled,
  snippets,
}: {
  hosted: boolean;
  shortLinksEnabled: boolean;
  snippets: SnippetSources;
}) {
  const [devMode, setDevMode] = useState(false);
  useEffect(() => appStore.initialize(hosted), [hosted]);
  const code = appStore.useState((state) =>
    devMode ? getCodeSnippet(state.codeView, state, snippets) : undefined
  );
  const isScrollable = useBodyScrollable();

  return (
    <div
      data-scrollable={isScrollable}
      className="flex flex-col gap-x-3 min-h-screen px-5 pt-6 pb-32 md:pb-24 selection:bg-primary/20"
    >
      <Header devMode={devMode} setDevMode={setDevMode} />
      {code !== undefined ? <DevMode code={code} /> : <Board />}
      <Footer hosted={hosted} code={code} shortLinksEnabled={shortLinksEnabled} />
    </div>
  );
}

const Board = () => {
  const previousVoice = appStore.useState((state) => state.previousVoice);
  const voice = appStore.useState((state) => state.voice);
  const input = appStore.useState((state) => state.input);
  const inputDirty = appStore.useState((state) => state.inputDirty);
  const prompt = appStore.useState((state) => state.prompt);
  const selectedEntry = appStore.useState((state) => state.selectedEntry);
  const librarySet = appStore.useState((state) => state.librarySet);

  const handleRefreshLibrarySet = () => {
    const nextSet = getRandomLibrarySet();

    appStore.setState((draft) => {
      draft.librarySet = nextSet;

      // When the user has changes, don't update the script.
      if (!draft.inputDirty) {
        draft.input = nextSet[0].input;
      }

      draft.prompt = nextSet[0].prompt;
      draft.selectedEntry = nextSet[0];
    });
  };

  const handlePresetSelect = (name: string) => {
    const entry = LIBRARY[name];

    appStore.setState((draft) => {
      // When the user has changes, don't update the script.
      if (!inputDirty) {
        draft.input = entry.input;
      }

      draft.prompt = entry.prompt;
      draft.selectedEntry = entry;
    });
  };

  return (
    <main className="flex-1 flex flex-col gap-x-3 w-full max-w-(--page-max-width) mx-auto">
      <div className="flex flex-row">
        <Block title="Voice">
          {previousVoice && (
            <p role="status" className="pb-3">
              The shared voice {previousVoice} is unavailable. Using {voice} instead.
            </p>
          )}
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-11 gap-3">
            {VOICES.map((newVoice) => (
              <div
                key={newVoice}
                className="relative"
              >
                <Button
                  block
                  color="default"
                  onClick={() => {
                    appStore.setState((draft) => {
                      draft.voice = newVoice;
                      draft.previousVoice = undefined;
                    });
                  }}
                  selected={newVoice === voice}
                  aria-pressed={newVoice === voice}
                  className="aspect-4/3 sm:aspect-2/1 lg:aspect-2.5/1 xl:aspect-square min-h-[60px] max-h-[100px] flex-col items-start justify-between relative"
                >
                  <span>
                    {newVoice[0].toUpperCase()}
                    {newVoice.substring(1)}
                  </span>
                  <div className="absolute left-[0.93rem] bottom-[0.93rem]">
                    <ButtonLED />
                  </div>
                </Button>
              </div>
            ))}
            <div className="flex">
              <Button
                block
                color="neutral"
                onClick={() => {
                  const randomVoice = getRandomVoice(voice);
                  appStore.setState((draft) => {
                    draft.voice = randomVoice;
                    draft.previousVoice = undefined;
                  });
                }}
                className="aspect-4/3 sm:aspect-2/1 lg:aspect-2.5/1 xl:aspect-square max-h-[100px]"
                aria-label="Select random voice"
              >
                <Shuffle />
              </Button>
            </div>
          </div>
        </Block>
      </div>
      <div className="flex flex-col md:flex-row gap-3">
        <Block title="Vibe">
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {librarySet.map((entry) => (
                <Button
                  key={entry.name}
                  block
                  color="default"
                  onClick={() => handlePresetSelect(entry.name)}
                  selected={selectedEntry?.name === entry.name}
                  aria-pressed={selectedEntry?.name === entry.name}
                  className="aspect-4/3 sm:aspect-2/1 lg:aspect-2.5/1 min-h-[60px] max-h-[100px] flex-col items-start justify-between relative"
                >
                  <span className="break-words pr-1">{entry.name}</span>
                  <div className="absolute left-[0.93rem] bottom-[0.93rem]">
                    <ButtonLED />
                  </div>
                </Button>
              ))}
              <Button
                block
                color="neutral"
                onClick={handleRefreshLibrarySet}
                className="aspect-4/3 sm:aspect-2/1 lg:aspect-2.5/1 min-h-[60px] max-h-[100px]"
                aria-label="Generate new list of vibes"
              >
                <Regenerate />
              </Button>
            </div>
            <textarea
              id="prompt"
              aria-label="Vibe"
              rows={8}
              maxLength={MAX_PROMPT_LENGTH}
              className="w-full resize-none outline-none focus:outline-none bg-screen p-4 rounded-lg shadow-textarea text-[16px] md:text-[14px]"
              value={prompt}
              onChange={({ target }) => {
                appStore.setState((draft) => {
                  draft.selectedEntry = null;
                  draft.prompt = target.value;
                });
              }}
            />
          </div>
        </Block>
        <Block title="Script">
          <div className="relative flex flex-col h-full w-full">
            <textarea
              id="input"
              aria-label="Script"
              rows={8}
              maxLength={MAX_INPUT_LENGTH}
              className="w-full h-full min-h-[220px] resize-none outline-none focus:outline-none bg-screen p-4 rounded-lg shadow-textarea text-[16px] md:text-[14px]"
              value={input}
              onChange={({ target }) => {
                const nextValue = target.value;

                appStore.setState((draft) => {
                  draft.inputDirty =
                    !!nextValue && selectedEntry?.input !== nextValue;
                  draft.input = nextValue;
                });
              }}
            />
            {inputDirty && (
              <button
                type="button"
                className="absolute bottom-[-27px] sm:bottom-3 left-4 z-10 cursor-pointer uppercase hover:text-current/70 transition-colors"
                onClick={() => {
                  appStore.setState((draft) => {
                    draft.inputDirty = false;
                    draft.input = selectedEntry?.input ?? input;
                  });
                }}
              >
                Reset
              </button>
            )}
            <span className="absolute bottom-3 right-4 z-10 opacity-30 hidden sm:block">
              {input.length}
            </span>
          </div>
        </Block>
      </div>
    </main>
  );
};
