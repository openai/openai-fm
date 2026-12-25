import { type MouseEvent, useRef, useState } from "react";
import { copyText } from "../lib/copyText";
import { createShareHash } from "@/lib/share";
import { appStore } from "@/lib/store";
import { Share } from "./ui/Icons";
import { Button } from "./ui/Button";
import ShareDialog from "./ShareDialog";

export const ShareButton = ({
  shortLinksEnabled,
}: {
  shortLinksEnabled: boolean;
}) => {
  const [pending, setPending] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const handleShare = async ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
    if (pending) return;
    trigger.current = currentTarget;
    setPending(true);
    setCopied(false);
    try {
      const hash = await createShareHash(
        appStore.getState(),
        shortLinksEnabled
      );
      if (!currentTarget.isConnected) return;
      const url = `${window.location.origin}${window.location.pathname}#${hash}`;
      setShareUrl(url);
      void copyText(url);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <span aria-live="polite" className="sr-only">
        {pending && "Creating share link."}
        {copied && "Link copied."}
      </span>
      <Button
        color="secondary"
        aria-label="Share"
        aria-haspopup="dialog"
        aria-disabled={pending}
        onClick={handleShare}
      >
        <span className="flex gap-2 items-center justify-center">
          <Share />
          <span className="uppercase hidden @[50rem]:inline pr-3">Share</span>
        </span>
      </Button>
      {shareUrl && (
        <ShareDialog
          shareUrl={shareUrl}
          onClose={(didCopy) => {
            setShareUrl(null);
            setCopied(didCopy);
          }}
          restoreFocus={() => trigger.current?.focus()}
        />
      )}
    </>
  );
};
