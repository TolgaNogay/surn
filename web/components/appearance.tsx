"use client";

import { DIconMonitor, DIconMoon, DIconSun } from "@dokedu/icons/react";
import { useText } from "@/lib/language";
import type { Key } from "@/lib/text";
import { useTheme, type ThemeChoice } from "@/lib/theme";

const options: { value: ThemeChoice; title: Key; text: Key; icon: typeof DIconSun }[] = [
  { value: null, title: "appearance.system", text: "appearance.systemText", icon: DIconMonitor },
  { value: "light", title: "appearance.light", text: "appearance.lightText", icon: DIconSun },
  { value: "dark", title: "appearance.dark", text: "appearance.darkText", icon: DIconMoon },
];

export function Appearance() {
  const t = useText();
  const { choice, choose } = useTheme();
  return (
    <fieldset className="max-w-xl rounded-xl border bg-card p-5 sm:p-6">
      <legend className="sr-only">{t("appearance.theme")}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {options.map(({ value, title, text, icon: Icon }) => (
          <label
            key={title}
            className="cursor-pointer rounded-lg border p-4 text-sm has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input type="radio" name="theme" className="sr-only" checked={choice === value} onChange={() => choose(value)} />
            <Icon className="size-5 text-primary" />
            <span className="mt-3 block font-medium">{t(title)}</span>
            <span className="mt-0.5 block text-muted-foreground">{t(text)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
