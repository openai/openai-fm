"use client";

import { useEffect, useState } from "react";
import { copyText } from "@/lib/copyText";
import { Button } from "./ui/Button";
import { Check, Copy } from "./ui/Icons";

interface CodeCopyButtonProps {
  code: string;
  inline?: boolean;
}

export const CodeCopyButton = ({ code, inline = false }: CodeCopyButtonProps) => {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const copied = status === "copied";
  const label = copied ? "Copied" : "Copy";
  const Icon = copied ? Check : Copy;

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
        <p
          role="alert"
          className={inline
            ? "order-last w-full [contain:inline-size] text-right text-sm"
            : "order-first col-span-full bg-background p-2 text-center text-sm"}
        >
          Copy failed. Select the code and copy it manually.
        </p>
      )}
      <Button
        color={inline ? "default" : "secondary"}
        className={inline ? "size-10 flex-none p-0 @min-[25rem]:w-28" : undefined}
        aria-label={inline ? `${label} code` : label}
        onClick={handleCopy}
      >
        <Icon className={inline ? "size-6" : undefined} />
        <span className={inline ? "hidden @min-[25rem]:inline" : "uppercase hidden @[50rem]:inline pr-3"}>
          {label}
        </span>
      </Button>
    </>
  );
};
