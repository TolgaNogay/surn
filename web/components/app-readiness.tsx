"use client";

import { DIconRefreshCw } from "@dokedu/icons/react";
import { useState } from "react";
import { useApp } from "@/components/app";
import { Button } from "@/components/ui/button";
import { api, type ReadinessCheck } from "@/lib/api";
import { useText } from "@/lib/language";
import type { Key } from "@/lib/text";

const CHECK_LABELS: Record<ReadinessCheck["code"], Key> = {
  source: "readiness.check.source",
  port: "readiness.check.port",
  domain: "readiness.check.domain",
  runtime: "readiness.check.runtime",
  storage: "readiness.check.storage",
  variables: "readiness.check.variables",
};
const STATUS_LABELS: Record<ReadinessCheck["status"], Key> = {
  ready: "readiness.status.ready",
  warning: "readiness.status.warning",
  error: "readiness.status.error",
  info: "readiness.status.info",
};

export function AppReadiness() {
  const { app } = useApp();
  const t = useText();
  const [checks, setChecks] = useState<ReadinessCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function run() {
    setBusy(true);
    setError(false);
    try {
      setChecks((await api.appReadiness(app.id)).checks);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <section className="rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="font-semibold">{t("readiness.title")}</h2><p className="mt-1 text-sm text-muted-foreground">{t("readiness.text")}</p></div>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => void run()}><DIconRefreshCw className={busy ? "motion-safe:animate-spin" : ""} />{t(busy ? "readiness.running" : "readiness.run")}</Button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{t("readiness.failed")}</p>}
    {checks && <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {checks.map(check => <li key={check.code} className="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
        <span>{t(CHECK_LABELS[check.code])}</span>
        <span className={check.status === "error" ? "text-destructive" : check.status === "warning" ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}>{t(STATUS_LABELS[check.status])}</span>
      </li>)}
    </ul>}
  </section>;
}
