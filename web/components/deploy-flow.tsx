"use client";

import { DIconCheck, DIconGitCommit, DIconPackage, type Icon } from "@dokedu/icons/react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useText } from "@/lib/language";

const logs = ["flow.log.build", "flow.log.health", "flow.log.traffic"] as const;
const sites = [
  { host: "blog.site.com", Sketch: Blog },
  { host: "shop.site.com", Sketch: Shop },
  { host: "stats.site.com", Sketch: Report },
];

// One deploy: the command is typed, each log line arrives, the site goes live.
const LIVE = logs.length + 1;
const durations = [1800, ...logs.map(() => 900), 3600];

// Also false on phones, where the picture is hidden.
const query = "(min-width: 48rem) and (prefers-reduced-motion: no-preference)";

function subscribe(notify: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

/** Decorative animation of what Surn does, shown beside the auth forms. */
export function DeployFlow() {
  const t = useText();
  const animated = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
  const [tick, setTick] = useState(0);
  const round = Math.floor(tick / durations.length);
  const phase = animated ? tick % durations.length : LIVE;

  useEffect(() => {
    if (!animated) return;
    const timer = setTimeout(() => setTick(tick + 1), durations[phase]);
    return () => clearTimeout(timer);
  }, [animated, tick, phase]);

  const { host, Sketch } = sites[round % sites.length];
  const live = phase === LIVE;
  return (
    <div className="w-full max-w-md">
      <Step icon={DIconGitCommit} title={t("flow.push")} active={phase === 0} done={phase > 0}>
        <div className="rounded-lg bg-teal-950 px-3.5 py-2.5 font-mono text-[13px] leading-6 text-teal-100">
          <p key={round} className={animated ? "typing" : undefined}>
            {"$ git push origin main"}
          </p>
        </div>
      </Step>
      <Step icon={DIconPackage} title={t("flow.build")} active={phase > 0 && !live} done={live}>
        <ul className="h-23 overflow-hidden rounded-lg bg-teal-950 px-3.5 py-2.5 font-mono text-[13px] leading-6 text-teal-100">
          {logs.slice(0, phase).map((line) => (
            <li
              key={line}
              className="flex items-center gap-2 duration-500 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-left-6"
            >
              <DIconCheck className="size-3.5 shrink-0 text-teal-400" />
              <span className="truncate">{t(line)}</span>
            </li>
          ))}
        </ul>
      </Step>
      <Step icon={DIconCheck} title={t("flow.site")} active={live} last>
        <div className="overflow-hidden rounded-lg">
          <div
            key={round}
            className="rounded-lg bg-white duration-700 ease-out motion-safe:animate-in motion-safe:slide-in-from-right-full"
          >
            <p className="flex items-center gap-2 rounded-t-lg bg-teal-100 px-3 py-2 text-sm text-teal-950">
              <i className={`size-2 rounded-full transition-colors ${live ? "bg-teal-600" : "bg-teal-300"}`} />
              <span className="truncate">{host}</span>
              {live && (
                <span className="ml-auto rounded-full bg-teal-700 px-2 text-xs leading-5 text-white duration-500 motion-safe:animate-in motion-safe:zoom-in-50">
                  {t("flow.live")}
                </span>
              )}
            </p>
            <div className={`h-28 p-4 transition-opacity duration-700 ${live ? "" : "opacity-25"}`}>
              <Sketch />
            </div>
          </div>
        </div>
      </Step>
    </div>
  );
}

type StepProps = {
  icon: Icon;
  title: string;
  active: boolean;
  done?: boolean;
  last?: boolean;
  children: ReactNode;
};

function Step({ icon: StepIcon, title, active, done, last, children }: StepProps) {
  const color = active ? "bg-teal-300 text-teal-950 scale-110" : done ? "bg-teal-600" : "bg-teal-800";
  return (
    <div className="relative flex gap-4 pb-7 last:pb-0">
      {!last && (
        <span className="absolute top-5 -bottom-5 left-[19px] w-0.5 bg-teal-800">
          <i
            className={`block h-full origin-top bg-teal-300 transition-transform ${done ? "scale-y-100 duration-700" : "scale-y-0 duration-300"}`}
          />
        </span>
      )}
      <span
        className={`relative grid size-10 shrink-0 place-items-center rounded-full transition duration-500 ${color}`}
      >
        <StepIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-lg leading-10 font-medium">{title}</p>
        {children}
      </div>
    </div>
  );
}

function Blog() {
  return (
    <div className="space-y-2.5">
      <i className="block h-4 w-1/2 rounded bg-teal-800" />
      <i className="block h-2 rounded bg-teal-100" />
      <i className="block h-2 rounded bg-teal-100" />
      <i className="block h-2 w-3/4 rounded bg-teal-100" />
    </div>
  );
}

function Shop() {
  return (
    <div className="grid h-full grid-cols-3 gap-3">
      {["bg-teal-700", "bg-teal-300", "bg-teal-500"].map((color) => (
        <div key={color} className="flex flex-col gap-2">
          <i className={`flex-1 rounded ${color}`} />
          <i className="h-2 w-3/4 rounded bg-teal-100" />
        </div>
      ))}
    </div>
  );
}

function Report() {
  return (
    <div className="flex h-full items-end gap-2">
      {["h-1/3", "h-1/2", "h-2/5", "h-3/5", "h-3/4", "h-2/3", "h-full"].map((height) => (
        <i key={height} className={`flex-1 rounded-t bg-teal-600 ${height}`} />
      ))}
    </div>
  );
}
