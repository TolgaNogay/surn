import { useText } from "@/lib/language";
import type { Tone } from "@/lib/status";
import type { Key } from "@/lib/text";

const colors: Record<Tone, string> = {
  good: "bg-emerald-500",
  bad: "bg-destructive",
  busy: "bg-amber-500 motion-safe:animate-pulse",
  quiet: "bg-foreground/30",
};

export function StatusBadge({ text, tone }: { text: Key; tone: Tone }) {
  const t = useText();
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <i className={`size-2 shrink-0 rounded-full ${colors[tone]}`} />
      {t(text)}
    </span>
  );
}
