"use client";

import { DIconArrowDownLeft, DIconArrowUpRight, DIconGlobe, DIconRefreshCw } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { SearchInput } from "@/components/search-input";
import { Table } from "@/components/table";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, type TrafficPeer } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";

const W = 1000;
const H = 500;

function project(lat: number, lon: number): [number, number] {
  const x = ((lon + 180) / 360) * W;
  const y = ((90 - lat) / 180) * H;
  return [x, y];
}

// Equirectangular continent outlines (lon/lat mapped cleanly to 1000x500).
const CONTINENTS = [
  // North America + Central America
  "M 55 72 L 125 60 L 210 52 L 265 65 L 285 95 L 308 112 L 278 145 L 258 175 L 240 198 L 222 212 L 212 225 L 228 242 L 208 245 L 185 225 L 160 198 L 135 162 L 108 135 L 75 112 L 45 96 Z",
  // Greenland
  "M 325 32 L 405 26 L 420 55 L 385 88 L 348 92 L 328 66 Z",
  // South America
  "M 235 252 L 272 248 L 315 272 L 348 302 L 342 338 L 312 378 L 282 424 L 264 452 L 252 442 L 258 402 L 245 362 L 232 325 L 222 285 Z",
  // Europe (mainland)
  "M 455 135 L 478 112 L 502 88 L 535 76 L 568 82 L 585 102 L 575 128 L 552 142 L 532 148 L 512 142 L 495 152 L 472 152 L 458 146 Z",
  // UK & Ireland
  "M 466 105 L 480 96 L 484 114 L 468 118 Z",
  // Africa
  "M 458 162 L 505 156 L 555 162 L 588 188 L 614 218 L 605 258 L 586 298 L 568 338 L 542 356 L 522 338 L 512 296 L 495 268 L 464 252 L 448 222 L 445 188 Z",
  // Madagascar
  "M 606 312 L 618 306 L 620 335 L 605 338 Z",
  // Asia
  "M 575 72 L 660 58 L 765 56 L 865 68 L 932 86 L 912 115 L 872 135 L 848 165 L 825 192 L 795 212 L 765 232 L 742 222 L 718 242 L 695 224 L 668 212 L 635 198 L 605 186 L 585 162 L 575 128 Z",
  // Japan
  "M 868 134 L 882 126 L 886 152 L 870 162 Z",
  // Indonesia / Maritime SEA
  "M 768 246 L 810 248 L 845 262 L 812 272 L 772 262 Z",
  // Australia
  "M 808 298 L 858 294 L 898 316 L 905 352 L 880 378 L 836 376 L 804 352 L 796 324 Z",
  // New Zealand
  "M 934 368 L 948 358 L 952 384 L 936 392 Z",
];

function arcPath(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const lift = Math.min(90, dist * 0.28);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${(my - lift).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function directionColor(dir: TrafficPeer["direction"]) {
  if (dir === "inbound") return "#10b981";
  if (dir === "both") return "#f59e0b";
  return "#6366f1";
}

const demoOrigin = { ip: "demo-origin", known: true, country: "Türkiye", countryCode: "TR", city: "İstanbul", isp: "Demo", lat: 41.0082, lon: 28.9784 };
const demoPeers: TrafficPeer[] = [
  { ip: "demo-1", scope: "public", direction: "inbound", connections: 18, ports: [443], country: "Germany", countryCode: "DE", city: "Frankfurt", lat: 50.1109, lon: 8.6821, geoKnown: true },
  { ip: "demo-2", scope: "public", direction: "inbound", connections: 12, ports: [443], country: "United States", countryCode: "US", city: "New York", lat: 40.7128, lon: -74.006, geoKnown: true },
  { ip: "demo-3", scope: "public", direction: "outbound", connections: 8, ports: [443], country: "Japan", countryCode: "JP", city: "Tokyo", lat: 35.6762, lon: 139.6503, geoKnown: true },
  { ip: "demo-4", scope: "public", direction: "inbound", connections: 7, ports: [443], country: "Brazil", countryCode: "BR", city: "São Paulo", lat: -23.5505, lon: -46.6333, geoKnown: true },
];

export function TrafficMap({ paused, intervalMs, demo = false, title, demoLabel, compact = false }: { paused: boolean; intervalMs: number; demo?: boolean; title?: string; demoLabel?: string; compact?: boolean }) {
  const t = useText();
  const [filter, setFilter] = useState<"all" | "inbound" | "outbound" | "local">("all");
  const [query, setQuery] = useState("");
  const [activeIP, setActiveIP] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { data, reload } = useLoaded(
    useCallback(() => api.monitorTraffic(), []),
    () => (paused ? 0 : Math.max(5000, intervalMs)),
  );

  async function refreshNow() {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }

  const peers = data?.peers?.length ? data.peers : demo ? demoPeers : [];
  const showingDemo = demo && !data?.peers?.length;
  const filtered = peers.filter((peer) => {
    if (filter === "inbound" && peer.direction !== "inbound" && peer.direction !== "both") return false;
    if (filter === "outbound" && peer.direction !== "outbound" && peer.direction !== "both") return false;
    if (filter === "local" && peer.scope !== "local") return false;
    return matches(`${peer.ip} ${peer.country ?? ""} ${peer.city ?? ""} ${peer.isp ?? ""} ${peer.ports.join(" ")}`, query);
  });
  const visibleRows = filtered.slice(0, 15);

  const geoPeers = filtered.filter((p) => p.geoKnown && p.lat !== undefined && p.lon !== undefined);
  const origin = data?.origin?.known ? data.origin : demo ? demoOrigin : data?.origin;
  const [ox, oy] = origin?.known ? project(origin.lat, origin.lon) : project(41.0, 29.0);
  const selected = filtered.find((p) => p.ip === activeIP) ?? geoPeers[0] ?? null;

  return (
    <section className={compact ? "rounded-xl bg-background/40 p-2" : "space-y-4 rounded-xl border border-b-2 bg-card p-4"}>
      {!compact && <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <DIconGlobe className="size-4 text-primary" />
            {title ?? t("traffic.title")}
            {showingDemo && demoLabel && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">{demoLabel}</span>}
          </h2>
          <p className="text-xs text-muted-foreground">
            {origin?.known
              ? t("traffic.originKnown", {
                  city: origin.city || origin.country || origin.ip,
                  country: origin.countryCode || "",
                  ip: origin.ip,
                })
              : t("traffic.originLocal")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChoiceMenu
            label={t("traffic.filter")}
            value={filter}
            options={[
              ["all", t("traffic.filterAll")],
              ["inbound", t("traffic.inbound")],
              ["outbound", t("traffic.outbound")],
              ["local", t("traffic.local")],
            ]}
            onChange={(v) => setFilter(v as typeof filter)}
          />
          <Button type="button" variant="outline" size="sm" disabled={refreshing} onClick={() => void refreshNow()}>
            <DIconRefreshCw className={refreshing ? "animate-spin" : ""} />
            {t("resource.reload")}
          </Button>
        </div>
      </div>}

      {!compact && <div className="grid grid-cols-3 gap-3 text-xs">
        <div className="rounded-lg border bg-background/70 px-3 py-2">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full bg-emerald-500" />
            {t("traffic.inbound")}
          </span>
          <p className="mt-1 text-base font-semibold tabular-nums">{data?.inboundCount ?? (demo ? 37 : 0)}</p>
        </div>
        <div className="rounded-lg border bg-background/70 px-3 py-2">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full bg-indigo-500" />
            {t("traffic.outbound")}
          </span>
          <p className="mt-1 text-base font-semibold tabular-nums">{data?.outboundCount ?? (demo ? 8 : 0)}</p>
        </div>
        <div className="rounded-lg border bg-background/70 px-3 py-2">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="size-2 rounded-full bg-amber-500" />
            {t("traffic.local")}
          </span>
          <p className="mt-1 text-base font-semibold tabular-nums">{data?.localCount ?? 0}</p>
        </div>
      </div>}

      <div className="relative overflow-hidden rounded-xl border bg-muted/25">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("traffic.title")} className="block h-auto max-h-96 w-full">
          {/* Latitude & longitude grid */}
          {[125, 250, 375].map((y) => (
            <line key={`lat-${y}`} x1={0} y1={y} x2={W} y2={y} className="stroke-border/40" strokeDasharray="4 4" />
          ))}
          {[200, 400, 600, 800].map((x) => (
            <line key={`lon-${x}`} x1={x} y1={0} x2={x} y2={H} className="stroke-border/40" strokeDasharray="4 4" />
          ))}

          {/* Continents */}
          <g>
          <g className="fill-muted-foreground/18 stroke-border/60" strokeWidth="1">
            {CONTINENTS.map((d, idx) => (
              <path key={idx} d={d} />
            ))}
          </g>

          {/* Animated directional connection arcs */}
          {geoPeers.map((peer) => {
            const [px, py] = project(peer.lat!, peer.lon!);
            const isSelected = selected?.ip === peer.ip;
            const color = directionColor(peer.direction);
            const path = peer.direction === "inbound" ? arcPath(px, py, ox, oy) : arcPath(ox, oy, px, py);
            return (
              <g key={`arc-${peer.ip}`}>
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeOpacity={isSelected ? 0.95 : 0.45}
                  strokeWidth={isSelected ? 2.4 : 1.4}
                  strokeDasharray="6 4"
                >
                  <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1.4s" repeatCount="indefinite" />
                </path>
                <circle
                  cx={px}
                  cy={py}
                  r={isSelected ? 6 : 4}
                  fill={color}
                  className="cursor-pointer stroke-background"
                  strokeWidth="1.5"
                  onMouseEnter={() => setActiveIP(peer.ip)}
                  onClick={() => setActiveIP(peer.ip)}
                />
              </g>
            );
          })}

          {/* Origin server marker */}
          <g>
            <circle cx={ox} cy={oy} r="10" className="fill-primary/20" />
            <circle cx={ox} cy={oy} r="4.5" className="fill-primary stroke-background" strokeWidth="1.8" />
          </g>
          </g>
        </svg>

        {selected && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-background/85 px-3.5 py-2 text-xs backdrop-blur-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-block size-2 rounded-full"
                style={{ backgroundColor: directionColor(selected.direction) }}
              />
              <span className="font-mono font-semibold">{selected.ip}</span>
              {(selected.city || selected.country) && (
                <span className="text-muted-foreground">
                  {[selected.city, selected.country].filter(Boolean).join(", ")}
                </span>
              )}
              {selected.isp && <span className="text-muted-foreground">{`· ${selected.isp}`}</span>}
            </div>
            <div className="flex items-center gap-3 text-muted-foreground tabular-nums">
              {selected.ports.length > 0 && <span className="font-mono">{`:${selected.ports.join(", :")}`}</span>}
              <span>{t("traffic.connCount", { count: selected.connections })}</span>
            </div>
          </div>
        )}
      </div>

      {!compact && <div className="space-y-3">
        <SearchInput label={t("traffic.search")} value={query} onChange={setQuery} />
        <Table
          headings={[
            t("traffic.colIp"),
            t("traffic.colLocation"),
            t("traffic.colDirection"),
            t("traffic.colPorts"),
            t("traffic.colCount"),
          ]}
        >
          {visibleRows.map((peer) => (
            <tr
              key={peer.ip}
              onMouseEnter={() => setActiveIP(peer.ip)}
              onClick={() => setActiveIP(peer.ip)}
              className={`cursor-pointer whitespace-nowrap *:px-4 *:py-2.5 ${activeIP === peer.ip ? "bg-muted/50" : "hover:bg-muted/30"}`}
            >
              <td className="font-mono text-xs font-medium">{peer.ip}</td>
              <td className="text-xs text-muted-foreground">
                {peer.geoKnown
                  ? [peer.city, peer.country, peer.isp].filter(Boolean).join(" · ")
                  : peer.scope === "local"
                    ? t("traffic.localLabel")
                    : "—"}
              </td>
              <td className="text-xs">
                <span className="inline-flex items-center gap-1.5">
                  {peer.direction === "inbound" ? (
                    <DIconArrowDownLeft className="size-3.5 text-emerald-500" />
                  ) : (
                    <DIconArrowUpRight className="size-3.5 text-indigo-500" />
                  )}
                  {peer.direction === "inbound"
                    ? t("traffic.inbound")
                    : peer.direction === "both"
                      ? t("traffic.both")
                      : t("traffic.outbound")}
                </span>
              </td>
              <td className="font-mono text-xs text-muted-foreground">{peer.ports.length > 0 ? peer.ports.join(", ") : "—"}</td>
              <td className="text-xs font-medium tabular-nums">{peer.connections}</td>
            </tr>
          ))}
          {filtered.length === 0 && (
            <tr>
              <td colSpan={5} className="p-5 text-center text-sm text-muted-foreground">
                {t("traffic.empty")}
              </td>
            </tr>
          )}
        </Table>
      </div>}
    </section>
  );
}
