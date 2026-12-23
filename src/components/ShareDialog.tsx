import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon } from "@radix-ui/react-icons";
import { useMessages } from "@/lib/store";
import { copyText } from "../lib/copyText";

export default function ShareDialog({
  shareUrl,
  onClose,
}: {
  shareUrl: string;
  onClose: () => void;
}) {
  const t = useMessages();
  const link = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);

  const handleCopy = async () => {
    // Keep the fallback textarea inside the dialog's focus trap.
    const container = link.current?.parentElement ?? document.body;
    const copied = await copyText(shareUrl, container);
    if (!link.current) return;
    if (copied) return onClose();
    setFailed(true);
    link.current.focus();
    link.current.select();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-black/30" />
        <Dialog.Content className="fixed z-40 left-1/2 top-1/2 max-h-[85vh] w-[90vw] max-w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-md bg-white p-[25px] shadow-lg focus:outline-none">
          <Dialog.Title className="text-[17px] font-medium">{t.shareTitle}</Dialog.Title>
          <Dialog.Description className="mb-5 mt-2.5 text-[15px] leading-normal">
            {t.shareDescription}
          </Dialog.Description>
          <input
            ref={link}
            className="h-[35px] w-full rounded border border-black/20 px-2.5 text-[15px]"
            aria-label={t.shareLink}
            readOnly
            value={shareUrl}
            onFocus={(event) => event.currentTarget.select()}
          />
          {failed && (
            <p role="alert" className="mt-3 text-sm">
              {t.linkFailed}
            </p>
          )}
          <div className="mt-[25px] flex justify-end">
            <button
              type="button"
              className="h-[35px] cursor-pointer rounded px-[15px] text-[15px] font-medium hover:bg-black/5"
              onClick={handleCopy}
            >
              {t.copy}
            </button>
          </div>
          <Dialog.Close
            aria-label={t.close}
            className="absolute right-2.5 top-2.5 flex size-[25px] cursor-pointer items-center justify-center rounded-full hover:bg-black/5"
          >
            <Cross2Icon />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
