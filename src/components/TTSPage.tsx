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
      onFocusCapture={(event) => {
        // Native Tab navigation can leave a partially visible field under the footer.
        if (event.target.matches("main :focus-visible, header a:focus-visible")) {
          event.target.scrollIntoView({ block: "nearest" });
        }
      }}
      className="flex flex-col gap-x-3 min-h-screen px-5 pt-6 selection:bg-primary/20"
    >
      <Header devMode={devMode} setDevMode={setDevMode} />
      {code !== undefined ? <DevMode code={code} /> : <Board />}
      <Footer hosted={hosted} code={code} shortLinksEnabled={shortLinksEnabled} />
    </div>
  );
}

const Board = () => {
  const [announcement, setAnnouncement] = useState("");
  const previousVoice = appStore.useState((state) => state.previousVoice);
  const voice = appStore.useState((state) => state.voice);
  const input = appStore.useState((state) => state.input);
  const inputDirty = appStore.useState((state) => state.inputDirty);
  const prompt = appStore.useState((state) => state.prompt);
  const selectedEntry = appStore.useState((state) => state.selectedEntry);
  const librarySet = appStore.useState((state) => state.librarySet);

  const handleRefreshLibrarySet = () => {
    const nextSet = getRandomLibrarySet();
    setAnnouncement(`New vibes. ${nextSet[0].name} selected.`);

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
    setAnnouncement("");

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
    <main className="@container flex-1 flex flex-col gap-x-3 w-full max-w-(--page-max-width) mx-auto">
      <span className="sr-only" aria-live="polite">{announcement}</span>
      <div className="flex flex-row">
        <Block title="Voice">
          {previousVoice && (
            <p role="status" className="pb-3">
              The shared voice {previousVoice} is unavailable. Using {voice} instead.
            </p>
          )}
          <fieldset
            aria-label="Voice choices"
            className="grid min-w-0 grid-cols-1 @[13rem]:grid-cols-2 @[19rem]:grid-cols-3 @[42rem]:grid-cols-4 @[52rem]:grid-cols-6 @[88rem]:grid-cols-11 gap-3"
          >
            {VOICES.map((newVoice) => (
              <Button
                key={newVoice}
                block
                color="default"
                onClick={() => {
                  setAnnouncement("");
                  appStore.setState((draft) => {
                    draft.voice = newVoice;
                    draft.previousVoice = undefined;
                  });
                }}
                selected={newVoice === voice}
                aria-pressed={newVoice === voice}
                className="flex-col items-start justify-between text-left"
              >
                <span>
                  {newVoice[0].toUpperCase()}
                  {newVoice.substring(1)}
                </span>
                <ButtonLED />
              </Button>
            ))}
            <Button
              block
              color="neutral"
              onClick={() => {
                const randomVoice = getRandomVoice(voice);
                setAnnouncement(`Voice selected. ${randomVoice}.`);
                appStore.setState((draft) => {
                  draft.voice = randomVoice;
                  draft.previousVoice = undefined;
                });
              }}
              aria-label="Select random voice"
            >
              <Shuffle />
            </Button>
          </fieldset>
        </Block>
      </div>
      <div className="flex flex-col @[52rem]:flex-row gap-3">
        <Block title="Vibe">
          <div className="flex flex-col gap-3">
            <fieldset
              aria-label="Vibe presets"
              className="grid min-w-0 grid-cols-1 @[16rem]:grid-cols-2 @[42rem]:grid-cols-3 @[52rem]:grid-cols-2 @[70rem]:grid-cols-3 gap-3"
            >
              {librarySet.map((entry) => (
                <Button
                  key={entry.name}
                  block
                  color="default"
                  onClick={() => handlePresetSelect(entry.name)}
                  selected={selectedEntry?.name === entry.name}
                  aria-pressed={selectedEntry?.name === entry.name}
                  className="flex-col items-start justify-between text-left"
                >
                  <span className="wrap-anywhere">{entry.name}</span>
                  <ButtonLED />
                </Button>
              ))}
              <Button
                block
                color="neutral"
                onClick={handleRefreshLibrarySet}
                aria-label="Generate new list of vibes"
              >
                <Regenerate />
              </Button>
            </fieldset>
            <textarea
              id="prompt"
              aria-label="Vibe"
              aria-describedby="prompt-limit"
              rows={8}
              maxLength={MAX_PROMPT_LENGTH}
              className="w-full resize-y bg-screen p-4 rounded-lg shadow-textarea text-[max(1rem,16px)] md:text-base"
              value={prompt}
              onChange={({ target }) => {
                setAnnouncement(target.value.length === MAX_PROMPT_LENGTH ? "Vibe character limit reached." : "");
                appStore.setState((draft) => {
                  draft.selectedEntry = null;
                  draft.prompt = target.value;
                });
              }}
            />
            <span className="sr-only" id="prompt-limit">{MAX_PROMPT_LENGTH} character limit</span>
          </div>
        </Block>
        <Block title="Script">
          <div className="flex flex-col h-full w-full">
            <textarea
              id="input"
              aria-label="Script"
              aria-describedby="script-count"
              rows={8}
              maxLength={MAX_INPUT_LENGTH}
              className="w-full h-full min-h-[220px] resize-y bg-screen p-4 rounded-lg shadow-textarea text-[max(1rem,16px)] md:text-base"
              value={input}
              onChange={({ target }) => {
                const nextValue = target.value;
                setAnnouncement(nextValue.length === MAX_INPUT_LENGTH ? "Script character limit reached." : "");

                appStore.setState((draft) => {
                  draft.inputDirty =
                    !!nextValue && selectedEntry?.input !== nextValue;
                  draft.input = nextValue;
                });
              }}
            />
            <div className="mt-2 flex min-h-7 flex-wrap items-center gap-x-2">
              {inputDirty && selectedEntry && (
                <button
                  type="button"
                  className="min-h-7 cursor-pointer uppercase underline underline-offset-2"
                  onClick={() => {
                    appStore.setState((draft) => {
                      draft.inputDirty = false;
                      draft.input = selectedEntry.input;
                    });
                    setAnnouncement("");
                    document.getElementById("input")?.focus();
                  }}
                >
                  Reset
                </button>
              )}
              <span id="script-count" className="ml-auto text-current/75">
                {input.length} / {MAX_INPUT_LENGTH}<span className="sr-only"> characters</span>
              </span>
            </div>
          </div>
        </Block>
      </div>
    </main>
  );
};
