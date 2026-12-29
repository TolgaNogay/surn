"use client";

import type { ReactNode } from "react";
import { DIconBook, DIconExternalLink } from "@dokedu/icons/react";
import { LanguageMenu } from "@/components/language";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useText } from "@/lib/language";

export function LoginShell({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  const t = useText();
  return (
    <div className="relative isolate min-h-dvh overflow-hidden bg-background px-4 py-3 sm:px-6 sm:py-5">
      <div aria-hidden="true" className="pointer-events-none absolute -left-40 -top-44 z-0 size-[32rem] rounded-full bg-[#347c75]/[0.14] blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-52 -right-40 z-0 size-[30rem] rounded-full bg-[#347c75]/[0.12] blur-3xl" />
      <main className="relative z-10 flex min-h-[calc(100dvh-8rem)] items-center justify-center py-10 sm:py-14">
        <div className="w-full max-w-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300">
          <div className="mb-8">
            <Logo />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{intro}</p>
          <div className="mt-8">{children}</div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <nav aria-label={t("login.navigation")} className="flex flex-wrap gap-2">
              <a href="https://surn.dev/docs" target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "border border-border bg-muted text-foreground hover:bg-muted/75")}>
                <DIconBook />{t("login.docs")}
              </a>
              <a href="https://surn.dev/" target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant: "secondary", size: "sm" }), "border border-border bg-muted text-foreground hover:bg-muted/75")}>
                <DIconExternalLink />{t("login.website")}
              </a>
            </nav>
            <div className="flex shrink-0 items-center gap-1">
              <LanguageMenu />
              <ThemeToggle />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
