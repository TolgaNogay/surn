"use client";

import { DIconMonitor, DIconMoon, DIconSun } from "@dokedu/icons/react";
import { useTheme, type ThemeChoice } from "@/lib/theme";

const options: { value: ThemeChoice; title: string; text: string; icon: typeof DIconSun }[] = [
  { value: null, title: "Sistem", text: "Bilgisayarının temasına uyar", icon: DIconMonitor },
  { value: "light", title: "Açık", text: "Her zaman açık", icon: DIconSun },
  { value: "dark", title: "Koyu", text: "Her zaman koyu", icon: DIconMoon },
];

export function Appearance() {
  const { choice, choose } = useTheme();
  return (
    <fieldset className="max-w-xl rounded-xl border bg-card p-5 sm:p-6">
      <legend className="sr-only">Tema</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {options.map(({ value, title, text, icon: Icon }) => (
          <label
            key={title}
            className="cursor-pointer rounded-lg border p-4 text-sm has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input type="radio" name="theme" className="sr-only" checked={choice === value} onChange={() => choose(value)} />
            <Icon className="size-5 text-primary" />
            <span className="mt-3 block font-medium">{title}</span>
            <span className="mt-0.5 block text-muted-foreground">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
