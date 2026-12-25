import type { ReactNode } from "react";

interface BlockProps {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}

export function Block({ title, action, children }: BlockProps) {
  return (
    <div className="flex flex-1 min-w-0 flex-col shrink-0 mb-10">
      <div className="flex flex-wrap justify-between -mb-[1px] relative items-center gap-2">
        <h2 className="flex uppercase py-1 text-current/70">{title}</h2>
        <div className="flex flex-1 h-[1px] bg-foreground/8" />
        {action}
      </div>
      <div className="flex flex-1 flex-col pt-3 rounded-md">{children}</div>
    </div>
  );
}
