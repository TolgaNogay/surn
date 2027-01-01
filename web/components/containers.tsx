"use client";

import { Dialog } from "@base-ui/react/dialog";
import { DIconClose, DIconContainer, DIconPlay, DIconRefresh, DIconStop, DIconTerminal, DIconTrash } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError, type ContainerInfo } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

export function ContainersPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.containers(), []));
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [logTarget, setLogTarget] = useState<ContainerInfo | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const q = search.trim().toLowerCase();
  const runningCount = data.filter((c) => c.state === "running").length;
  const stoppedCount = data.length - runningCount;

  const filtered = data.filter((c) => {
    if (stateFilter === "running" && c.state !== "running") return false;
    if (stateFilter === "stopped" && c.state === "running") return false;
    if (q && !c.name.toLowerCase().includes(q) && !c.image.toLowerCase().includes(q) && !c.id.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  async function runAction(id: string, action: "start" | "stop" | "restart" | "remove") {
    setBusyKey(`${id}:${action}`);
    setFailure(null);
    try {
      await api.containerAction(id, action);
      setConfirmRemoveId(null);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <FormError problem={failure} />

      <SettingsCard title={t("containers.title")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ChoiceMenu
              label={t("containers.filterLabel")}
              value={stateFilter}
              options={[
                ["all", `${t("containers.all")} (${data.length})`],
                ["running", `${t("containers.running")} (${runningCount})`],
                ["stopped", `${t("containers.stopped")} (${stoppedCount})`],
              ]}
              onChange={setStateFilter}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("containers.search")}
              className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-w-48"
            />
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
            <DIconRefresh className="size-3.5" />
            {t("containers.refresh")}
          </Button>
        </div>

        {filtered.length === 0 ? (
          <EmptyPage icon={DIconContainer} title={t("containers.emptyTitle")} text={t("containers.emptyText")} />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {filtered.map((c) => {
              const isRunning = c.state === "running";
              const confirming = confirmRemoveId === c.id;
              return (
                <article key={c.id} className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border bg-background p-4">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`size-2 shrink-0 rounded-full ${isRunning ? "bg-emerald-500" : "bg-muted-foreground/50"}`}
                        />
                        <span className="truncate font-semibold">{c.name}</span>
                      </div>
                      <span
                        className={
                          isRunning
                            ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                            : "rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        }
                      >
                        {c.state}
                      </span>
                    </div>
                    <p className="truncate font-mono text-xs text-muted-foreground">{c.image}</p>
                    <p className="text-xs text-muted-foreground">{c.status}</p>
                    {c.ports && (
                      <p className="truncate font-mono text-[11px] text-muted-foreground" title={c.ports}>
                        {c.ports}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
                    {isRunning ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => void runAction(c.id, "stop")}
                      >
                        <DIconStop className="size-3.5" />
                        {t("containers.stop")}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => void runAction(c.id, "start")}
                      >
                        <DIconPlay className="size-3.5" />
                        {t("containers.start")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyKey !== null}
                      onClick={() => void runAction(c.id, "restart")}
                    >
                      <DIconRefresh className={`size-3.5 ${busyKey === `${c.id}:restart` ? "animate-spin" : ""}`} />
                      {t("containers.restart")}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setLogTarget(c)}>
                      <DIconTerminal className="size-3.5" />
                      {t("containers.logs")}
                    </Button>
                    {confirming ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={busyKey !== null}
                          onClick={() => void runAction(c.id, "remove")}
                        >
                          {t("action.confirmDelete")}
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmRemoveId(null)}>
                          {t("action.cancel")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t("containers.remove")}
                        title={t("containers.remove")}
                        onClick={() => setConfirmRemoveId(c.id)}
                      >
                        <DIconTrash className="size-4" />
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </SettingsCard>

      {logTarget && <ContainerLogsDialog container={logTarget} onClose={() => setLogTarget(null)} />}
    </div>
  );
}

function ContainerLogsDialog({ container, onClose }: { container: ContainerInfo; onClose: () => void }) {
  const t = useText();
  const { data, error, reload } = useLoaded(
    useCallback(() => api.containerLogs(container.id, 250), [container.id]),
  );

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs" />
        <Dialog.Viewport className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4">
          <Dialog.Popup className="w-full max-w-3xl rounded-2xl border bg-popover p-5 text-popover-foreground shadow-2xl outline-none">
            <div className="flex items-center justify-between gap-3 border-b pb-3">
              <div className="min-w-0">
                <Dialog.Title className="truncate text-base font-semibold">{container.name}</Dialog.Title>
                <Dialog.Description className="truncate font-mono text-xs text-muted-foreground">
                  {container.image}
                </Dialog.Description>
              </div>
              <div className="flex items-center gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => void reload()}>
                  <DIconRefresh className="size-3.5" />
                  {t("containers.refresh")}
                </Button>
                <Button type="button" size="icon-sm" variant="ghost" aria-label={t("action.close")} onClick={onClose}>
                  <DIconClose className="size-4" />
                </Button>
              </div>
            </div>
            <div className="mt-4">
              {error ? (
                <p className="text-sm text-destructive">{error.message}</p>
              ) : (
                <pre className="max-h-[60dvh] overflow-auto rounded-xl border bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all">
                  {data?.logs?.trim() ? data.logs : t("containers.noLogs")}
                </pre>
              )}
            </div>
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
