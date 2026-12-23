import type { ReactNode } from "react";
import { useMessages } from "@/lib/store";
import { Docs, Download } from "./Icons";
import { Button } from "./Button";
import s from "./Footer.module.css";
import { CodeCopyButton } from "../CodeCopyButton";
import PlayButton from "../PlayButton";
import { useRecording } from "@/hooks/useRecording";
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
  code?: string;
  shortLinksEnabled: boolean;
}

export const Footer = ({ hosted, code, shortLinksEnabled }: FooterProps) => {
  const t = useMessages();
  const recording = useRecording(hosted);
  const downloadLabel = recording.downloading ? t.cancel : t.download;
  return (
    <FooterWrapper>
      {recording.error && (
        <div role="alert" className="mb-2 rounded bg-[#ececec] p-1 text-sm text-center">
          {recording.error}
          {recording.limited && (
            <a className="underline ml-2" href="https://developers.openai.com/api/docs/guides/realtime">
              {t.build}
            </a>
          )}
        </div>
      )}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
        {code !== undefined ? <DocsLink /> : (
          <Button
            color="tertiary"
            onClick={recording.download}
            aria-label={recording.downloading ? t.cancelDownload : t.download}
            disabled={recording.empty}
          >
            <Download />
            <span className="uppercase hidden md:inline md:max-lg:text-[14px] lg:pr-3">{downloadLabel}</span>
          </Button>
        )}
        {code !== undefined ? (
          <CodeCopyButton key={code} code={code} />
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
  const t = useMessages();
  return (
    <Button
      color="tertiary"
      aria-label={t.docs}
      href="https://developers.openai.com/api/docs/guides/realtime"
    >
      <Docs />

      <span className="uppercase hidden md:inline pr-3">{t.docs}</span>
    </Button>
  );
};
