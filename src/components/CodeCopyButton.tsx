import { useEffect, useState } from "react";
import { useMessages } from "@/lib/store";
import { copyText } from "@/lib/copyText";
import { Button } from "./ui/Button";
import { Copy, Check } from "./ui/Icons";

export const CodeCopyButton = ({ code }: { code: string }) => {
  const t = useMessages();
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const copied = status === "copied";
  const label = copied ? t.copied : t.copy;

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
      {status === "failed" && (
        <p role="alert" className="absolute bottom-full mb-2 w-full bg-background p-2 text-center text-sm">
          {t.codeFailed}
        </p>
      )}
      <Button color="secondary" aria-label={label} onClick={handleCopy}>
        <span className="flex gap-2 items-center justify-center">
          {copied ? <Check /> : <Copy />}
          <span className="uppercase hidden md:inline pr-3">{label}</span>
        </span>
      </Button>
    </>
  );
};
