"use client";

import type { ReactNode } from "react";
import { DeployFlow } from "@/components/deploy-flow";
import { LanguageMenu } from "@/components/language";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { useText } from "@/lib/language";
import { problemText, type Problem } from "@/lib/text";

export function AuthShell({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh md:grid-cols-2">
      <main data-half="form" className="grid place-items-center bg-muted/50 px-4 py-8 dark:bg-background">
        <div className="w-full max-w-md rounded-2xl border bg-card p-5 shadow-sm sm:p-8">
          <div className="flex items-center justify-between">
            <Logo />
            <div className="flex">
              <LanguageMenu />
              <ThemeToggle />
            </div>
          </div>
          <h1 className="mt-8 text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{intro}</p>
          <div className="mt-7">{children}</div>
        </div>
      </main>
      <div
        data-half="flow"
        aria-hidden="true"
        className="hidden place-items-center bg-teal-900 p-8 text-white md:grid lg:p-12"
      >
        <DeployFlow />
      </div>
    </div>
  );
}

export function FormError({ problem }: { problem: Problem | null }) {
  const t = useText();
  if (!problem) return null;
  return (
    <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {problemText(t, problem)}
    </p>
  );
}
