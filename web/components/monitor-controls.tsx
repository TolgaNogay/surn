"use client";

import { ChoiceMenu } from "@/components/ui/choice-menu";

import { Button } from "@/components/ui/button";
import { useText } from "@/lib/language";

export const control = "h-9 min-w-0 max-w-full rounded-lg border bg-card px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Refresh({ seconds, setSeconds, paused, toggle }: {
  seconds: number; setSeconds: (n: number) => void; paused: boolean; toggle: () => void;
}) {
  const t = useText();
  return <>
    <ChoiceMenu label={t("monitor.interval")} value={String(seconds)} onChange={v => setSeconds(Number(v))}
      options={[5,10,30,60].map(n => [String(n), n + " s"])} />
    <Button size="lg" variant="outline" aria-pressed={paused} onClick={toggle}>
      <span className={paused ? "size-2 rounded-full bg-amber-500" : "size-2 rounded-full bg-emerald-500"} />
      {t(paused ? "monitor.resume" : "monitor.pause")}
    </Button>
  </>;
}
