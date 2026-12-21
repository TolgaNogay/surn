"use client";

import type { ReactNode } from "react";
import { DIconArrowRight, DIconGlobe, DIconRocket, DIconShieldCheck, DIconTerminal } from "@dokedu/icons/react";
import { LanguageMenu } from "@/components/language";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/logo";
import { useText } from "@/lib/language";

export function LoginShell({title,intro,children}:{title:string;intro:string;children:ReactNode}){
 const t=useText();
 return <div className="relative min-h-dvh bg-background p-3 sm:p-5 lg:p-6">
 <div className="mx-auto grid min-h-[calc(100dvh-1.5rem)] max-w-[100rem] lg:min-h-[calc(100dvh-3rem)] lg:grid-cols-[1.05fr_1fr] lg:gap-6">
 <aside data-half="flow" className="relative isolate hidden flex-col overflow-hidden rounded-[2rem] bg-[#102f2d] px-10 py-10 text-white lg:flex xl:px-14">
   <div aria-hidden="true" className="pointer-events-none absolute -top-32 -right-48 -z-10 size-[42rem] rounded-full bg-[#6ed5b3]/15 blur-[100px]"/>
   <div aria-hidden="true" className="pointer-events-none absolute -bottom-64 -left-48 -z-10 size-[40rem] rounded-full bg-[#328e82]/20 blur-[100px]"/>
   <svg aria-hidden="true" viewBox="0 0 800 1000" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 -z-10 size-full fill-none">
     <ellipse cx="770" cy="500" rx="420" ry="650" transform="rotate(32 770 500)" stroke="white" strokeOpacity=".045"/>
     <ellipse cx="770" cy="500" rx="480" ry="710" transform="rotate(32 770 500)" stroke="white" strokeOpacity=".035"/>
     <ellipse cx="770" cy="500" rx="540" ry="770" transform="rotate(32 770 500)" stroke="white" strokeOpacity=".025"/>
   </svg>
   <div className="my-auto py-16 xl:py-20">
     <span aria-hidden="true" className="mb-7 inline-flex size-12 items-center justify-center rounded-full border border-white/15 bg-white/[0.03] text-[#a9e4d1]"><DIconRocket className="size-5"/></span>
     <h2 className="max-w-lg text-[clamp(2.25rem,3.6vw,3.75rem)] leading-[1.08] font-medium tracking-[-0.045em] text-[#f4faf7]">{t("loginDesign.headline")}</h2>
     <p className="mt-6 max-w-sm text-sm leading-7 text-[#c1d5ce]/65">{t("loginDesign.description")}</p>
     <div className="relative mt-14 max-w-md">
       <div aria-hidden="true" className="absolute top-7 right-[16%] left-[16%] h-px bg-linear-to-r from-[#a0dccb]/10 via-[#a0dccb]/40 to-[#a0dccb]/10"/>
       <div className="relative flex items-start justify-between">
         {[DIconTerminal,DIconRocket,DIconGlobe].map((Icon,i)=><div key={i} className="flex w-1/3 flex-col items-center gap-3">
           <span className="grid size-14 place-items-center rounded-full border border-[#42645b] bg-[#193d35] shadow-[0_0_24px_#8ad9c008]"><Icon className="size-5 text-[#b6e3d3]"/></span>
           <span className="text-xs text-white/55">{t(i===0?"loginDesign.code":i===1?"loginDesign.deploy":"loginDesign.domain")}</span>
         </div>)}
       </div>
     </div>
   </div>
   <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6">
     <p className="text-[11px] text-white/35">{t("loginDesign.footer")}</p>
     <span className="flex items-center gap-2 text-[11px] text-[#b4d7ca]/65"><DIconShieldCheck className="size-3.5"/>{t("loginDesign.control")}</span>
   </div>
 </aside>
 <main data-half="form" className="flex min-w-0 flex-col">
   <header className="px-4 py-3 sm:px-8"><div className="mx-auto flex w-full max-w-sm items-center justify-between gap-4"><Logo/><div className="flex items-center gap-1"><LanguageMenu/><ThemeToggle/></div></div></header>
   <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
     <div className="w-full max-w-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300">
       <div className="mb-7 inline-flex size-11 items-center justify-center rounded-2xl border bg-muted/50 text-primary"><DIconArrowRight className="size-5"/></div>
       <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
       <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{intro}</p>
       <div className="mt-8">{children}</div>
     </div>
   </div>
   <footer className="px-6 pb-5 text-center text-xs text-muted-foreground">{t("loginDesign.control")}</footer>
 </main>
 </div>
 </div>;
}
