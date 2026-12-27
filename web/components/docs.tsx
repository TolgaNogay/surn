"use client";

import { DIconArrowRight, DIconCheck, DIconCopy, DIconRocket, DIconSearch } from "@dokedu/icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { RichText } from "@/components/rich-text";
import { SearchInput } from "@/components/search-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { useText } from "@/lib/language";
import { copyToClipboard } from "@/lib/clipboard";
import { matches } from "@/lib/search";
import type { Key } from "@/lib/text";
import { cn } from "@/lib/utils";

const topics: {id:string;title:Key;text:Key;href?:string;command?:string}[]=[
 {id:"start",title:"docsGuide.start",text:"docsGuide.startText",href:"/projects",command:"make build\n./surn serve"},
 {id:"deploy",title:"docs.deploy.title",text:"docs.deploy.text",href:"/projects"},
 {id:"domain",title:"docsGuide.domain",text:"docsGuide.domainText",href:"/projects"},
 {id:"variables",title:"docsGuide.variables",text:"docsGuide.variablesText",href:"/projects"},
 {id:"monitor",title:"docsGuide.monitor",text:"docsGuide.monitorText",href:"/monitoring/resources"},
 {id:"notifications",title:"docsGuide.notifications",text:"docsGuide.notificationsText",href:"/notifications/email"},
 {id:"password",title:"docs.password.title",text:"docs.password.text",command:"surn reset-password"},
 {id:"phone",title:"docs.phone.title",text:"docs.phone.text",command:"surn disable-2fa"},
 {id:"data",title:"docs.data.title",text:"docs.data.text",href:"/settings/backup"},
 {id:"address",title:"docs.address.title",text:"docs.address.text"},
 {id:"https",title:"docs.https.title",text:"docs.https.text"},
];

function Command({value}:{value:string}){
 const t=useText();
 const [copied,setCopied]=useState(false);
 const [failed,setFailed]=useState(false);
 const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 return <div className="mt-4 overflow-hidden rounded-xl border bg-muted/40">
 <div className="flex items-center justify-between gap-3 border-b px-4 py-2">
 <span className="text-xs text-muted-foreground">{t("docsGuide.terminal")}</span>
 <Button size="icon-sm" variant="ghost" aria-label={t(copied?"docsGuide.copied":"docsGuide.copy")} onClick={async()=>{
 try{if(!(await copyToClipboard(value)))throw new Error("copy failed");setCopied(true);setFailed(false);clearTimeout(timer.current);timer.current=setTimeout(()=>setCopied(false),2000);}
 catch{setFailed(true);}
 }}>{copied?<DIconCheck/>:<DIconCopy/>}</Button>
 </div>
 <pre className="overflow-x-auto p-4 text-xs leading-7"><code>{value}</code></pre>
 <span role="status" className={failed?"block px-4 pb-3 text-xs text-muted-foreground":"sr-only"}>{failed?t("docsGuide.copyFailed"):copied?t("docsGuide.copied"):""}</span>
 </div>;
}

export function Docs(){
 const t=useText();
 const [query,setQuery]=useState("");
 const shown=topics.filter(topic=>matches(t(topic.title)+" "+t(topic.text)+" "+(topic.command||""),query));
 return <div className="space-y-7">
 <section className="rounded-2xl border bg-primary/5 p-6 sm:p-8">
 <div className="flex flex-wrap items-center justify-between gap-6">
 <div className="max-w-xl"><span className="mb-3 inline-flex items-center gap-2 text-xs font-medium text-primary"><DIconRocket className="size-4"/>{t("docsGuide.badge")}</span>
 <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("docsGuide.title")}</h2>
 <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("docsGuide.intro")}</p>
 <Link href="https://surn.dev/docs" target="_blank" rel="noreferrer" className={cn(buttonVariants({variant:"outline",size:"sm"}),"mt-4")}>{t("docsGuide.fullDocs")}<DIconArrowRight className="size-3.5"/></Link>
 <p className="mt-2 text-xs text-muted-foreground">{t("docsGuide.fullDocsText")}</p></div>
 <SearchInput label={t("docsGuide.search")} value={query} onChange={setQuery}/>
 </div>
 </section>
 <div className="grid items-start gap-8 xl:grid-cols-[15rem_minmax(0,1fr)]">
 <nav aria-label={t("docsGuide.contents")} className="rounded-2xl border bg-card p-3 xl:sticky xl:top-6">
 <p className="px-3 pt-2 pb-3 text-xs font-medium text-muted-foreground">{t("docsGuide.contents")}</p>
 <div className="flex flex-wrap gap-1 xl:flex-col">
 {shown.map(topic=><a key={topic.id} href={`#docs-${topic.id}`} className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring">{t(topic.title)}</a>)}
 </div>
 </nav>
 <div className="min-w-0 space-y-5">
 {shown.length===0&&<div className="rounded-2xl border border-dashed p-8 text-center"><DIconSearch className="mx-auto mb-3 size-6 text-muted-foreground"/><p role="status" className="text-sm text-muted-foreground">{t("docsGuide.empty")}</p><Button className="mt-4" variant="outline" onClick={()=>setQuery("")}>{t("docsGuide.clear")}</Button></div>}
 {shown.map(topic=><section key={topic.id} id={`docs-${topic.id}`} aria-labelledby={`docs-title-${topic.id}`} className="scroll-mt-6 rounded-2xl border bg-card p-5 sm:p-7">
 <h2 id={`docs-title-${topic.id}`} className="text-lg font-semibold tracking-tight">{t(topic.title)}</h2>
 <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground"><RichText text={t(topic.text)}/></p>
 {topic.command&&<Command value={topic.command}/>}
 {topic.href&&<Link href={topic.href} className={cn(buttonVariants({variant:"link",size:"sm"}),"mt-3 px-0")}>{t("docsGuide.open")}<DIconArrowRight className="size-3.5"/></Link>}
 </section>)}
 </div>
 </div>
 </div>;
}
