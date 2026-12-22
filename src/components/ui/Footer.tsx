import React, { ReactNode } from "react";
import { Docs, Download } from "./Icons";
import { Button } from "./Button";
import s from "./Footer.module.css";
import { CodeCopyButton } from "../CodeCopyButton";
import PlayButton from "../PlayButton";
import { useRecording } from "@/hooks/useRecording";
import { appStore } from "@/lib/store";
import { ShareButton } from "../ShareButton";

export const FooterWrapper = ({ children }: { children: ReactNode }) => {
  return (
    <footer className={`${s.Footer} py-3 px-6`}>
      <div className="relative w-full max-w-(--page-max-width) m-auto">
        {children}
      </div>
    </footer>
  );
};

interface FooterProps {
  hosted: boolean;
  devMode: boolean;
  shortLinksEnabled: boolean;
}

export const Footer = ({ hosted, devMode, shortLinksEnabled }: FooterProps) => {
  const recording = useRecording(hosted);
  const codeView = appStore.useState((state) => state.codeView);
  const downloadLabel = recording.downloading ? "Cancel" : "Download";
  return (
    <FooterWrapper>
      {recording.error && (
        <div role="alert" className="mb-2 rounded bg-[#ececec] p-1 text-sm text-center">
          {recording.error}
          {recording.limited && (
            <a className="underline ml-2" href="https://developers.openai.com/api/docs/guides/realtime">
              Build with the Realtime API
            </a>
          )}
        </div>
      )}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
        {devMode ? <DocsLink /> : (
          <Button
            color="tertiary"
            onClick={recording.download}
            aria-label={recording.downloading ? "Cancel download" : "Download"}
            disabled={recording.empty}
          >
            <Download />
            <span className="uppercase hidden md:inline pr-3">{downloadLabel}</span>
          </Button>
        )}
        {devMode ? (
          <CodeCopyButton key={codeView} />
        ) : (
          <ShareButton shortLinksEnabled={shortLinksEnabled} />
        )}
        <div className="flex col-span-1 sm:col-span-2">
          <PlayButton recording={recording} />
        </div>
      </div>
    </FooterWrapper>
  );
};

const DocsLink = () => {
  return (
    <Button
      color="tertiary"
      aria-label="Docs"
      href="https://developers.openai.com/api/docs/guides/realtime"
    >
      <Docs />

      <span className="uppercase hidden md:inline pr-3">Docs</span>
    </Button>
  );
};
