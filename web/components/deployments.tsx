"use client";

import { DIconGitCommit } from "@dokedu/icons/react";
import { useEffect, useState } from "react";
import { LogView } from "@/components/log-view";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { api, toApiError, type Deployment } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { deploymentStatus, isBusy } from "@/lib/status";
import { problemText } from "@/lib/text";

type Props = { deployments: Deployment[]; onCancel: (deployment: Deployment) => void };

/** Newest first. The one that is going on is open until it is closed by hand. */
export function Deployments({ deployments, onCancel }: Props) {
  const t = useText();
  const [selectedId, setSelectedId] = useState(() => deployments[0]?.id ?? 0);
  const running = deployments.find((d) => isBusy(d.status));
  const selected = deployments.find(deployment => deployment.id === running?.id) ?? deployments.find(deployment => deployment.id === selectedId) ?? deployments[0];
  return (
    <div className="grid min-w-0 gap-4 lg:h-[calc(100dvh-18rem)] lg:grid-cols-[3fr_7fr] lg:overflow-hidden">
      <ol aria-label={t("app.deployments")} className="min-h-72 divide-y overflow-x-hidden overflow-y-auto rounded-xl border border-b-2 bg-card lg:h-full lg:min-h-0">
        {deployments.map(deployment => <DeploymentRow key={deployment.id} deployment={deployment} selected={selected?.id === deployment.id} onSelect={() => setSelectedId(deployment.id)} onCancel={() => onCancel(deployment)} />)}
      </ol>
      {selected ? <DeploymentDetails deployment={selected} /> : <div className="grid min-h-64 place-items-center rounded-xl border bg-card text-sm text-muted-foreground">{t("deployment.waiting")}</div>}
    </div>
  );
}

type RowProps = { deployment: Deployment; selected: boolean; onSelect: () => void; onCancel: () => void };

function DeploymentRow({ deployment, selected, onSelect, onCancel }: RowProps) {
  const t = useText();
  const { language } = useLanguage();
  const { id, commit, message, problem, status, createdAt, finishedAt } = deployment;
  const started = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(createdAt * 1000);
  const seconds = finishedAt - createdAt;
  const [amount, unit] = seconds < 120 ? [seconds, "second"] : [Math.round(seconds / 60), "minute"];
  const took = finishedAt > 0 && new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(amount);
  return (
    <li>
      <div className={`flex items-center gap-2 pr-3 ${selected ? "bg-primary/5" : "hover:bg-muted/40"}`}>
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="grid min-w-0 flex-1 grid-cols-[8.5rem_minmax(0,1fr)] items-start gap-3 rounded-lg py-3 pl-3 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <span className="shrink-0 text-muted-foreground">
            <StatusBadge {...deploymentStatus(deployment)} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{message || t("deployment.number", { id })}</span>
            {deployment.rollbackFrom && <span className="mt-1 inline-block rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">{t("deployment.rollbackFrom", { id: deployment.rollbackFrom })}</span>}
            <span className="mt-1 block truncate text-xs text-muted-foreground tabular-nums">{commit && <code className="mr-2 font-mono text-muted-foreground">{commit.slice(0, 7)}</code>}{started}{took && ` · ${took}`}</span>
          </span>
        </button>
        {isBusy(status) && (
          <Button variant="outline" onClick={onCancel}>
            {t("action.cancel")}
          </Button>
        )}
      </div>
      {problem && <p className="mt-2 break-words pr-3 pb-3 pl-3 text-xs leading-relaxed text-destructive">{problemText(t, { code: problem })}</p>}
    </li>
  );
}

function DeploymentDetails({ deployment }: { deployment: Deployment }) {
  const t = useText();
  const { language } = useLanguage();
  const { id, commit, message, createdAt, finishedAt, rollbackFrom } = deployment;
  const started = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(createdAt * 1000);
  return <section className="flex min-h-72 min-w-0 flex-col overflow-hidden rounded-xl border border-b-2 bg-card lg:h-full lg:min-h-0">
    <header className="border-b bg-muted/30 p-4">
      <div className="flex flex-wrap items-center gap-2"><StatusBadge {...deploymentStatus(deployment)} />{commit && <code className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 font-mono text-xs"><DIconGitCommit className="size-3.5 text-muted-foreground" />{commit.slice(0, 7)}</code>}</div>
      <h2 className="mt-2 truncate font-semibold">{message || t("deployment.number", { id })}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{started}{finishedAt > 0 ? ` · ${new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(finishedAt - createdAt)} sn.` : ""}{rollbackFrom ? ` · ${t("deployment.rollbackFrom", { id: rollbackFrom })}` : ""}</p>
      {deployment.problem && <p className="mt-2 text-sm font-medium text-destructive">{problemText(t, { code: deployment.problem })}</p>}
    </header>
    <div className="min-h-0 flex-1 p-3"><DeploymentLog key={id} id={id} /></div>
  </section>;
}

/** Reads the log part by part until the deployment is over. */
function DeploymentLog({ id }: { id: number }) {
  const t = useText();
  const [log, setLog] = useState<{ text: string; over: boolean }>({ text: "", over: false });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let current = true;
    const read = async (from: number) => {
      let next = from;
      let wait: number | null = 1000;
      try {
        const part = await api.deployment(id, from);
        next = part.next;
        const over = part.deployment.finishedAt > 0;
        if (over) wait = part.log ? 0 : null;
        if (current) setLog(({ text }) => ({ text: text + part.log, over }));
      } catch (e) {
        wait = toApiError(e).status === 404 ? null : 3000;
      }
      if (current && wait !== null) timer = setTimeout(() => void read(next), wait);
    };
    void read(0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [id]);
  return <LogView className="h-full min-h-64 max-h-none" label={t("deployment.number", { id })} text={log.text} empty={t(log.over ? "deployment.noLog" : "deployment.waiting")} />;
}
