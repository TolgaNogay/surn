"use client";

import { DIconArrowRight, DIconBook, DIconExternalLink, DIconMail, DIconRocket, DIconShieldCheck, DIconStar } from "@dokedu/icons/react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { useText } from "@/lib/language";
import { cn } from "@/lib/utils";
import { supportLinks } from "@/lib/support";

const email = "help@surn.dev";
const areas = [
  { icon: DIconRocket, title: "sponsor.features", text: "sponsor.featuresText" },
  { icon: DIconShieldCheck, title: "sponsor.maintenance", text: "sponsor.maintenanceText" },
  { icon: DIconBook, title: "sponsor.guides", text: "sponsor.guidesText" },
] as const;

export function Sponsor() {
  const t = useText();
  const query = new URLSearchParams({ subject: t("sponsor.mailSubject"), body: t("sponsor.mailBody") });
  const href = `mailto:${email}?${query.toString().replaceAll("+", "%20")}`;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-10 py-2 sm:py-5">
      <section className="grid items-center gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12">
        <div className="py-2 sm:py-6">
          <span className="mb-5 inline-flex items-center rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium tracking-wide text-primary">
            {t("sponsor.badge")}
          </span>
          <h1 className="max-w-xl text-4xl leading-[1.06] font-semibold tracking-[-0.045em] text-balance sm:text-5xl xl:text-6xl">
            {t("sponsor.title")}
          </h1>
          <p className="mt-5 max-w-lg text-base leading-8 text-muted-foreground">{t("sponsor.intro")}</p>
          <p className="mt-6 text-xs text-muted-foreground">{t("sponsor.smallSupport")}</p>
        </div>

        <div className="relative isolate overflow-hidden rounded-3xl border border-[#315751] bg-[#102f2d] p-6 text-white shadow-lg shadow-primary/5 sm:p-8">
          <div aria-hidden="true" className="pointer-events-none absolute -top-20 -right-20 -z-10 size-64 rounded-full bg-[#70d6b5]/15 blur-3xl" />
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-[#b3e7d8]">
              {"GitHub Sponsors"}
            </span>
          </div>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight">{t("sponsor.supportTitle")}</h2>
          <p className="mt-2.5 text-sm leading-7 text-[#c1d5ce]">{t("sponsor.supportText")}</p>

          <div className="mt-6 space-y-3">
            {supportLinks.github && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#70d6b5]/30 bg-[#b3e7d8]/15 px-4 py-3.5">
                <a
                  href={supportLinks.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 text-left outline-none hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <span className="block text-sm font-semibold text-white">{t("sponsor.github")}</span>
                  <span className="mt-0.5 block text-xs text-[#c8f0e4]">{t("sponsor.githubText")}</span>
                </a>
                <a
                  href={supportLinks.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t("sponsor.github")}
                  className={buttonVariants({ size: "sm" })}
                >
                  {t("sponsor.github")}
                  <DIconExternalLink className="size-3.5" />
                </a>
              </div>
            )}

            <a
              href={supportLinks.repo}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ variant: "outline" }),
                "h-auto min-h-14 w-full justify-between gap-3 rounded-xl border-white/15 bg-white/5 px-4 py-3 text-white hover:bg-white/10 hover:text-white",
              )}
            >
              <span className="flex min-w-0 items-center gap-3">
                <DIconStar className="shrink-0 text-[#b3e7d8]" />
                <span className="min-w-0 text-left whitespace-normal">
                  <span className="block text-sm font-medium">{t("sponsor.starRepo")}</span>
                  <span className="mt-0.5 block text-xs font-normal text-[#c1d5ce]">{t("sponsor.starRepoText")}</span>
                </span>
              </span>
              <DIconArrowRight className="shrink-0" />
            </a>

            {supportLinks.website && (
              <a
                href={supportLinks.website}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "outline" }),
                  "h-auto min-h-14 w-full justify-between gap-3 rounded-xl border-white/15 bg-white/5 px-4 py-3 text-white hover:bg-white/10 hover:text-white",
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <DIconExternalLink className="shrink-0" />
                  <span className="min-w-0 text-left whitespace-normal">
                    <span className="block text-sm font-medium">{t("sponsor.supportSite")}</span>
                    <span className="mt-0.5 block text-xs font-normal text-[#c1d5ce]">{t("sponsor.supportSiteText")}</span>
                  </span>
                </span>
                <DIconArrowRight className="shrink-0" />
              </a>
            )}
          </div>
        </div>
      </section>

      <section aria-labelledby="sponsor-areas" className="space-y-5 border-t pt-8">
        <h2 id="sponsor-areas" className="text-base font-semibold tracking-tight">{t("sponsor.areas")}</h2>
        <div className="grid gap-4 md:grid-cols-3 md:gap-5">
          {areas.map(({ icon: Icon, title, text }) => (
            <article key={title} className="flex flex-col gap-3 rounded-2xl border bg-card p-5 transition-colors hover:border-primary/35">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border bg-muted/40 text-primary">
                <Icon className="size-4" />
              </span>
              <div>
                <h3 className="text-sm font-semibold">{t(title)}</h3>
                <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{t(text)}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border bg-muted/30 p-5 sm:p-6">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-sm font-semibold">{t("sponsor.together")}</h2>
          <p className="text-sm leading-6 text-muted-foreground">{t("sponsor.togetherText")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/feedback" className={buttonVariants({ variant: "outline", size: "lg" })}>
            {t("sponsor.feedback")}
            <DIconArrowRight />
          </Link>
          <a href={href} title={email} className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "max-w-full gap-2")}>
            <DIconMail />
            {t("sponsor.business")}
          </a>
        </div>
      </section>
    </div>
  );
}
