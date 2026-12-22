"use client";

import { DIconArrowRight, DIconBook, DIconExternalLink, DIconMail, DIconRocket, DIconShieldCheck } from "@dokedu/icons/react";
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

  const externalLinks = [
    { href: supportLinks.coffee, icon: DIconExternalLink, label: "sponsor.coffee", text: "sponsor.coffeeText" },
    { href: supportLinks.website, icon: DIconExternalLink, label: "sponsor.supportSite", text: "sponsor.supportSiteText" },
    { href: supportLinks.github, icon: DIconExternalLink, label: "sponsor.github", text: "sponsor.githubText" },
  ] as const;
  const activeLinks = externalLinks.filter(link => link.href);

  return <div className="mx-auto w-full max-w-6xl space-y-10 py-2 sm:py-5">
    <section className="grid items-center gap-8 lg:grid-cols-[1.15fr_1fr] lg:gap-12">
      <div className="py-2 sm:py-6">
        <span className="mb-6 inline-flex items-center text-xs font-medium tracking-wide text-primary">{t("sponsor.badge")}</span>
        <h1 className="max-w-xl text-4xl leading-[1.06] font-semibold tracking-[-0.045em] text-balance sm:text-5xl xl:text-6xl">{t("sponsor.title")}</h1>
        <p className="mt-6 max-w-lg text-base leading-8 text-muted-foreground">{t("sponsor.intro")}</p>
        <p className="mt-7 text-xs text-muted-foreground">{t("sponsor.smallSupport")}</p>
      </div>

      <div className="relative isolate overflow-hidden rounded-3xl border border-[#315751] bg-[#102f2d] p-6 text-white shadow-lg shadow-primary/5 sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -top-20 -right-20 -z-10 size-64 rounded-full bg-[#70d6b5]/10 blur-3xl" />
        <h2 className="text-2xl font-semibold tracking-tight">{t("sponsor.supportTitle")}</h2>
        <p className="mt-3 text-sm leading-7 text-[#c1d5ce]">{t("sponsor.supportText")}</p>
        <div className="mt-6 space-y-2.5">
          {activeLinks.map(({ href: url, icon: Icon, label, text }) => <a key={label} href={url!} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ variant: "outline" }), "h-auto min-h-14 w-full justify-between gap-3 rounded-xl px-4 py-3", label === "sponsor.coffee" ? "border-transparent bg-[#b3e7d8] text-[#102f2d] hover:bg-[#c8f0e4] hover:text-[#102f2d]" : "border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white")}>
            <span className="flex min-w-0 items-center gap-3"><Icon /><span className="min-w-0 text-left whitespace-normal"><span className="block text-sm font-medium">{t(label)}</span><span className={cn("mt-0.5 block text-xs font-normal", label === "sponsor.coffee" ? "text-[#315751]" : "text-[#c1d5ce]")}>{t(text)}</span></span></span><DIconArrowRight />
          </a>)}
          {activeLinks.length === 0 && <a href={href} className={cn(buttonVariants({ size: "lg" }), "h-auto min-h-11 w-full gap-2 rounded-xl border-transparent bg-[#b3e7d8] px-4 py-3 text-center whitespace-normal text-[#102f2d] hover:bg-[#c8f0e4]")}><DIconMail />{t("sponsor.contact")}<DIconArrowRight /></a>}
        </div>
        {activeLinks.length === 0 && <p className="mt-3 text-xs leading-5 text-[#a5c1b9]">{t("sponsor.mailNote")}</p>}
      </div>
    </section>

    <section aria-labelledby="sponsor-areas" className="space-y-5 border-t pt-8">
      <h2 id="sponsor-areas" className="text-base font-semibold tracking-tight">{t("sponsor.areas")}</h2>
      <div className="grid gap-6 md:grid-cols-3 md:gap-8">
        {areas.map(({ icon: Icon, title, text }) => <article key={title} className="flex items-start gap-3.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl border bg-muted/40 text-primary"><Icon className="size-4" /></span>
          <div><h3 className="text-sm font-semibold">{t(title)}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{t(text)}</p></div>
        </article>)}
      </div>
    </section>

    <section className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border bg-muted/30 p-5 sm:p-6">
      <div className="max-w-2xl space-y-2">
        <h2 className="text-sm font-semibold">{t("sponsor.together")}</h2>
        <p className="text-sm leading-6 text-muted-foreground">{t("sponsor.togetherText")}</p>
      </div>
      <div className="flex flex-wrap gap-2"><Link href="/feedback" className={buttonVariants({ variant: "outline", size: "lg" })}>{t("sponsor.feedback")}<DIconArrowRight /></Link><a href={href} title={email} className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "max-w-full gap-2")}><DIconMail />{t("sponsor.business")}</a></div>
    </section>
  </div>;
}
