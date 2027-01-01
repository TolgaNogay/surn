"use client";

import { ChoiceMenu } from "@/components/ui/choice-menu";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoadError } from "@/components/load-error";
import { control, Refresh } from "@/components/monitor-controls";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { SearchInput } from "@/components/search-input";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";

const sources = { app: "monitor.app", build: "monitor.build", server: "monitor.server", proxy: "monitor.proxy", system: "monitor.system" } as const;
type Source = keyof typeof sources;
const colors = { ERROR:"text-rose-300", WARN:"text-amber-300", INFO:"text-teal-300", DEBUG:"text-indigo-300" };
function severity(text: string): keyof typeof colors {
  const word = text.match(/\b(error|fatal|panic|failed|warn(?:ing)?|info|debug|trace)\b/i)?.[0].toLowerCase();
  if (!word || word==="info") return "INFO";
  if (word.startsWith("warn")) return "WARN";
  if (word==="debug" || word==="trace") return "DEBUG";
  return "ERROR";
}
function stamp(ms:number) {
  const date=new Date(ms);
  return new Date(ms-date.getTimezoneOffset()*60000).toISOString().slice(0,23).replace("T"," ");
}

export default function LogsPage() {
  const t=useText();
  const [source,setSource]=useState<Source>("app");
  const [project,setProject]=useState("");
  const [app,setApp]=useState("");
  const [from,setFrom]=useState("");
  const [until,setUntil]=useState("");
  const [level,setLevel]=useState("");
  const [query,setQuery]=useState("");
  const [seconds,setSeconds]=useState(5);
  const [paused,setPaused]=useState(false);
  const [follow,setFollow]=useState(true);
  const [full,setFull]=useState(false);
  const [notice,setNotice]=useState("");
  const box=useRef<HTMLDivElement>(null);
  const { data,error,reload }=useLoaded(useCallback(async()=>{
    const params=new URLSearchParams({source,project,app});
    if(from) params.set("from",String(Date.parse(from)));
    if(until) params.set("until",String(Date.parse(until)+59999));
    return {...await api.monitorLogs(params),source,project,app,from,until};
  },[source,project,app,from,until]),()=>paused?0:seconds*1000);
  const scoped=source==="app"||source==="build";
  const apps=data?.source===source ? data.apps : [];
  const projects=[...new Set(apps.map(a=>a.project))].sort();
  const choices=new Map(apps.filter(a=>!project||a.project===project).map(a=>[a.appId,a.project+" / "+a.environment+" / "+a.app]));
  const current=data?.source===source && data.project===project && data.app===app && data.from===from && data.until===until ? data : undefined;
  const rows=useMemo(()=>current?.rows.map(row=>({
    ...row, time:stamp(row.At), level:severity(row.Text),
  })).filter(row=>(!level||level===row.level)&&matches(row.Source+" "+row.Text,query))??[],[current,level,query]);

  useEffect(()=>{
    if (follow && box.current) box.current.scrollTop=box.current.scrollHeight;
  },[rows,follow]);
  useEffect(()=>{
    if(!full)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape")setFull(false)};
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[full]);

  function output(){
    return rows.map(r=>[r.time,r.level,r.Source,r.Text].join("  ")).join("\n");
  }
  async function copy(){
    try { if (!(await copyToClipboard(output()))) throw new Error("copy failed"); setNotice(t("twoFactor.copied")); }
    catch { setNotice(t("monitor.copyError")); }
    setTimeout(()=>setNotice(""),2000);
  }
  function download(){
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([output()],{type:"text/plain;charset=utf-8"}));
    link.download="surn-"+source+".log";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }

  return <div className={full?"fixed inset-0 z-50 flex flex-col overflow-auto bg-background p-4":"flex min-w-0 flex-1 flex-col"}>
    <PageHeader title={t("menu.logs")} above={t("menu.monitoring")} actions={<div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm text-muted-foreground">{"localhost"}</span>
      <Refresh seconds={seconds} setSeconds={setSeconds} paused={paused} toggle={()=>setPaused(!paused)} />
    </div>} />
    {!data && !error ? <PageSkeleton rows={2} /> : <section className="flex min-h-96 flex-1 flex-col rounded-2xl border border-b-2 bg-muted/50 p-1.5">
      <div className="flex flex-wrap items-center gap-2 px-2 py-2.5">
        <ChoiceMenu label={t("monitor.source")} value={source}
          options={Object.entries(sources).map(([key, label]) => [key, t(label)])}
          onChange={v => { setSource(v as Source); setProject(""); setApp(""); }} />
        {scoped && <>
          <ChoiceMenu label={t("monitor.allProjects")} value={project}
            options={[["", t("monitor.allProjects")], ...projects.map((name): [string,string] => [name,name])]}
            onChange={v => { setProject(v); setApp(""); }} />
          <ChoiceMenu label={t("monitor.allApps")} value={app} className="sm:max-w-sm"
            options={[["", t("monitor.allApps")], ...[...choices].map(([id,name]): [string,string] => [String(id),name])]}
            onChange={setApp} />
        </>}
        <ChoiceMenu label={t("monitor.level")} value={level}
          options={[["", t("monitor.level")], ...Object.keys(colors).map((l): [string,string] => [l,l])]}
          onChange={setLevel} />
        <div className="ml-auto w-full sm:w-60"><SearchInput label={t("search.label")} value={query} onChange={setQuery} /></div>
      </div>
      <div className="flex flex-wrap items-center gap-3 px-2 pb-3">
        {([["from",from,setFrom],["until",until,setUntil]] as const).map(([key,value,change])=>
          <label key={key} className="flex max-w-full flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {t(key==="from"?"monitor.from":"monitor.until")}
            <input type="datetime-local" className={control+" text-foreground"} value={value} onChange={e=>change(e.target.value)} />
          </label>)}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" role="switch" checked={follow} onChange={e=>setFollow(e.target.checked)} className="peer sr-only" />
          <span className="flex h-5 w-9 rounded-full bg-muted-foreground/40 p-0.5 peer-checked:bg-primary peer-focus-visible:ring-2 peer-checked:*:translate-x-4">
            <span className="size-4 rounded-full bg-white shadow-sm transition-transform" />
          </span>
          {t("monitor.follow")}
        </label>
      </div>
      {source==="build" && <p className="px-3 pb-2 text-xs text-muted-foreground">{t("monitor.buildTime")}</p>}
      {current?.partial && <p className="px-3 pb-2 text-xs text-amber-700 dark:text-amber-300">{t("monitor.partial")}</p>}
      {error && <LoadError problem={error} onRetry={reload} />}
      <div ref={box} role="region" tabIndex={0} aria-label={t("menu.logs")}
        className="min-h-64 flex-1 basis-0 overflow-auto rounded-xl bg-[#10191b] px-3 py-3 font-mono text-xs leading-6 text-slate-100 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onScroll={e=>{const el=e.currentTarget;if(follow&&el.scrollHeight-el.scrollTop-el.clientHeight>40)setFollow(false)}}>
        {!rows.length && <p className="p-4 text-center text-slate-400">{t(current||error?"monitor.empty":"loading")}</p>}
        {rows.map((row,i)=><div key={i} className="flex gap-3 hover:bg-white/5">
          <span className="w-9 shrink-0 text-right text-slate-500 select-none">{i+1}</span>
          <div className="min-w-0 flex-1 break-words whitespace-pre-wrap">
            <time className="mr-3 text-slate-400">{row.time}</time>
            <span className={"mr-3 "+colors[row.level]}>{row.level}</span>
            <span className="mr-3 text-sky-300">{row.Source}</span>{row.Text}
          </div>
        </div>)}
      </div>
      <footer className="flex flex-wrap items-center gap-2 px-2 pt-2 pb-1">
        <span className="mr-auto text-xs text-muted-foreground" role="status">{notice||rows.length}</span>
        <Button variant="outline" disabled={!rows.length} onClick={copy}>{t("twoFactor.copy")}</Button>
        <Button variant="outline" disabled={!rows.length} onClick={download}>{t("twoFactor.download")}</Button>
        <Button variant="outline" onClick={()=>setFull(!full)}>{t(full?"monitor.exit":"monitor.full")}</Button>
      </footer>
    </section>}
  </div>;
}
