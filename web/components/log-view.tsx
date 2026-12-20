"use client";

import { useEffect, useRef } from "react";

/** Output of a program. It follows new lines, unless someone scrolled up to read. */
export function LogView({ label, text, empty }: { label: string; text: string; empty: string }) {
  const box = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    if (box.current && follow.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  return (
    <pre
      ref={box}
      tabIndex={0}
      role="region"
      aria-label={label}
      onScroll={(e) => {
        const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
        follow.current = scrollHeight - scrollTop - clientHeight < 24;
      }}
      className="max-h-96 overflow-y-auto rounded-lg bg-teal-950 px-4 py-3 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-teal-50 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {text || <span className="text-teal-100/70">{empty}</span>}
    </pre>
  );
}
