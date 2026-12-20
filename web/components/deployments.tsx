"use client";

import { DIconChevronDown } from "@dokedu/icons/react";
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
  const [touched, setTouched] = useState<Record<number, boolean>>({});
  // It stays open when it ends, until the next one starts.
  const [watched, setWatched] = useState(0);
  const running = deployments.find((d) => isBusy(d.status));
  if (running && running.id !== watched) setWatched(running.id);
  return (
    <ol className="divide-y overflow-hidden rounded-xl border border-b-2 bg-card">
      {deployments.map((deployment) => {
        const open = touched[deployment.id] ?? watched === deployment.id;
        return (
          <DeploymentRow
            key={deployment.id}
            deployment={deployment}
            open={open}
            onToggle={() => setTouched({ ...touched, [deployment.id]: !open })}
            onCancel={() => onCancel(deployment)}
          />
        );
      })}
    </ol>
  );
}

type RowProps = { deployment: Deployment; open: boolean; onToggle: () => void; onCancel: () => void };

function DeploymentRow({ deployment, open, onToggle, onCancel }: RowProps) {
  const t = useText();
  const { language } = useLanguage();
  const { id, commit, message, problem, status, createdAt, finishedAt } = deployment;
  const started = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(createdAt * 1000);
  const seconds = finishedAt - createdAt;
  const [amount, unit] = seconds < 120 ? [seconds, "second"] : [Math.round(seconds / 60), "minute"];
  const took = finishedAt > 0 && new Intl.NumberFormat(language, { style: "unit", unit, unitDisplay: "short" }).format(amount);
  return (
    <li>
      <div className="flex items-center gap-2 pr-4 hover:bg-muted/40">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 rounded-lg py-3 pl-4 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <DIconChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`} />
          <span className="w-28 shrink-0 text-muted-foreground">
            <StatusBadge {...deploymentStatus(deployment)} />
          </span>
          <span className="min-w-40 flex-1 truncate font-medium">
            {message || t("deployment.number", { id })}
            {deployment.rollbackFrom ? (
              <span className="ml-2 rounded-md border px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                {t("deployment.rollbackFrom", { id: deployment.rollbackFrom })}
              </span>
            ) : null}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {commit && <code className="mr-3 font-mono">{commit.slice(0, 7)}</code>}
            {started}
            {took && ` · ${took}`}
          </span>
        </button>
        {isBusy(status) && (
          <Button variant="outline" onClick={onCancel}>
            {t("action.cancel")}
          </Button>
        )}
      </div>
      {problem && <p className="-mt-1 pr-4 pb-3 pl-12 text-sm text-destructive">{problemText(t, { code: problem })}</p>}
      {open && (
        <div className="px-4 pb-4">
          <DeploymentLog id={id} />
        </div>
      )}
    </li>
  );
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
  return <LogView label={t("deployment.number", { id })} text={log.text} empty={t(log.over ? "deployment.noLog" : "deployment.waiting")} />;
}
