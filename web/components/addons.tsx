"use client";

import { DIconArrowDashedRotateClockwise, DIconExternalLink, DIconLoader, DIconPlay, DIconPlus, DIconSettings, DIconSparkles, DIconStop, DIconTrash } from "@dokedu/icons/react";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PasswordInput } from "@/components/password-input";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError, type ServerAddon } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { cn } from "@/lib/utils";

const EXAMPLE_CUSTOM_NAME = "Nginx";
const EXAMPLE_CUSTOM_IMAGE = "nginx:alpine";
const EXAMPLE_CUSTOM_PORTS = "9001:80";

const ADDON_PORTS: Record<string, number> = {
  dozzle: 8888,
  netdata: 19999,
};

const ADDON_VERSION_OPTIONS: Record<string, readonly [string, string][]> = {
  cloudflared: [["latest", "latest"]],
  tailscale: [["latest", "latest"]],
  dozzle: [["latest", "latest"]],
  netdata: [["stable", "stable"], ["latest", "latest"]],
  crowdsec: [["latest", "latest"]],
};

const ADDON_COPY = {
  cloudflared: {
    name: "addons.cloudflared.name",
    desc: "addons.cloudflared.desc",
    tokenLabel: "addons.cloudflared.tokenLabel",
    tokenHint: "addons.cloudflared.tokenHint",
  },
  tailscale: {
    name: "addons.tailscale.name",
    desc: "addons.tailscale.desc",
    tokenLabel: "addons.tailscale.tokenLabel",
    tokenHint: "addons.tailscale.tokenHint",
  },
  dozzle: {
    name: "addons.dozzle.name",
    desc: "addons.dozzle.desc",
  },
  netdata: {
    name: "addons.netdata.name",
    desc: "addons.netdata.desc",
  },
  crowdsec: {
    name: "addons.crowdsec.name",
    desc: "addons.crowdsec.desc",
  },
} as const;

const ADDON_LOGOS: Record<string, string> = {
  cloudflared: "/logos/cloudflare.svg",
  tailscale: "/logos/tailscale.svg",
  dozzle: "/logos/dozzle.svg",
  netdata: "/logos/netdata.svg",
  crowdsec: "/logos/crowdsec.svg",
};

function AddonLogo({ id }: { id: string }) {
  const src = ADDON_LOGOS[id];
  if (src) {
    return (
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-background p-1.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" width={24} height={24} className={cn("size-6 object-contain", id === "tailscale" && "dark:invert")} />
      </span>
    );
  }
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-primary/10 text-primary">
      <DIconSparkles className="size-5" />
    </span>
  );
}

export function AddonsPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.addons(), []));
  const [configuring, setConfiguring] = useState<ServerAddon | null>(null);
  const [creatingCustom, setCreatingCustom] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={4} />;

  async function runAction(id: string, kind: "start" | "update" | "stop" | "remove") {
    setBusyKey(`${id}:${kind}`);
    setFailure(null);
    try {
      if (kind === "start") await api.installAddon(id, {});
      else if (kind === "update") await api.updateAddon(id);
      else if (kind === "stop") await api.stopAddon(id);
      else await api.removeAddon(id);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
      // The container may have been created before a later setup step failed.
      // Refresh the runtime state so the card never remains visually stale.
      await reload().catch(() => undefined);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <FormError problem={failure} />

      <SettingsCard title={t("addons.title")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">{t("addons.hint")}</p>
          <Button type="button" onClick={() => setCreatingCustom(true)}>
            <DIconPlus className="size-4" />
            {t("addons.addCustom")}
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {data.map((addon) => {
            const running = addon.runtime.running;
            const installed = addon.runtime.installed;
            const copy = addon.id in ADDON_COPY ? ADDON_COPY[addon.id as keyof typeof ADDON_COPY] : null;
            const displayName = copy ? t(copy.name) : addon.name || addon.id;
            const displayDesc = copy ? t(copy.desc) : addon.description || addon.image;
            const needsTokenFirst = Boolean(addon.requiresToken) && !addon.hasToken;
            const canRun = installed && !needsTokenFirst;
            return (
              <article key={addon.id} className="flex min-w-0 flex-col justify-between gap-4 rounded-xl border bg-background p-4 sm:p-5">
                <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 basis-full items-center gap-3 sm:basis-40 sm:flex-1">
                      <AddonLogo id={addon.id} />
                      <div className="min-w-0">
                        <h3 className="font-semibold">{displayName}</h3>
                        <p className="font-mono text-[11px] text-muted-foreground">{addon.runtime.image || addon.image}</p>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 whitespace-nowrap ${
                        running
                          ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                          : installed
                            ? "rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
                            : "rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                      }`}
                    >
                      {t(running ? "addons.statusRunning" : installed ? "addons.statusStopped" : "addons.statusNotInstalled")}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">{displayDesc}</p>
                  {addon.id === "tailscale" && addon.hostname && (
                    <p className="font-mono text-xs text-muted-foreground">{`${t("addons.hostnameLabel")}: ${addon.hostname}`}</p>
                  )}
                  {addon.ports && (
                    <p className="font-mono text-xs text-muted-foreground">{`${t("addons.portsLabel")}: ${addon.ports}`}</p>
                  )}
                  {ADDON_PORTS[addon.id] && (
                    <p className="text-xs text-muted-foreground">
                      {t("addons.accessLabel")}{":"} <a className="font-mono text-primary underline-offset-2 hover:underline" href={`/api/addons/${addon.id}/ui`} target="_blank" rel="noreferrer">{t("addons.panelUrl")}</a>
                      <span className="ml-2 font-mono">{"127.0.0.1:"}{ADDON_PORTS[addon.id]}</span>
                    </p>
                  )}
                  {addon.history && addon.history.length > 0 && (
                    <details className="text-xs text-muted-foreground">
                      <summary className="cursor-pointer font-medium text-foreground">{t("addons.updateHistory")}</summary>
                      <div className="mt-2 space-y-1">
                        {addon.history.map((entry, index) => (
                          <p key={`${entry.at}-${index}`} className="font-mono">
                            {entry.action} · {entry.image || addon.image} · {new Date(entry.at * 1000).toLocaleString()}
                          </p>
                        ))}
                      </div>
                    </details>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                  {!canRun ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyKey !== null}
                      onClick={() => (addon.custom ? void runAction(addon.id, "start") : setConfiguring(addon))}
                    >
                      {busyKey === `${addon.id}:start` ? (
                        <DIconLoader className="size-3.5 animate-spin" />
                      ) : (
                        <DIconPlay className="size-3.5" />
                      )}
                      {t(busyKey === `${addon.id}:start` ? "addons.installing" : "addons.install")}
                    </Button>
                  ) : (
                    <>
                      {running && ADDON_PORTS[addon.id] && (
                        <a
                          href={`/api/addons/${addon.id}/ui`}
                          target="_blank"
                          rel="noreferrer"
                          className={buttonVariants({ size: "sm", variant: "secondary" })}
                        >
                          <DIconExternalLink className="size-3.5" />
                          {t("addons.open")}
                        </a>
                      )}
                      {running ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyKey !== null}
                          onClick={() => void runAction(addon.id, "stop")}
                        >
                          <DIconStop className="size-3.5" />
                          {t("addons.stop")}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyKey !== null}
                          onClick={() => void runAction(addon.id, "start")}
                        >
                          <DIconPlay className="size-3.5" />
                          {t("addons.start")}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey !== null}
                        onClick={() => void runAction(addon.id, "update")}
                      >
                        <DIconArrowDashedRotateClockwise
                          className={`size-3.5 ${busyKey === `${addon.id}:update` ? "animate-spin" : ""}`}
                        />
                        {t("addons.update")}
                      </Button>
                      {!addon.custom && (
                        <Button type="button" size="sm" variant="outline" onClick={() => setConfiguring(addon)}>
                          <DIconSettings className="size-3.5" />
                          {t("addons.configure")}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t("addons.remove")}
                        title={t("addons.remove")}
                        disabled={busyKey !== null}
                        onClick={() => void runAction(addon.id, "remove")}
                      >
                        <DIconTrash className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </SettingsCard>

      {configuring && (
        <ConfigureAddonDialog
          addon={configuring}
          onClose={() => setConfiguring(null)}
          onSaved={async () => {
            setConfiguring(null);
            await reload();
          }}
        />
      )}

      {creatingCustom && (
        <NewCustomAddonDialog
          onClose={() => setCreatingCustom(false)}
          onSaved={async () => {
            setCreatingCustom(false);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function NewCustomAddonDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const t = useText();
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [description, setDescription] = useState("");
  const [ports, setPorts] = useState("");
  const [command, setCommand] = useState("");
  const [token, setToken] = useState("");

  async function submit() {
    await api.createCustomAddon({
      name: name.trim(),
      image: image.trim(),
      description: description.trim() || undefined,
      ports: ports.trim() || undefined,
      command: command.trim() || undefined,
      token: token.trim() || undefined,
    });
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconPlus}
      title={t("addons.addCustom")}
      text={t("addons.customDialogText")}
      submitLabel={t("addons.install")}
      submitDisabled={name.trim().length < 2 || image.trim().length < 3}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("addons.customNameLabel")}
            placeholder={EXAMPLE_CUSTOM_NAME}
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="image"
            label={t("addons.customImageLabel")}
            placeholder={EXAMPLE_CUSTOM_IMAGE}
            required
            error={errors.image}
            value={image}
            onChange={(e) => setImage(e.target.value)}
          />
          <Field
            name="description"
            label={t("addons.customDescLabel")}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Field
            name="ports"
            label={t("addons.portsLabel")}
            placeholder={EXAMPLE_CUSTOM_PORTS}
            value={ports}
            onChange={(e) => setPorts(e.target.value)}
          />
          <Field
            name="command"
            label={t("addons.commandLabel")}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
          />
          <PasswordInput
            name="token"
            label={t("addons.customTokenLabel")}
            hint={t("addons.customTokenHint")}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}

function ConfigureAddonDialog({
  addon,
  onClose,
  onSaved,
}: {
  addon: ServerAddon;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const copy = addon.id === "cloudflared" || addon.id === "tailscale" ? ADDON_COPY[addon.id] : null;
  const [token, setToken] = useState("");
  const [hostname, setHostname] = useState(addon.hostname || "surn-server");
  const currentImage = addon.runtime.image || addon.selectedImage || addon.image;
  const currentTag = currentImage.slice(currentImage.lastIndexOf(":") + 1);
  const [tag, setTag] = useState(currentTag);
  const versionOptions: [string, string][] = Array.from(new Map([...(ADDON_VERSION_OPTIONS[addon.id] ?? [[currentTag, currentTag] as [string, string]]), [currentTag, currentTag] as [string, string]].map((option) => [option[0], option] as const)).values());

  async function submit() {
    await api.installAddon(addon.id, {
      token: token.trim() || undefined,
      hostname: addon.id === "tailscale" ? hostname.trim() : undefined,
      tag: tag.trim() || undefined,
    });
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconSparkles}
      headerIcon={addon.id === "tailscale" ? <AddonLogo id={addon.id} /> : undefined}
      title={copy ? t(copy.name) : addon.name || addon.id}
      text={copy ? t(copy.desc) : addon.description || addon.image}
      submitLabel={t("addons.install")}
      submitDisabled={Boolean(copy) && !addon.hasToken && token.trim().length < 8}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <PasswordInput
            name="token"
            label={copy ? t(copy.tokenLabel) : t("addons.customTokenLabel")}
            hint={addon.hasToken ? t("addons.tokenSavedHint") : copy ? t(copy.tokenHint) : t("addons.customTokenHint")}
            required={Boolean(copy) && !addon.hasToken}
            autoFocus
            error={errors.token}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <div className="space-y-1.5">
            <p className="text-sm font-medium">{t("addons.versionLabel")}</p>
            <ChoiceMenu label={t("addons.versionLabel")} value={tag} options={versionOptions} onChange={setTag} className="w-full" />
            <p className="text-xs text-muted-foreground">{t("addons.versionHint")}</p>
          </div>
          {addon.id === "tailscale" && (
            <Field
              name="hostname"
              label={t("addons.hostnameLabel")}
              error={errors.hostname}
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
            />
          )}
        </>
      )}
    </FormDialog>
  );
}
