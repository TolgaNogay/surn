"use client";

import { DIconActivity, DIconDownload, DIconFolder, DIconPackage, DIconTerminal } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { TerminalSession } from "@/components/terminal";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";

export function AppTerminal() {
  const t = useText();
  const { app } = useApp();
  const { data, error, reload } = useLoaded(useCallback(() => api.appTerminal(app.id), [app.id]));
  const [connected, setConnected] = useState(false);

  if (app.live !== "running") {
    return <EmptyPage icon={DIconTerminal} title={t("inspect.notRunningTitle")} text={t("inspect.notRunningText")} />;
  }
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={1} />;

  return connected ? (
    <TerminalSession target={data} close={() => setConnected(false)} />
  ) : (
    <SettingsCard title={t("menu.terminal")}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium">{data.name}</p>
          <p className="text-xs text-muted-foreground">{t("terminal.description")}</p>
        </div>
        <Button onClick={() => setConnected(true)}>
          <DIconTerminal />
          {t("terminal.connect")}
        </Button>
      </div>
    </SettingsCard>
  );
}

export function AppUsage() {
  const t = useText();
  const { app } = useApp();
  const { data, error, reload } = useLoaded(
    useCallback(() => api.appUsage(app.id), [app.id]),
    () => 3000,
  );

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={4} />;
  if (!data.running || !data.container) {
    return <EmptyPage icon={DIconActivity} title={t("inspect.notRunningTitle")} text={t("inspect.notRunningText")} />;
  }

  const c = data.container;
  const memCap = data.limits.memoryMb > 0 ? `${data.limits.memoryMb} MiB` : "1 GiB";
  const cpuCap = data.limits.cpus > 0 ? `${data.limits.cpus} vCPU` : t("limits.unlimited");

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["CPU", c.CPUPerc, cpuCap],
          ["RAM", c.MemUsage, memCap],
          [t("monitor.network"), c.NetIO, "Rx / Tx"],
          [t("monitor.disk"), c.BlockIO, "R / W"],
        ].map(([label, value, hint]) => (
          <section key={label} className="min-w-0 rounded-xl border border-b-2 bg-card p-4">
            <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>
            <p className="my-2 truncate text-xl font-semibold tracking-tight tabular-nums">{value}</p>
            <p className="text-xs text-muted-foreground">{hint}</p>
          </section>
        ))}
      </div>
    </div>
  );
}

function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  const units = ["KiB", "MiB", "GiB"];
  let idx = -1;
  let n = size;
  while (n >= 1024 && idx < units.length - 1) {
    n /= 1024;
    idx++;
  }
  return `${n.toFixed(1)} ${units[idx]}`;
}

export function AppFiles() {
  const t = useText();
  const { app } = useApp();
  const [dirPath, setDirPath] = useState("/");
  const { data, error, reload } = useLoaded(useCallback(() => api.appFiles(app.id, dirPath), [app.id, dirPath]));

  if (app.live !== "running") {
    return <EmptyPage icon={DIconFolder} title={t("inspect.notRunningTitle")} text={t("inspect.notRunningText")} />;
  }
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const parent = dirPath === "/" ? null : dirPath.slice(0, dirPath.lastIndexOf("/")) || "/";

  return (
    <SettingsCard title={t("section.files")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="rounded-md border bg-muted/50 px-2.5 py-1 font-mono text-xs">{data.path}</code>
        {parent && (
          <Button variant="outline" size="sm" onClick={() => setDirPath(parent)}>
            {".."}
          </Button>
        )}
      </div>

      {data.files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("files.empty")}</p>
      ) : (
        <div className="divide-y !p-0">
          {data.files.map((entry) => {
            const fullPath = data.path === "/" ? `/${entry.name}` : `${data.path}/${entry.name}`;
            return (
              <div key={entry.name} className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-5">
                {entry.kind === "dir" ? (
                  <button
                    type="button"
                    onClick={() => setDirPath(fullPath)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left font-medium hover:text-primary"
                  >
                    <DIconFolder className="size-4 shrink-0 text-primary" />
                    <span className="truncate">{entry.name}/</span>
                  </button>
                ) : (
                  <span className="flex min-w-0 flex-1 items-center gap-2.5">
                    <DIconPackage className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate font-mono text-xs sm:text-sm">{entry.name}</span>
                  </span>
                )}
                <div className="flex shrink-0 items-center gap-3">
                  {entry.kind === "file" && (
                    <>
                      <span className="font-mono text-xs text-muted-foreground tabular-nums">{formatBytes(entry.size)}</span>
                      <a
                        href={api.appFileDownloadUrl(app.id, fullPath)}
                        download={entry.name}
                        aria-label={t("files.download", { name: entry.name })}
                        className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                      >
                        <DIconDownload />
                        {t("twoFactor.download")}
                      </a>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SettingsCard>
  );
}
