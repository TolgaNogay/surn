"use client";

import { AnalyticsIcon, type AnalyticsKind } from "@/components/analytics-icon";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { LoadError } from "@/components/load-error";
import { Refresh } from "@/components/monitor-controls";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { TrafficMap } from "@/components/traffic-map";
import { Button } from "@/components/ui/button";
import { api, type AnalyticsPoint, type AnalyticsStat } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { useCallback, useState } from "react";

const spans = [900, 3600, 21600, 86400, 604800];

function bytes(value: number) {
  if (!value) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function LineChart({ points, label }: { points: AnalyticsPoint[]; label: string }) {
  const max = Math.max(1, ...points.map(point => point.requests));
  const path = points.map((point, index) => {
    const x = index / Math.max(1, points.length - 1) * 360;
    const y = 112 - point.requests / max * 100;
    return `${index ? "L" : "M"}${x} ${y}`;
  }).join(" ");
  return <svg role="img" aria-label={label} viewBox="0 0 360 120" preserveAspectRatio="none" className="h-56 w-full">
    {[12, 45, 78, 112].map(y => <path key={y} d={`M0 ${y}H360`} className="stroke-border" strokeDasharray="4 4" />)}
    <path d={`${path} L360 112 L0 112 Z`} className="fill-primary/10" />
    <path d={path} className="stroke-primary" fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" />
  </svg>;
}

function StatList({ kind, title, rows, empty }: { kind: AnalyticsKind; title: string; rows: AnalyticsStat[]; empty: string }) {
  const peak = Math.max(1, ...rows.map(row => row.requests));
  return <section className="min-w-0 rounded-xl border border-b-2 bg-card p-4">
    <h2 className="mb-4 text-sm font-semibold">{title}</h2>
    <div className="space-y-3">
      {rows.length ? rows.map(row => <div key={row.name} className="space-y-2 text-sm">
        <div className="flex items-center gap-3">
          <AnalyticsIcon kind={kind} name={row.name} />
          <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
          <span className="shrink-0 tabular-nums text-muted-foreground">{row.requests.toLocaleString()} · {bytes(row.bytes)}</span>
        </div>
        <div className="ml-10 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(3, row.requests / peak * 100)}%` }} /></div>
      </div>) : <p className="text-sm text-muted-foreground">{empty}</p>}
    </div>
  </section>;
}

function flag(name: string) {
  return ({ Türkiye: "🇹🇷", Singapore: "🇸🇬", "United States": "🇺🇸", India: "🇮🇳", Germany: "🇩🇪" } as Record<string, string>)[name] ?? "🌐";
}

const demoStats = {
  locations: [{ name: "Türkiye", requests: 39960, bytes: 677590000 }, { name: "Singapore", requests: 71280, bytes: 48260000 }, { name: "United States", requests: 8630, bytes: 214160000 }, { name: "India", requests: 3940, bytes: 10130000 }, { name: "Germany", requests: 1790, bytes: 36010000 }],
  cities: [{ name: "İstanbul", requests: 28100, bytes: 440000000 }, { name: "Singapore", requests: 71280, bytes: 48260000 }, { name: "New York", requests: 8630, bytes: 214160000 }],
  devices: [{ name: "Desktop", requests: 92200, bytes: 435630000 }, { name: "Mobile", requests: 20080, bytes: 361360000 }, { name: "Tablet", requests: 5050, bytes: 131400000 }],
  httpVersions: [{ name: "HTTP/1.1", requests: 79610, bytes: 91090000 }, { name: "HTTP/2.0", requests: 56330, bytes: 1090000000 }, { name: "HTTP/3.0", requests: 70, bytes: 3650000 }],
  referrers: [{ name: "surn.dev", requests: 8490, bytes: 283700000 }, { name: "google.com", requests: 968, bytes: 18870000 }, { name: "Direct", requests: 515, bytes: 5580000 }],
  browsers: [{ name: "Chrome", requests: 92200, bytes: 435630000 }, { name: "Webview", requests: 20080, bytes: 361360000 }, { name: "Safari", requests: 5050, bytes: 131400000 }, { name: "Firefox", requests: 3410, bytes: 71400000 }],
  operatingSystems: [{ name: "Windows", requests: 77770, bytes: 187930000 }, { name: "Android", requests: 27780, bytes: 437500000 }, { name: "iOS", requests: 8060, bytes: 192750000 }, { name: "macOS", requests: 7470, bytes: 182820000 }],
  bots: [{ name: "Googlebot", requests: 608, bytes: 23260000 }, { name: "misc crawler", requests: 1560, bytes: 34250000 }, { name: "GPTBot", requests: 135, bytes: 10440000 }],
  ips: [{ name: "154.26.136.192", requests: 69840, bytes: 27520000 }, { name: "106.51.181.44", requests: 1760, bytes: 891990 }, { name: "103.204.161.59", requests: 1560, bytes: 717250 }],
};

export default function AnalyticsPage() {
  const t = useText();
  const { language } = useLanguage();
  const [span, setSpan] = useState(86400);
  const [seconds, setSeconds] = useState(10);
  const [paused, setPaused] = useState(false);
  const [locationMode, setLocationMode] = useState<"countries" | "cities">("countries");
  const { data, error, reload } = useLoaded(useCallback(() => api.analytics(span), [span]), () => paused ? 0 : seconds * 1000);
  const demo = data?.requests === 0;
  const rows = <K extends keyof typeof demoStats>(key: K, actual: AnalyticsStat[]) => actual.length ? actual : demo ? demoStats[key] : [];
  const locations = rows(locationMode === "countries" ? "locations" : "cities", locationMode === "countries" ? data?.locations ?? [] : data?.cities ?? []);
  const maxLocationRequests = Math.max(1, ...locations.map(row => row.requests));
  const cards = data ? [
    [t("analytics.requests"), data.requests.toLocaleString(language), t("analytics.total")],
    [t("analytics.visitors"), data.uniqueVisitors.toLocaleString(language), t("analytics.estimated")],
    [t("analytics.bandwidth"), bytes(data.bandwidth), t("analytics.total")],
    [t("analytics.errors"), `${data.errorRate.toFixed(2)}%`, t("analytics.errorRate")],
    [t("analytics.p95"), `${data.p95Latency.toFixed(1)} ms`, t("analytics.latency")],
  ] : [];
  return <>
    <PageHeader above={t("menu.monitoring")} title={t("menu.analytics")} below={t("analytics.description")} actions={<div className="flex flex-wrap gap-2">
      <ChoiceMenu label={t("analytics.range")} value={String(span)} onChange={value => setSpan(Number(value))}
        options={spans.map(value => [String(value), new Intl.NumberFormat(language, { style: "unit", unit: value < 3600 ? "minute" : value <= 86400 ? "hour" : "day", unitDisplay: "short" }).format(value / (value < 3600 ? 60 : value <= 86400 ? 3600 : 86400))])} />
      <Refresh seconds={seconds} setSeconds={setSeconds} paused={paused} toggle={() => setPaused(!paused)} />
    </div>} />
    {error && <LoadError problem={error} onRetry={reload} />}
    {!error && !data && <PageSkeleton rows={5} />}
    {data && <div className="space-y-5">
      {data.partial && <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">{t("analytics.partial")}</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-5">
        {cards.map(([label, value, hint]) => <section key={label} className="min-w-0 rounded-xl border border-b-2 bg-card p-4">
          <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>
          <p className="my-2 text-xl font-semibold tracking-tight tabular-nums">{value}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </section>)}
      </div>
      <section className="rounded-xl border border-b-2 bg-card p-4">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">{t("analytics.requestsOverTime")}</h2>
          <span className="text-xs text-muted-foreground">{new Date(data.from * 1000).toLocaleString(language)}{" — "}{new Date(data.until * 1000).toLocaleString(language)}</span>
        </div>
        <LineChart points={data.series} label={t("analytics.requests")} />
      </section>
      <section className="rounded-xl border border-b-2 bg-card p-4">
        <h2 className="mb-4 text-sm font-semibold">{t("analytics.statusCodes")}</h2>
        <div className="flex h-4 overflow-hidden rounded-full bg-muted">
          {data.statuses.map(status => <div key={status.name} title={`${status.name}: ${status.requests}`} className={status.name.startsWith("2") ? "bg-blue-500" : status.name.startsWith("3") ? "bg-amber-500" : status.name.startsWith("4") ? "bg-pink-500" : "bg-purple-500"} style={{ width: `${Math.max(1, status.requests / Math.max(1, data.requests) * 100)}%` }} />)}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
          {data.statuses.map(status => <span key={status.name}><b className="text-foreground">{status.name}</b> {status.requests.toLocaleString(language)}</span>)}
        </div>
      </section>
      <section className="overflow-hidden rounded-xl border border-b-2 bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <h2 className="text-base font-semibold">{t("analytics.locations")}</h2>
          <div className="flex gap-1 rounded-lg bg-muted p-1">
            <Button size="sm" variant={locationMode === "countries" ? "secondary" : "ghost"} onClick={() => setLocationMode("countries")}>{t("analytics.topLocations")}</Button>
            <Button size="sm" variant={locationMode === "cities" ? "secondary" : "ghost"} onClick={() => setLocationMode("cities")}>{t("analytics.topCities")}</Button>
          </div>
        </div>
        <div className="grid gap-5 p-4 xl:grid-cols-[1.05fr_1fr]">
          <TrafficMap paused={paused} intervalMs={seconds * 1000} demo demoLabel={t("analytics.demo")} title={t("analytics.locations")} compact />
          <div className="space-y-4 py-2">
            {locations.map(row => <div key={row.name} className="space-y-2">
              <div className="flex items-center gap-3 text-sm">
                <span className="text-xl" aria-hidden="true">{locationMode === "countries" ? flag(row.name) : "📍"}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{row.name}</span>
                <span className="tabular-nums text-muted-foreground">{row.requests.toLocaleString(language)} · {bytes(row.bytes)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, row.requests / maxLocationRequests * 100)}%` }} /></div>
            </div>)}
            {!locations.length && <p className="text-sm text-muted-foreground">{t("analytics.empty")}</p>}
          </div>
        </div>
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <StatList kind="device" title={t("analytics.devices")} rows={rows("devices", data.devices)} empty={t("analytics.empty")} />
        <StatList kind="http" title={t("analytics.httpVersions")} rows={rows("httpVersions", data.httpVersions)} empty={t("analytics.empty")} />
        <StatList kind="referrer" title={t("analytics.referrers")} rows={rows("referrers", data.referrers)} empty={t("analytics.empty")} />
        <StatList kind="browser" title={t("analytics.browsers")} rows={rows("browsers", data.browsers)} empty={t("analytics.empty")} />
        <StatList kind="os" title={t("analytics.operatingSystems")} rows={rows("operatingSystems", data.operatingSystems)} empty={t("analytics.empty")} />
        <StatList kind="bot" title={t("analytics.bots")} rows={rows("bots", data.bots)} empty={t("analytics.empty")} />
        <StatList kind="host" title={t("analytics.topHosts")} rows={data.hosts} empty={t("analytics.empty")} />
        <StatList kind="application" title={t("analytics.topApplications")} rows={data.applications} empty={t("analytics.empty")} />
        <StatList kind="ip" title={t("analytics.topIPs")} rows={rows("ips", data.ips)} empty={t("analytics.empty")} />
        <StatList kind="cache" title={t("analytics.cacheStatuses")} rows={data.cacheStatuses} empty={t("analytics.noCacheData")} />
      </div>
    </div>}
  </>;
}
