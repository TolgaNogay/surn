"use client";

import { DIconHistory, DIconShieldAlert } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { PasswordInput } from "@/components/password-input";
import { SettingsCard } from "@/components/settings-card";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

import type { Key } from "@/lib/text";

const currentSessionText: Key = "security.currentSession";

export function SecurityPanels() {
  return (
    <div className="space-y-6">
      <SessionsCard />
      <AuditCard />
    </div>
  );
}

function SessionsCard() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(api.sessions);
  const [revokingAll, setRevokingAll] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const hasOthers = data.some((s) => !s.current);

  async function revokeOne(sid: string) {
    setBusy(true);
    setFailure(null);
    try {
      await api.revokeSession(sid);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function revokeOthers() {
    await api.revokeOtherSessions(password);
    setRevokingAll(false);
    setPassword("");
    await reload();
  }

  return (
    <>
      <SettingsCard title={t("security.sessions")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{t("security.sessionsText")}</p>
          {hasOthers && (
            <Button variant="outline" onClick={() => setRevokingAll(true)}>
              {t("security.revokeOthers")}
            </Button>
          )}
        </div>
        <FormError problem={failure} />
        <div className="divide-y !p-0">
          {data.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-medium">{s.ip || "localhost"}</span>
                  {s.current && <StatusBadge text={currentSessionText} tone="good" />}
                </div>
                <p className="truncate text-xs text-muted-foreground">{s.userAgent || "—"}</p>
                <p className="text-xs text-muted-foreground">
                  {new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(s.lastSeenAt * 1000)}
                </p>
              </div>
              {!s.current && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void revokeOne(s.id)}>
                  {t("security.revoke")}
                </Button>
              )}
            </div>
          ))}
        </div>
      </SettingsCard>

      {revokingAll && (
        <FormDialog
          icon={DIconShieldAlert}
          title={t("security.revokeOthers")}
          text={t("security.revokeOthersText")}
          submitLabel={t("security.revokeOthers")}
          submitVariant="destructive"
          submitDisabled={password === ""}
          onClose={() => {
            setRevokingAll(false);
            setPassword("");
          }}
          onSubmit={revokeOthers}
        >
          {(errors) => (
            <PasswordInput
              name="password"
              label={t("login.password")}
              autoComplete="current-password"
              required
              error={errors.password}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </FormDialog>
      )}
    </>
  );
}

function AuditCard() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(useCallback(() => api.auditLogs(), []));

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  return (
    <SettingsCard title={t("security.audit")}>
      <p className="text-sm text-muted-foreground">{t("security.auditText")}</p>
      {data.length === 0 ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <DIconHistory className="size-4" />
          <span>{t("security.auditEmpty")}</span>
        </div>
      ) : (
        <div className="divide-y !p-0">
          {data.slice(0, 25).map((entry) => (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs sm:px-5">
              <div className="min-w-0 space-y-0.5">
                <span className="font-mono font-medium text-foreground">{entry.action}</span>
                {(entry.target || entry.detail) && (
                  <span className="ml-2 text-muted-foreground">
                    {[entry.target, entry.detail].filter(Boolean).join(" · ")}
                  </span>
                )}
              </div>
              <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                {entry.ip ? `${entry.ip} · ` : ""}
                {new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" }).format(entry.createdAt * 1000)}
              </span>
            </div>
          ))}
        </div>
      )}
    </SettingsCard>
  );
}
