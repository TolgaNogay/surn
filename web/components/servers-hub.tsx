"use client";

import {
  DIconArrowLeft, DIconChevronDown, DIconGrid, DIconPlus, DIconRefreshCw, DIconServer, DIconTrash,
} from "@dokedu/icons/react";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { SearchInput } from "@/components/search-input";
import { ServerSettings } from "@/components/server-settings";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError, type ServerNode } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";
import { fieldTexts } from "@/lib/text";

const ARROW_RIGHT = "→";
const WILDCARD_PLACEHOLDER = "https://example.com";
const IP_PLACEHOLDER = "203.0.113.10";

const CLOUD_PROVIDERS = [
  { id: "hetzner", name: "Hetzner" },
  { id: "digitalocean", name: "DigitalOcean" },
  { id: "hostinger", name: "Hostinger" },
] as const;

function ProviderBadge({ id }: { id: string }) {
  switch (id) {
    case "hetzner":
      return (
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-white">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-9">
            <path
              fill="#D50C2D"
              d="M0 0v24h24V0H0zm4.602 4.025h2.244c.509 0 .716.215.716.717v5.64h8.883v-5.64c0-.509.215-.717.717-.717h2.229c.5 0 .71.23.724.717v14.516c0 .509-.215.717-.717.717h-2.23c-.51 0-.717-.215-.717-.717v-5.735H7.562v5.735c0 .516-.215.717-.716.717H4.602c-.51 0-.717-.208-.717-.717V4.742c0-.509.207-.717.717-.717z"
            />
          </svg>
        </span>
      );
    case "digitalocean":
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              fill="#0080FF"
              d="M12.04 0C5.408-.02.005 5.37.005 11.992h4.638c0-4.923 4.882-8.731 10.064-6.855a6.95 6.95 0 014.147 4.148c1.889 5.177-1.924 10.055-6.84 10.064v-4.61H7.391v4.623h4.61V24c7.86 0 13.967-7.588 11.397-15.83-1.115-3.59-3.985-6.446-7.575-7.575A12.8 12.8 0 0012.039 0zM7.39 19.362H3.828v3.564H7.39zm-3.563 0v-2.978H.85v2.978z"
            />
          </svg>
        </span>
      );
    case "hostinger":
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            <path
              fill="#673DE6"
              d="M16.415 0v7.16l5.785 3.384V2.949L16.415 0ZM1.8 0v11.237h18.815L14.89 8.09l-7.457-.003V3.024L1.8 0Zm14.615 20.894v-5.019l-7.514-.005c.007.033-5.82-3.197-5.82-3.197l19.119.091V24l-5.785-3.106ZM1.8 13.551v7.343l5.633 2.949v-6.988L1.8 13.551Z"
            />
          </svg>
        </span>
      );
    default:
      return (
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background text-muted-foreground">
          <DIconServer className="size-4" />
        </span>
      );
  }
}

function randomServerSlug() {
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `node-${suffix}`;
}

export function ServersHub() {
  const t = useText();
  const [view, setView] = useState<
    | { kind: "list" }
    | { kind: "choose" }
    | { kind: "manual"; provider: string }
    | { kind: "detail"; isLocal: boolean; id: number }
  >({ kind: "list" });

  const [query, setQuery] = useState("");
  const [validatingId, setValidatingId] = useState<number | null>(null);
  const { data: nodes, error, reload } = useLoaded(useCallback(() => api.serverNodes(), []));

  if (view.kind === "detail" && view.isLocal) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setView({ kind: "list" })}>
            <DIconArrowLeft />
            {t("menu.servers")}
          </Button>
        </div>
        <ServerSettings />
      </div>
    );
  }

  if (view.kind === "detail" && !view.isLocal) {
    const node = nodes?.find((n) => !n.isLocal && n.id === view.id);
    return (
      <RemoteServerDetail
        node={node}
        onBack={() => setView({ kind: "list" })}
        onSaved={() => void reload()}
        onDeleted={() => {
          setView({ kind: "list" });
          void reload();
        }}
      />
    );
  }

  if (view.kind === "choose") {
    return (
      <div className="space-y-6">
        <PageHeader
          title={t("servers.new")}
          actions={
            <Button type="button" variant="outline" size="sm" onClick={() => setView({ kind: "list" })}>
              <DIconArrowLeft />
              {t("menu.servers")}
            </Button>
          }
        />

        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">{t("servers.addSection")}</h2>
            <span className="text-xs text-muted-foreground">{t("servers.addSectionHint")}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <button
              type="button"
              onClick={() => setView({ kind: "manual", provider: "manual" })}
              className="flex items-start gap-3 rounded-xl border border-b-2 bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
            >
              <ProviderBadge id="manual" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">{t("servers.address")}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("servers.manualDesc")}</p>
              </div>
            </button>
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">{t("servers.provisionSection")}</h2>
            <span className="text-xs text-muted-foreground">{t("servers.provisionSectionHint")}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {CLOUD_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setView({ kind: "manual", provider: p.id })}
                className="flex items-start gap-3 rounded-xl border border-b-2 bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
              >
                <ProviderBadge id={p.id} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{p.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {t("servers.providerDesc", { provider: p.name })}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (view.kind === "manual") {
    return (
      <ManualServerForm
        provider={view.provider}
        onChangeMethod={() => setView({ kind: "choose" })}
        onCreated={async () => {
          await reload();
          setView({ kind: "list" });
        }}
      />
    );
  }

  const shown = (nodes ?? []).filter((n) => matches(`${n.name} ${n.description} ${n.provider}`, query));

  async function validateOne(node: ServerNode) {
    setValidatingId(node.id);
    try {
      if (node.isLocal) {
        await api.validateServer();
      } else {
        await api.validateServerNode(node.id);
      }
      await reload();
    } finally {
      setValidatingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("menu.servers")}
        actions={
          <Button type="button" size="lg" className="px-3" onClick={() => setView({ kind: "choose" })}>
            <DIconPlus />
            {t("servers.new")}
          </Button>
        }
      />

      {error && !nodes && <LoadError problem={error} onRetry={reload} />}

      <SearchInput label={t("servers.search")} value={query} onChange={setQuery} />

      <div className="overflow-hidden rounded-xl border border-b-2 bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-2xl text-left text-sm">
            <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t("resource.server")}</th>
                <th className="px-4 py-2.5 font-medium">{t("servers.colResources")}</th>
                <th className="px-4 py-2.5 font-medium">{t("resource.status")}</th>
                <th className="px-4 py-2.5 text-right font-medium">{t("overview.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((node) => (
                <tr key={node.isLocal ? "local" : node.id} className="hover:bg-muted/35">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setView({ kind: "detail", isLocal: node.isLocal, id: node.id })}
                      className="flex items-center gap-3 text-left outline-none hover:text-primary"
                    >
                      <ProviderBadge id={node.provider} />
                      <div className="min-w-0">
                        <p className="font-semibold">{node.name}</p>
                        <p className="max-w-md truncate text-xs text-muted-foreground">{node.description || "-"}</p>
                      </div>
                    </button>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <DIconGrid className="size-4" />
                      {node.resources}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={`size-2 rounded-full ${node.reachable ? "bg-emerald-500" : "bg-amber-500"}`} />
                        {t(node.reachable ? "servers.dockerUp" : "servers.dockerDown")}
                      </span>
                      <span className="text-muted-foreground">{"·"}</span>
                      <span className="text-muted-foreground">
                        {node.dockerReady ? t("overview.serverReady") : t("status.unknown")}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={validatingId === node.id}
                        onClick={() => void validateOne(node)}
                      >
                        <DIconRefreshCw className={validatingId === node.id ? "animate-spin" : ""} />
                        {t("servers.revalidate")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setView({ kind: "detail", isLocal: node.isLocal, id: node.id })}
                      >
                        {t("projects.settings")}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
                    {t("servers.noMatch")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function ManualServerForm({
  provider,
  onChangeMethod,
  onCreated,
}: {
  provider: string;
  onChangeMethod: () => void;
  onCreated: () => Promise<void>;
}) {
  const t = useText();
  const { data: keys, reload: reloadKeys } = useLoaded(useCallback(() => api.sshKeys(), []));
  const [address, setAddress] = useState("");
  const [sshKeyId, setSshKeyId] = useState("0");
  const [name, setName] = useState(randomServerSlug);
  const [description, setDescription] = useState("");
  const [showAdv, setShowAdv] = useState(false);
  const [sshUser, setSshUser] = useState("root");
  const [sshPort, setSshPort] = useState("22");
  const [timeoutSec, setTimeoutSec] = useState("10");
  const [timezone, setTimezone] = useState("UTC");
  const [wildcardDomain, setWildcardDomain] = useState("");
  const [imageScanning, setImageScanning] = useState("off");
  const [addingKey, setAddingKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const fields = fieldTexts(t, failure?.fields);
  const keyOptions: [string, string][] = [["0", t("ssh.none")]];
  for (const k of keys ?? []) {
    keyOptions.push([String(k.id), `${k.name} (${k.fingerprint})`]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setBusy(true);
    try {
      await api.createServerNode({
        name,
        description,
        provider,
        address,
        sshKeyId: Number(sshKeyId) || 0,
        sshUser,
        sshPort: Number(sshPort) || 22,
        timeoutSec: Number(timeoutSec) || 10,
        timezone,
        wildcardDomain,
        imageScanning: imageScanning === "on",
      });
      await onCreated();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-6">
      <PageHeader
        title={t("servers.new")}
        actions={
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onChangeMethod}>
              {t("servers.changeMethod")}
            </Button>
            <Button type="submit" size="sm" disabled={busy}>
              <span>{t("servers.continue")}</span>
              <span aria-hidden="true">{ARROW_RIGHT}</span>
            </Button>
          </div>
        }
      />

      <SettingsCard title={t("servers.connectCard")}>
        <Field
          name="address"
          label={t("servers.address")}
          placeholder={IP_PLACEHOLDER}
          required
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={fields.address}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />

        <div className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{t("servers.privateKey")}</span>
            <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setAddingKey(true)}>
              <DIconPlus className="size-3.5" />
              {t("ssh.add")}
            </Button>
          </div>
          <ChoiceMenu
            label={t("servers.privateKey")}
            className="flex h-10 w-full"
            value={sshKeyId}
            options={keyOptions}
            onChange={setSshKeyId}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            name="name"
            label={t("resource.name")}
            required
            error={fields.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            name="description"
            label={t("projects.description")}
            error={fields.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="rounded-lg border">
          <button
            type="button"
            onClick={() => setShowAdv((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            <span>{t("servers.advancedSettings")}</span>
            <DIconChevronDown className={`size-4 transition-transform ${showAdv ? "rotate-180" : ""}`} />
          </button>
          {showAdv && (
            <div className="grid gap-4 border-t p-3 sm:grid-cols-2">
              <Field name="sshUser" label={t("servers.sshUser")} value={sshUser} onChange={(e) => setSshUser(e.target.value)} error={fields.sshUser} />
              <Field name="sshPort" label={t("servers.sshPort")} inputMode="numeric" value={sshPort} onChange={(e) => setSshPort(e.target.value)} error={fields.sshPort} />
              <Field name="timeoutSec" label={t("servers.timeout")} inputMode="numeric" value={timeoutSec} onChange={(e) => setTimeoutSec(e.target.value)} error={fields.timeoutSec} />
              <Field name="timezone" label={t("servers.timezone")} value={timezone} onChange={(e) => setTimezone(e.target.value)} error={fields.timezone} />
              <div className="sm:col-span-2">
                <Field
                  name="wildcardDomain"
                  label={t("servers.wildcardDomain")}
                  placeholder={WILDCARD_PLACEHOLDER}
                  value={wildcardDomain}
                  onChange={(e) => setWildcardDomain(e.target.value)}
                  error={fields.wildcardDomain}
                />
              </div>
            </div>
          )}
        </div>
      </SettingsCard>

      <SettingsCard title={t("menu.settingsImageScanning")}>
        <div className="space-y-1.5 text-sm">
          <span className="font-medium">{t("servers.scanImages")}</span>
          <ChoiceMenu
            label={t("servers.scanImages")}
            className="flex h-10 w-full"
            value={imageScanning}
            options={[
              ["off", t("domain.off")],
              ["on", t("servers.dockerUp")],
            ]}
            onChange={setImageScanning}
          />
        </div>
      </SettingsCard>

      <FormError problem={Object.keys(fields).length === 0 ? failure : null} />

      {addingKey && (
        <QuickSSHKeyDialog
          onClose={() => setAddingKey(false)}
          onCreated={async (id) => {
            setAddingKey(false);
            await reloadKeys();
            setSshKeyId(String(id));
          }}
        />
      )}
    </form>
  );
}

function QuickSSHKeyDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => Promise<void> }) {
  const t = useText();
  const [name, setName] = useState("");
  const [privateKey, setPrivateKey] = useState("");

  async function submit() {
    const created = await api.createSSHKey(name, privateKey);
    await onCreated(created.id);
  }

  return (
    <FormDialog
      icon={DIconServer}
      title={t("ssh.add")}
      text={t("ssh.addText")}
      submitLabel={t("action.create")}
      onSubmit={submit}
      onClose={onClose}
    >
      {(errors) => (
        <>
          <Field name="name" label={t("resource.name")} required error={errors.name} value={name} onChange={(e) => setName(e.target.value)} />
          <Field name="privateKey" label={t("ssh.privateKey")} hint={t("ssh.privateKeyHint")} multiline={4} value={privateKey} onChange={(e) => setPrivateKey(e.target.value)} />
        </>
      )}
    </FormDialog>
  );
}

function RemoteServerDetail({
  node,
  onBack,
  onSaved,
  onDeleted,
}: {
  node?: ServerNode;
  onBack: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const t = useText();
  const [name, setName] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [sshUser, setSshUser] = useState<string | null>(null);
  const [sshPort, setSshPort] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const curName = name ?? node?.name ?? "";
  const curDesc = description ?? node?.description ?? "";
  const curUser = sshUser ?? node?.sshUser ?? "root";
  const curPort = sshPort ?? String(node?.sshPort ?? 22);
  const fields = useMemo(() => fieldTexts(t, failure?.fields), [t, failure]);

  if (!node) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!node) return;
    setBusy(true);
    setSaved(false);
    setFailure(null);
    try {
      await api.updateServerNode(node.id, {
        name: curName,
        description: curDesc,
        provider: node.provider,
        address,
        sshKeyId: node.sshKeyId,
        sshUser: curUser,
        sshPort: Number(curPort) || 22,
        timeoutSec: node.timeoutSec,
        timezone: node.timezone,
        wildcardDomain: node.wildcardDomain,
        imageScanning: node.imageScanning,
      });
      setAddress("");
      onSaved();
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!node) return;
    setBusy(true);
    try {
      await api.deleteServerNode(node.id);
      onDeleted();
    } catch (err) {
      setFailure(toApiError(err));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <DIconArrowLeft />
          {t("menu.servers")}
        </Button>
        <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => void remove()}>
          <DIconTrash />
          {t("action.confirmDelete")}
        </Button>
      </div>

      <SettingsCard title={node.name}>
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="name" label={t("resource.name")} required error={fields.name} value={curName} onChange={(e) => setName(e.target.value)} />
            <Field name="description" label={t("projects.description")} error={fields.description} value={curDesc} onChange={(e) => setDescription(e.target.value)} />
            <Field name="sshUser" label={t("servers.sshUser")} value={curUser} onChange={(e) => setSshUser(e.target.value)} error={fields.sshUser} />
            <Field name="sshPort" label={t("servers.sshPort")} inputMode="numeric" value={curPort} onChange={(e) => setSshPort(e.target.value)} error={fields.sshPort} />
          </div>
          <Field name="address" label={t("servers.address")} placeholder={IP_PLACEHOLDER} value={address} onChange={(e) => setAddress(e.target.value)} error={fields.address} />
          <FormError problem={Object.keys(fields).length === 0 ? failure : null} />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={busy}>{t("action.save")}</Button>
            {saved && <span role="status" className="text-sm text-muted-foreground">{t("general.saved")}</span>}
          </div>
        </form>
      </SettingsCard>
    </div>
  );
}
