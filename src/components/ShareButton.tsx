import { type MouseEvent, useState } from "react";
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
  const [open, setOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const handleShare = async ({ currentTarget }: MouseEvent) => {
    setPending(true);
    try {
      const hash = await createShareHash(
        appStore.getState(),
        shortLinksEnabled
      );
      if (!currentTarget.isConnected) return;
      const url = `${window.location.origin}${window.location.pathname}#${hash}`;
      setShareUrl(url);
      setOpen(true);
      await copyText(url);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <Button color="secondary" disabled={pending} onClick={handleShare}>
        <span className="flex gap-2 items-center justify-center">
          <Share />
          <span className="uppercase hidden md:inline pr-3">Share</span>
        </span>
      </Button>
      <ShareDialog shareUrl={shareUrl} open={open} onOpenChange={setOpen} />
    </>
  );
};
