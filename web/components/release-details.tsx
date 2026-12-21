"use client";

import { DIconArrowRight, DIconChevronLeft, DIconSparkles } from "@dokedu/icons/react";
import Link from "next/link";
import { useCallback } from "react";
import { LoadError } from "@/components/load-error";
import { Logo } from "@/components/logo";
import { ReleaseNotes } from "@/components/release-notes";
import { ThemeToggle } from "@/components/theme-toggle";
import { UpdateActions } from "@/components/update-actions";
import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { DEMO_RELEASE_ID, demoRelease } from "@/lib/releases";

export function ReleaseDetails() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(useCallback(async () => {
    const id = window.location.pathname.split("/").filter(Boolean).at(-1) ?? "";
    if (process.env.NODE_ENV === "development" && id === DEMO_RELEASE_ID) return demoRelease(t);
    return api.releaseDetails(id);
  }, [t]));
  const date = data?.publishedAt ? new Date(data.publishedAt) : null;

  return (
    <div className="flex min-h-dvh flex-col bg-muted/20">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" aria-label={t("updates.backToPanel")}><Logo /></Link>
          <div className="flex items-center gap-2">
            <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}><DIconChevronLeft />{t("updates.backToPanel")}</Link>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6 sm:px-8 sm:py-9">
        {error ? <LoadError problem={error} onRetry={reload} /> : !data ? <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p> : (
          <article>
            <nav aria-label={t("updates.releaseNavigation")} className="mb-5">
              <Link href="/settings/updates" className="inline-flex items-center gap-1.5 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><DIconChevronLeft className="size-3.5" />{t("menu.settingsUpdates")}</Link>
            </nav>
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
              <div className="min-w-0 space-y-6">
                <header className="relative overflow-hidden rounded-2xl border bg-card p-6 sm:p-8">
                  <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-linear-to-b from-primary/5 to-transparent" />
                  <div className="relative space-y-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-2 text-sm font-medium text-primary"><DIconSparkles className="size-4" />{t("updates.releaseNotes")}</span>
                      <span className="rounded-full border bg-muted/50 px-2.5 py-0.5 font-mono text-xs">{`v${data.version}`}</span>
                      {!data.url && <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2.5 py-0.5 text-xs text-amber-700 dark:text-amber-400">{t("updates.demoLabel")}</span>}
                    </div>
                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{data.title}</h1>
                    <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{t(data.url ? "updates.releaseIntro" : "updates.demoIntro")}</p>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-muted-foreground">
                      {date && !Number.isNaN(date.getTime()) && <time dateTime={data.publishedAt}>{new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(date)}</time>}
                      {data.prerelease && <span>{t("updates.prerelease")}</span>}
                      {data.url && <a href={data.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>{t("updates.onGitHub")}<DIconArrowRight /></a>}
                    </div>
                  </div>
                </header>
                <section aria-label={t("updates.releaseNotes")} className="rounded-2xl border bg-card p-6 sm:p-8">{data.body.trim() ? <ReleaseNotes body={data.body} /> : <p className="text-muted-foreground">{t("updates.noNotes")}</p>}</section>
              </div>
              <UpdateActions release={data} />
            </div>
          </article>
        )}
      </main>
      <footer className="mt-6 border-t bg-background">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3"><span className="font-semibold text-foreground">Surn</span><span className="h-3 border-l" aria-hidden="true" /><span>{t("updates.footerText")}</span></div>
          <nav aria-label={t("updates.footerNavigation")} className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Link href="/docs" className="rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{t("updates.helpLink")}</Link>
            <Link href="/settings/updates" className="rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">{t("menu.settingsUpdates")}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
