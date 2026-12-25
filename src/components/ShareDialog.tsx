import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon } from "@radix-ui/react-icons";
import { copyText } from "../lib/copyText";

export default function ShareDialog({
  shareUrl,
  onClose,
  restoreFocus,
}: {
  shareUrl: string;
  onClose: (copied: boolean) => void;
  restoreFocus: () => void;
}) {
  const link = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);

  const handleCopy = async () => {
    // Keep the fallback textarea inside the dialog's focus trap.
    const container = link.current?.parentElement ?? document.body;
    const copied = await copyText(shareUrl, container);
    if (!link.current) return;
    if (copied) return onClose(true);
    setFailed(true);
    link.current.focus();
    link.current.select();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(false); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-black/30" />
        <Dialog.Content
          className="fixed z-40 left-1/2 top-1/2 max-h-[85dvh] w-[90vw] max-w-[500px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto scroll-p-2 wrap-anywhere rounded-md bg-white p-[25px] shadow-lg"
          onFocusCapture={(event) => {
            // Radix focuses without scrolling when the dialog opens or wraps.
            event.target.scrollIntoView({ block: "nearest" });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <Dialog.Title className="pr-6 text-xl font-medium">Share Link</Dialog.Title>
          <Dialog.Description className="mb-5 mt-2.5 text-lg leading-normal">
            Copy the link below to share with others.
          </Dialog.Description>
          <input
            ref={link}
            className="min-h-[35px] w-full rounded border border-black/60 px-2.5 text-[max(1rem,16px)]"
            aria-label="Share link"
            readOnly
            value={shareUrl}
            onFocus={(event) => event.currentTarget.select()}
          />
          {failed && (
            <p role="alert" className="mt-3 text-sm">
              Copy failed. Copy the selected link manually.
            </p>
          )}
          <div className="mt-[25px] flex justify-end">
            <button
              type="button"
              className="min-h-[35px] cursor-pointer rounded bg-foreground px-[15px] text-lg font-medium text-white"
              onClick={handleCopy}
            >
              Copy
            </button>
          </div>
          <Dialog.Close
            aria-label="Close"
            className="absolute right-2.5 top-2.5 flex size-10 cursor-pointer items-center justify-center rounded-full hover:bg-black/5"
          >
            <Cross2Icon />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
