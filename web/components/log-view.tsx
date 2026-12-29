"use client";

import { DIconCheck, DIconCopy } from "@dokedu/icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { cn } from "@/lib/utils";

/** Output of a program. It follows new lines, unless someone scrolled up to read. */
export function LogView({ label, text, empty, className }: { label: string; text: string; empty: string; className?: string }) {
  const t = useText();
  const box = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (box.current && follow.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  async function copy() {
    if (!(await copyToClipboard(text))) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="relative h-full min-h-0">
      <pre
        ref={box}
        tabIndex={0}
        role="region"
        aria-label={label}
        onScroll={(e) => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          follow.current = scrollHeight - scrollTop - clientHeight < 24;
        }}
        className={cn("h-full min-h-0 max-h-96 overflow-y-auto overscroll-contain rounded-lg bg-teal-950 px-4 py-3 pr-14 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-teal-50 outline-none focus-visible:ring-3 focus-visible:ring-ring/50", className)}
      >
        {text || <span className="text-teal-100/70">{empty}</span>}
      </pre>
      <Button
        variant="outline"
        size="icon-sm"
        className="absolute top-2 right-2 border-teal-700/70 bg-teal-950/80 text-teal-50 hover:bg-teal-900 hover:text-white"
        disabled={!text}
        onClick={() => void copy()}
        aria-label={t("twoFactor.copy")}
        title={copied ? t("twoFactor.copied") : t("twoFactor.copy")}
      >
        {copied ? <DIconCheck className="size-3.5" /> : <DIconCopy className="size-3.5" />}
      </Button>
    </div>
  );
}
