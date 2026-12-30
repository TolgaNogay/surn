"use client";

import { DIconArrowRight, DIconSparkles } from "@dokedu/icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { useLanguage, useText } from "@/lib/language";
import { markNewsRead, news } from "@/lib/news";
import { matches } from "@/lib/search";
import type { Key } from "@/lib/text";

type Category="interface"|"security"|"deploy";
const detail:Record<number,{category:Category;href:string}>={
 21:{category:"security",href:"/settings/updates"},
 22:{category:"deploy",href:"/settings/updates"},
 23:{category:"deploy",href:"/settings/updates"},
 24:{category:"interface",href:"/settings/updates"},
 25:{category:"security",href:"/settings/updates"},
 20:{category:"security",href:"/settings/updates"},
 19:{category:"security",href:"/settings/updates"},
 18:{category:"security",href:"/settings/backup"},
 17:{category:"deploy",href:"/mail"},
 16:{category:"deploy",href:"/addons"},
 15:{category:"interface",href:"/keys/mcp"},
 14:{category:"deploy",href:"/containers"},
 13:{category:"interface",href:"/sponsor"},
 12:{category:"security",href:"/team/members"},
 11:{category:"deploy",href:"/settings/updates"},
 1:{category:"interface",href:"/settings/appearance"},
 2:{category:"interface",href:"/"},
 3:{category:"security",href:"/settings/security"},
 4:{category:"interface",href:"/"},
 5:{category:"deploy",href:"/projects"},
 6:{category:"interface",href:"/settings/language"},
 7:{category:"deploy",href:"/projects"},
 8:{category:"deploy",href:"/projects"},
 9:{category:"deploy",href:"/integrations/github"},
 10:{category:"security",href:"/settings/updates"},
};
const categoryLabels:Record<Category,Key>={interface:"newsPage.interface",security:"newsPage.security",deploy:"newsPage.deploy"};

export function News() {
 const t=useText();
 const {language}=useLanguage();
 const day=new Intl.DateTimeFormat(language,{dateStyle:"long",timeZone:"UTC"});
 const [query,setQuery]=useState("");
 const [category,setCategory]=useState("all");
 useEffect(markNewsRead,[]);
 const shown=news.filter(item=>(category==="all"||detail[item.id].category===category)&&matches(t(`news.${item.id}.title`)+" "+t(`news.${item.id}.text`),query));
 const dates=Array.from(new Set(shown.map(item=>item.date)));
 return <div className="space-y-7">
   <section className="relative overflow-hidden rounded-2xl border bg-primary/5 p-6 sm:p-8">
     <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-primary/5"/>
     <div className="relative flex flex-wrap items-center justify-between gap-5">
       <div className="max-w-xl">
         <span className="mb-4 inline-flex items-center gap-2 text-xs font-medium text-primary"><DIconSparkles className="size-4"/>{t("newsPage.eyebrow")}</span>
         <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("newsPage.title")}</h2>
         <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("newsPage.intro")}</p>
       </div>
       <div className="space-y-1 border-l-2 border-primary/25 pl-5">
         <p className="text-xs text-muted-foreground">{t("newsPage.lastUpdate")}</p>
         <time dateTime={news[0].date} className="block text-sm font-medium">{day.format(new Date(news[0].date))}</time>
         <p className="text-xs text-muted-foreground">{t("newsPage.count",{count:news.length})}</p>
       </div>
     </div>
   </section>
   <div className="flex flex-wrap items-center justify-between gap-3">
     <SearchInput label={t("newsPage.search")} value={query} onChange={setQuery}/>
     <ChoiceMenu label={t("newsPage.filter")} value={category} options={[["all",t("newsPage.all")],...Object.entries(categoryLabels).map(([key,label]):[string,string]=>[key,t(label)])]} onChange={setCategory} className="w-full sm:w-48"/>
   </div>
   <div aria-live="polite" className="sr-only">{t("newsPage.count",{count:shown.length})}</div>
   {shown.length===0 ? <div className="rounded-2xl border border-dashed p-10 text-center">
     <p className="text-sm text-muted-foreground">{t("newsPage.empty")}</p>
     <Button variant="outline" className="mt-4" onClick={()=>{setQuery("");setCategory("all");}}>{t("newsPage.clear")}</Button>
   </div> : <ol className="space-y-8">
     {dates.map(date=>{
       const items=shown.filter(item=>item.date===date);
       return <li key={date}>
         <section aria-labelledby={`news-date-${date}`}>
           <div className="mb-4 flex flex-wrap items-center gap-3">
             <h2 id={`news-date-${date}`} className="text-base font-semibold"><time dateTime={date}>{day.format(new Date(date))}</time></h2>
             <span className="text-xs text-muted-foreground">{t("newsPage.count",{count:items.length})}</span>
             <span aria-hidden="true" className="h-px min-w-8 flex-1 bg-border"/>
           </div>
           <article className="rounded-2xl border bg-card p-5 sm:p-7">
             <div className="flex flex-wrap items-center gap-3">
               <span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary"><DIconSparkles className="size-5"/></span>
               <h3 className="text-lg font-semibold tracking-tight">{t("newsPage.releaseTitle")}</h3>
               {date===news[0].date&&<span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{t("newsPage.latest")}</span>}
             </div>
             <p className="mt-4 max-w-3xl text-sm leading-7 text-muted-foreground">{t("newsPage.releaseSummary")}</p>
             <details open className="group mt-5 border-t pt-4">
               <summary className="w-fit cursor-pointer rounded-sm text-sm font-medium text-primary outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">{t("newsPage.details")}</summary>
               <div className="mt-5 space-y-4">
                 {items.map(item=><div key={item.id} className="border-l-2 border-primary/15 pl-4">
                   <Link href={detail[item.id].href} className="inline-flex items-center gap-2 text-sm font-medium hover:text-primary">{t(`news.${item.id}.title`)}<DIconArrowRight className="size-3"/></Link>
                   <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t(`news.${item.id}.text`)}</p>
                 </div>)}
               </div>
             </details>
           </article>
         </section>
       </li>;
     })}
   </ol>}
 </div>;
}
