import { useEffect, useState } from "react";
import { copyText } from "@/lib/copyText";
import { Button } from "./ui/Button";
import { Copy, Check } from "./ui/Icons";

export const CodeCopyButton = ({ code }: { code: string }) => {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const copied = status === "copied";
  const label = copied ? "Copied" : "Copy";

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setStatus("idle"), 1600);
    return () => clearTimeout(timeout);
  }, [copied]);

  const handleCopy = async () => {
    if (copied || status === "copying") return;
    setStatus("copying");
    const success = await copyText(code);
    setStatus(success ? "copied" : "failed");
  };

  return (
    <>
      <span aria-live="polite" className="sr-only">{copied && "Code copied."}</span>
      {status === "failed" && (
        <p role="alert" className="order-first col-span-full bg-background p-2 text-center text-sm">
          Copy failed. Select the code above and copy it manually.
        </p>
      )}
      <Button color="secondary" aria-label={label} onClick={handleCopy}>
        <span className="flex gap-2 items-center justify-center">
          {copied ? <Check /> : <Copy />}
          <span className="uppercase hidden @[50rem]:inline pr-3">{label}</span>
        </span>
      </Button>
    </>
  );
};
