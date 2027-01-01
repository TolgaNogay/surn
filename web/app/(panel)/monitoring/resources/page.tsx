"use client";

import { ChoiceMenu } from "@/components/ui/choice-menu";

import { useCallback, useState } from "react";
import { LoadError } from "@/components/load-error";
import { Refresh } from "@/components/monitor-controls";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { SearchInput } from "@/components/search-input";
import { Table } from "@/components/table";
import { api, type Sample } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";

function bytes(n: number) {
  if (n < 0) return "—";
  const i = Math.min(4, Math.floor(Math.log2(Math.max(1,n)) / 10));
  return (n / 1024 ** i).toFixed(i ? 1 : 0) + " " + ["B","KiB","MiB","GiB","TiB"][i];
}
const rate = (n: number) => n < 0 ? "—" : bytes(n) + "/s";
const pct = (n: number) => n < 0 ? "—" : n.toFixed(1) + "%";

function Chart({ title, series, points, span }: {
  title: string; series: [keyof Sample, string][]; points: Sample[]; span: number;
}) {
  const { language } = useLanguage();
  const [hover, setHover] = useState<number>();
  const end = points.at(-1)?.At ?? 0;
  const start = end - span;
  const x = (p: Sample) => (p.At-start)/span*360;
  const format = series[0][0] === "CPU" ? pct : rate;
  const peak = format === pct ? 100 : Math.max(1,...points.flatMap(p => series.map(([key]) => p[key])));
  const y = (n:number) => 112 - Math.min(1,n/peak)*105;
  const stamp = (at:number) => new Date(at*1000).toLocaleString(language, {
    ...(span > 86400 ? {month:"short",day:"numeric"} as const : {}),hour:"2-digit",minute:"2-digit",hour12:false
  });
  const active = hover === undefined ? points.at(-1) : points.reduce((best,p) =>
    Math.abs(x(p)-hover)<Math.abs(x(best)-hover) ? p : best,points[0]);
  return <section className="min-w-0 rounded-xl border border-b-2 bg-card p-4">
    <div className="flex flex-wrap items-baseline justify-between gap-1">
      <h2 className="text-sm font-semibold">{title}</h2>
      <span className="text-xs text-muted-foreground">{active && stamp(active.At)}</span>
    </div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
      {series.map(([key,label],i) => <span key={key} className="flex items-center gap-1.5">
        <span className={i ? "size-2 rounded-full bg-indigo-400" : "size-2 rounded-full bg-teal-500"} />
        {label} <b>{active ? format(active[key]) : "—"}</b>
      </span>)}
    </div>
    <svg role="img" aria-label={title} viewBox="0 0 360 120" preserveAspectRatio="none" className="mt-3 h-32 w-full cursor-crosshair"
      onPointerLeave={() => setHover(undefined)} onPointerMove={e => {
        const box = e.currentTarget.getBoundingClientRect();
        setHover((e.clientX-box.left)*360/box.width);
      }}>
      {[7,42,77,112].map(h => <path key={h} d={`M0 ${h} H360`} className="stroke-border" strokeDasharray="4 4" />)}
      {active && <path d={`M${x(active)} 0V115`} className="stroke-muted-foreground/40" />}
      {series.map(([key],i) => {
        const path = points.map((p,j) => {
          if (p[key]<0) return "";
          const prev = points[j-1];
          return (prev && prev[key]>=0 && p.At-prev.At<=Math.max(25,span/100) ? "L" : "M")+x(p)+" "+y(p[key]);
        }).join(" ");
        return <g key={key} className={i ? "text-indigo-400" : "text-teal-500"}>
          <path d={path} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {active && active[key]>=0 && <circle cx={x(active)} cy={y(active[key])} r="3" fill="currentColor" />}
        </g>;
      })}
    </svg>
    <div className="flex justify-between text-xs text-muted-foreground"><span>{end ? stamp(start) : "—"}</span><span>{format(peak)}</span><span>{end ? stamp(end) : "—"}</span></div>
  </section>;
}

export default function ResourcesPage() {
  const t=useText();
  const {language}=useLanguage();
  const [span,setSpan]=useState(900);
  const [seconds,setSeconds]=useState(10);
  const [paused,setPaused]=useState(false);
  const [query,setQuery]=useState("");
  const {data,error,reload}=useLoaded(useCallback(()=>api.resources(span),[span]),snapshot=>paused ? 0 : snapshot.current.At && snapshot.containers ? seconds*1000 : 1500);
  const s=data?.current;
  const containers=data?.containers ?? [];
  const visible=containers.filter(c=>matches(c.Name+" "+(data?.labels[c.Name]??""),query))
    .sort((a,b)=>parseFloat(b.CPUPerc)-parseFloat(a.CPUPerc));
  const units = new Intl.NumberFormat(language,{style:"unit",unit:"day",unitDisplay:"short"});
  return <>
    <PageHeader above={t("menu.monitoring")} title={t("menu.usage")} actions={<div className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-sm text-muted-foreground">{"localhost"}</span>
      <ChoiceMenu label={t("monitor.span")} value={String(span)} onChange={v => setSpan(Number(v))}
        options={[900,3600,21600,86400,604800].map(n => [
          String(n), new Intl.NumberFormat(language, { style:"unit", unit:n<3600?"minute":n<=86400?"hour":"day", unitDisplay:"short" })
            .format(n/(n<3600?60:n<=86400?3600:86400))
        ])} />
      <Refresh seconds={seconds} setSeconds={setSeconds} paused={paused} toggle={()=>setPaused(!paused)} />
    </div>} />
    {error && <LoadError problem={error} onRetry={reload} />}
    {!error && !data && <PageSkeleton rows={4} />}
    {!error && data && !s?.At && <p role="status">{t("loading")}</p>}
    {data && s && s.At>0 && <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        {([
          ["cpu", "CPU",pct(s.CPU),new Date(s.At*1000).toLocaleTimeString(language)],
          ["ram", "RAM",pct(s.RAM),s.Capacity ? bytes(s.Memory)+" / "+bytes(s.Capacity) : "—"],
          ["disk", t("monitor.disk"),pct(s.Disk),s.Total ? bytes(s.Used)+" / "+bytes(s.Total) : "—"],
          ["network", t("monitor.network"),"↓ "+rate(s.Rx),"↑ "+rate(s.Tx)],
          ["containers", t("terminal.containers"),data.docker ? containers.length : "—","Docker"],
          ["uptime", t("monitor.uptime"),s.Uptime ? units.format(Math.floor(s.Uptime/86400)) : "—",new Date(s.Uptime*1000).toISOString().slice(11,19)],
        ] as [string, string, string | number, string][]).map(([id,label,value,hint])=><section id={id} key={id} className="min-w-0 scroll-mt-20 rounded-xl border border-b-2 bg-card p-4">
          <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>
          <p className="my-2 text-xl font-semibold tracking-tight tabular-nums">{value}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </section>)}
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        <Chart title={t("monitor.usage")} points={data.history} span={span} series={[["CPU","CPU"],["RAM","RAM"]]} />
        <Chart title={t("monitor.network")} points={data.history} span={span} series={[["Rx",t("monitor.incoming")],["Tx",t("monitor.outgoing")]]} />
        <Chart title={t("monitor.disk")} points={data.history} span={span} series={[["Read",t("monitor.read")],["Write",t("monitor.write")]]} />
      </div>
      <p className="text-xs text-muted-foreground">{t("monitor.history")}</p>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{t("terminal.containers")}</h2>
          <SearchInput label={t("search.label")} value={query} onChange={setQuery} />
        </div>
        <Table headings={[t("monitor.app"),"CPU","RAM",t("monitor.network")+" (↓ / ↑)",t("monitor.disk")+" (R / W)",t("monitor.status")]}>
          {visible.map(c=><tr key={c.Name} className="whitespace-nowrap *:px-4 *:py-3">
            <td className="font-medium">{data.labels[c.Name] || c.Name}</td>
            <td>{c.CPUPerc}</td><td>{c.MemUsage}</td><td>{c.NetIO}</td><td>{c.BlockIO}</td>
            <td><span className="mr-2 inline-block size-2 rounded-full bg-emerald-500" />{t("monitor.running")}</td>
          </tr>)}
          {!visible.length && <tr><td colSpan={6} className="p-5 text-sm text-muted-foreground">{t(!data.containers?"loading":data.docker?"monitor.empty":"error.docker_unavailable")}</td></tr>}
        </Table>
      </section>
    </div>}
  </>;
}
