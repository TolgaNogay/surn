"use client";

import {
  DIconCheck, DIconCopy, DIconKey, DIconLink, DIconPlus, DIconShield, DIconShieldAlert, DIconTrash, DIconUsers,
} from "@dokedu/icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { FormError } from "@/components/auth-shell";
import { copyToClipboard } from "@/lib/clipboard";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { PageSkeleton } from "@/components/page-skeleton";
import { PhotoCrop } from "@/components/photo-crop";
import { SearchInput } from "@/components/search-input";
import { SettingsCard } from "@/components/settings-card";
import { Table } from "@/components/table";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Label } from "@/components/ui/label";
import { api, toApiError, type ApiError, type TeamOverview } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";
import { fieldTexts, type Key } from "@/lib/text";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp";
const EMAIL_PLACEHOLDER = "teammate@example.com";
const DEFAULT_SCOPE_MEMBER = "team:read";
const DEFAULT_SCOPE_ADMIN = "team:admin, resources:write, team:read";

const TEAM_TABS: { href: string; label: Key }[] = [
  { href: "/team", label: "section.general" },
  { href: "/team/members", label: "menu.members" },
  { href: "/team/audit-log", label: "security.audit" },
  { href: "/team/image-scanning", label: "menu.settingsImageScanning" },
  { href: "/team/admin", label: "team.adminView" },
];

function TeamShell({
  title,
  teamName,
  children,
}: {
  title: string;
  teamName?: string;
  children: ReactNode;
}) {
  const t = useText();
  const path = usePathname();
  return (
    <div className="space-y-6">
      <PageHeader above={teamName || t("menu.team")} title={title} />
      <nav aria-label={t("menu.team")} className="flex flex-wrap gap-1.5 border-b pb-3">
        {TEAM_TABS.map((tab) => {
          const active = path === tab.href || (tab.href === "/team/members" && path === "/team/invites");
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                buttonVariants({ variant: active ? "secondary" : "ghost", size: "sm" }),
                active && "font-semibold",
              )}
            >
              {t(tab.label)}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}

export function TeamGeneralPage() {
  const t = useText();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data, error, reload } = useLoaded(useCallback(() => api.team(), []));

  const [name, setName] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [mcp, setMcp] = useState<boolean | null>(null);
  const [buildFallback, setBuildFallback] = useState<"deployment" | "dedicated" | "disabled" | null>(null);
  const [twoFactor, setTwoFactor] = useState<"optional" | "required" | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const team = data.team;
  const curName = name ?? team.name;
  const curDesc = description ?? team.description;
  const curMcp = mcp ?? team.mcpEnabled;
  const curFallback = buildFallback ?? team.buildFallback;
  const curTwoFactor = twoFactor ?? team.twoFactorPolicy;
  const dirty =
    curName !== team.name ||
    curDesc !== team.description ||
    curMcp !== team.mcpEnabled ||
    curFallback !== team.buildFallback ||
    curTwoFactor !== team.twoFactorPolicy;
  const fields = fieldTexts(t, failure?.fields);
  const avatarSrc = team.avatar ? `/api/team/avatar?v=${encodeURIComponent(team.avatar)}` : "";
  const initial = (team.name.trim()[0] || "R").toUpperCase();

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSaved(false);
    setFailure(null);
    try {
      await api.saveTeam({
        name: curName,
        description: curDesc,
        mcpEnabled: curMcp,
        buildFallback: curFallback,
        twoFactorPolicy: curTwoFactor,
      });
      await reload();
      setName(null);
      setDescription(null);
      setMcp(null);
      setBuildFallback(null);
      setTwoFactor(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) setCropFile(file);
  }

  async function removeAvatar() {
    setBusy(true);
    try {
      await api.deleteTeamAvatar();
      await reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <TeamShell title={t("section.general")} teamName={team.name}>
      <SettingsCard title={t("section.general")}>
        <form onSubmit={(e) => void save(e)} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="team-avatar-input">{t("team.avatar")}</Label>
            <div className="flex flex-wrap items-center gap-4">
              <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border bg-muted/50 text-base font-semibold">
                {avatarSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarSrc} alt={team.name} className="size-full object-cover" />
                ) : (
                  initial
                )}
              </span>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    id="team-avatar-input"
                    type="file"
                    accept={AVATAR_ACCEPT}
                    className="sr-only"
                    tabIndex={-1}
                    onChange={pickFile}
                  />
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
                    {t("projects.iconBrowse")}
                  </Button>
                  {avatarSrc && (
                    <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void removeAvatar()}>
                      <DIconTrash className="size-4" />
                      {t("profile.remove")}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{t("team.avatarHint")}</p>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field name="name" label={t("resource.name")} required error={fields.name} value={curName} onChange={(e) => setName(e.target.value)} />
            <Field name="description" label={t("projects.description")} error={fields.description} value={curDesc} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="space-y-1.5 text-sm">
            <span className="font-medium">{t("team.mcpServer")}</span>
            <ChoiceMenu
              label={t("team.mcpServer")}
              className="flex h-10 w-full"
              value={curMcp ? "enabled" : "disabled"}
              options={[
                ["enabled", t("team.mcpEnabled")],
                ["disabled", t("team.mcpDisabled")],
              ]}
              onChange={(v) => setMcp(v === "enabled")}
            />
          </div>

          <div className="space-y-1.5 text-sm">
            <span className="font-medium">{t("team.buildFallback")}</span>
            <ChoiceMenu
              label={t("team.buildFallback")}
              className="flex h-10 w-full"
              value={curFallback}
              options={[
                ["deployment", t("team.buildFallbackDeployment")],
                ["dedicated", t("team.buildFallbackDedicated")],
                ["disabled", t("team.buildFallbackDisabled")],
              ]}
              onChange={(v) => setBuildFallback(v as typeof curFallback)}
            />
          </div>

          <div className="space-y-1.5 text-sm">
            <span className="font-medium">{t("team.twoFactor")}</span>
            <ChoiceMenu
              label={t("team.twoFactor")}
              className="flex h-10 w-full"
              value={curTwoFactor}
              options={[
                ["optional", t("team.twoFactorOptional")],
                ["required", t("team.twoFactorRequired")],
              ]}
              onChange={(v) => setTwoFactor(v as typeof curTwoFactor)}
            />
            <p className="text-xs text-muted-foreground">{t("team.twoFactorPolicyHint")}</p>
          </div>

          <FormError problem={Object.keys(fields).length === 0 ? failure : null} />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!dirty || busy}>{t("action.save")}</Button>
            {saved && <span role="status" className="text-sm text-muted-foreground">{t("general.saved")}</span>}
          </div>
        </form>
      </SettingsCard>

      <SettingsCard title={t("section.danger")} className="border-destructive/30">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">{t("team.dangerRootNotice")}</p>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive">
            <DIconShieldAlert className="size-4" />
            {t("team.rootProtected")}
          </span>
        </div>
      </SettingsCard>

      {cropFile && (
        <PhotoCrop
          file={cropFile}
          rounded={false}
          onClose={() => setCropFile(null)}
          onSave={async (blob) => {
            await api.setTeamAvatar(blob);
            setCropFile(null);
            await reload();
          }}
        />
      )}
    </TeamShell>
  );
}

export function TeamMembersPage({ focusInvites = false }: { focusInvites?: boolean }) {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.team(), []));
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member">("member");
  const [scopes, setScopes] = useState(DEFAULT_SCOPE_MEMBER);
  const [editingScopes, setEditingScopes] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const members = data.members.filter((m) => {
    if (roleFilter !== "all" && m.role !== roleFilter) return false;
    return matches(`${m.name} ${m.email} ${m.role}`, query);
  });
  const fields = fieldTexts(t, failure?.fields);

  async function createInvite(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setBusy(true);
    try {
      await api.createTeamInvite({ email, role: inviteRole, scopes });
      setEmail("");
      await reload();
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite(id: number, token: string) {
    try {
      if (!(await copyToClipboard(`${window.location.origin}/register?invite=${token}`))) throw new Error("copy failed");
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      // Ignore clipboard failures in headless environments.
    }
  }

  return (
    <TeamShell title={t(focusInvites ? "menu.invites" : "menu.members")} teamName={data.team.name}>
      <SettingsCard title={t("menu.members")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 basis-full sm:basis-60 sm:flex-1">
            <SearchInput label={t("team.searchMembers")} value={query} onChange={setQuery} />
          </div>
          <ChoiceMenu
            label={t("team.allRoles")}
            value={roleFilter}
            options={[
              ["all", t("team.allRoles")],
              ["owner", t("team.roleOwner")],
              ["admin", t("team.roleAdmin")],
              ["member", t("team.roleMember")],
            ]}
            onChange={setRoleFilter}
          />
        </div>

        <Table headings={[t("resource.name"), t("register.email"), t("team.role"), t("menu.security"), t("overview.actions")]}>
          {members.map((m) => (
            <tr key={m.isOwner ? "owner" : m.id} className="whitespace-nowrap *:px-4 *:py-3">
              <td className="font-medium">
                <span className="inline-flex items-center gap-2">
                  <span>{m.name}</span>
                  {m.isOwner && (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                      {t("team.you")}
                    </span>
                  )}
                </span>
              </td>
              <td className="text-muted-foreground">{m.email}</td>
              <td>
                <span className="rounded border bg-muted/40 px-2 py-0.5 text-xs font-medium capitalize">
                  {m.role === "owner" ? t("team.roleOwner") : m.role === "admin" ? t("team.roleAdmin") : t("team.roleMember")}
                </span>
              </td>
              <td>
                <DIconShield className={`size-4 ${m.twoFactor ? "text-emerald-500" : "text-muted-foreground/40"}`} />
              </td>
              <td>
                {!m.isOwner ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await api.deleteTeamMember(m.id);
                      await reload();
                    }}
                  >
                    <DIconTrash className="size-4" />
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">{"—"}</span>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </SettingsCard>

      <SettingsCard title={t("team.inviteMember")}>
        {!data.emailConfigured && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <p className="font-semibold">{t("team.emailNotConfiguredTitle")}</p>
            <p className="mt-0.5 opacity-90">{t("team.emailNotConfiguredText")}</p>
          </div>
        )}

        <form onSubmit={(e) => void createInvite(e)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
            <Field
              name="email"
              label={t("register.email")}
              placeholder={EMAIL_PLACEHOLDER}
              required
              error={fields.email}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <div className="space-y-2 text-sm">
              <span className="block font-medium leading-none">{t("team.role")}</span>
              <ChoiceMenu
                label={t("team.role")}
                className="flex h-10 w-full"
                value={inviteRole}
                options={[
                  ["member", t("team.roleMember")],
                  ["admin", t("team.roleAdmin")],
                ]}
                onChange={(v) => {
                  const r = v === "admin" ? "admin" : "member";
                  setInviteRole(r);
                  setScopes(r === "admin" ? DEFAULT_SCOPE_ADMIN : DEFAULT_SCOPE_MEMBER);
                }}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="lg" onClick={() => setEditingScopes(true)}>
                <DIconKey className="size-4" />
                {t("team.scopes")}
              </Button>
              <Button type="submit" size="lg" disabled={busy}>
                <DIconPlus className="size-4" />
                {t("team.generateLink")}
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t("team.scopesSummary", { scopes })}</p>
        </form>

        {data.invites.length > 0 && (
          <div className="divide-y rounded-xl border">
            {data.invites.map((inv) => {
              const accepted = (inv.acceptedAt ?? 0) > 0;
              return (
                <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{inv.email}</p>
                      <span
                        className={
                          accepted
                            ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                            : "rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                        }
                      >
                        {t(accepted ? "team.inviteAccepted" : "team.invitePending")}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{`${inv.role} · ${inv.scopes}`}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!accepted && (
                      <Button type="button" size="sm" variant="outline" onClick={() => void copyInvite(inv.id, inv.token)}>
                        {copiedId === inv.id ? <DIconCheck className="size-4 text-primary" /> : <DIconLink className="size-4" />}
                        {t(copiedId === inv.id ? "twoFactor.copied" : "twoFactor.copy")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await api.deleteTeamInvite(inv.id);
                        await reload();
                      }}
                    >
                      <DIconTrash className="size-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SettingsCard>

      {editingScopes && (
        <FormDialog
          icon={DIconKey}
          title={t("team.scopes")}
          text={t("team.scopesText")}
          submitLabel={t("action.save")}
          onClose={() => setEditingScopes(false)}
          onSubmit={async () => setEditingScopes(false)}
        >
          {() => (
            <Field name="scopes" label={t("team.scopes")} value={scopes} onChange={(e) => setScopes(e.target.value)} />
          )}
        </FormDialog>
      )}
    </TeamShell>
  );
}

export function TeamAuditPage() {
  const t = useText();
  const { language } = useLanguage();
  const { data: logs, error, reload } = useLoaded(useCallback(() => api.auditLogs(), []));
  const { data: teamData } = useLoaded(useCallback(() => api.team(), []));
  const [query, setQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const nowSec = useMemo(() => {
    const latest = logs?.[0]?.createdAt ?? 0;
    return latest > 0 ? latest + 60 : 1735000000;
  }, [logs]);

  if (error && !logs) return <LoadError problem={error} onRetry={reload} />;
  if (!logs) return <PageSkeleton rows={4} />;

  const actions = Array.from(new Set(logs.map((l) => l.action)));
  const shown = logs.filter((entry) => {
    if (actionFilter !== "all" && entry.action !== actionFilter) return false;
    return matches(`${entry.action} ${entry.target} ${entry.detail} ${entry.ip}`, query);
  });

  async function copyRow(key: string, text: string) {
    try {
      if (!(await copyToClipboard(text))) throw new Error("copy failed");
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1200);
    } catch {
      // Ignore clipboard error.
    }
  }

  return (
    <TeamShell title={t("security.audit")} teamName={teamData?.team.name}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 basis-full sm:basis-60 sm:flex-1">
          <SearchInput label={t("team.searchActivity")} value={query} onChange={setQuery} />
        </div>
        <ChoiceMenu
          label={t("team.allActions")}
          value={actionFilter}
          options={[["all", t("team.allActions")], ...actions.map((a): [string, string] => [a, a])]}
          onChange={setActionFilter}
        />
      </div>

      <Table headings={[t("team.actor"), t("team.activity"), t("team.source"), t("team.time")]}>
        {shown.map((entry) => (
          <tr key={entry.id} className="*:px-4 *:py-3">
            <td className="text-xs">
              <p className="font-medium">{teamData?.members[0]?.name ?? "admin"}</p>
              <p className="text-muted-foreground">{entry.ip}</p>
            </td>
            <td className="text-xs">
              <p className="font-medium">{`${entry.action}${entry.target ? ` · ${entry.target}` : ""}`}</p>
              {entry.detail && <p className="text-muted-foreground">{entry.detail}</p>}
            </td>
            <td className="text-xs text-muted-foreground">
              <button
                type="button"
                onClick={() => void copyRow(String(entry.id), `${entry.action} ${entry.target} ${entry.detail}`)}
                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] hover:text-foreground"
              >
                {copiedKey === String(entry.id) ? <DIconCheck className="size-3 text-primary" /> : <DIconCopy className="size-3" />}
                {"UI"}
              </button>
            </td>
            <td className="whitespace-nowrap text-xs text-muted-foreground">{timeAgo(entry.createdAt, nowSec, language)}</td>
          </tr>
        ))}
        {shown.length === 0 && (
          <tr>
            <td colSpan={4} className="p-6 text-center text-sm text-muted-foreground">
              {t("monitor.empty")}
            </td>
          </tr>
        )}
      </Table>
    </TeamShell>
  );
}

export function TeamImageScanningPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.team(), []));
  const [scanNew, setScanNew] = useState<boolean | null>(null);
  const [blockPolicy, setBlockPolicy] = useState<string | null>(null);
  const [failPolicy, setFailPolicy] = useState<string | null>(null);
  const [countMedium, setCountMedium] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const team = data.team;
  const curScan = scanNew ?? team.scanNewServers;
  const curBlock = blockPolicy ?? team.scanBlockPolicy;
  const curFail = failPolicy ?? team.scanFailPolicy;
  const curMedium = countMedium ?? team.scanCountMedium;
  const dirty =
    curScan !== team.scanNewServers ||
    curBlock !== team.scanBlockPolicy ||
    curFail !== team.scanFailPolicy ||
    curMedium !== team.scanCountMedium;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSaved(false);
    try {
      await api.saveTeam({
        scanNewServers: curScan,
        scanBlockPolicy: curBlock,
        scanFailPolicy: curFail,
        scanCountMedium: curMedium,
      });
      await reload();
      setScanNew(null);
      setBlockPolicy(null);
      setFailPolicy(null);
      setCountMedium(null);
      setSaved(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <TeamShell title={t("menu.settingsImageScanning")} teamName={team.name}>
      <SettingsCard title={t("scan.rulesTitle")}>
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <div className="space-y-1.5 text-sm">
            <span className="font-medium">{t("team.scanNewServers")}</span>
            <ChoiceMenu
              label={t("team.scanNewServers")}
              className="flex h-10 w-full"
              value={curScan ? "on" : "off"}
              options={[
                ["off", t("domain.off")],
                ["on", t("servers.dockerUp")],
              ]}
              onChange={(v) => setScanNew(v === "on")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5 text-sm">
              <span className="font-medium">{t("scan.blockDeploys")}</span>
              <ChoiceMenu
                label={t("scan.blockDeploys")}
                className="flex h-10 w-full"
                value={curBlock}
                options={[
                  ["default", t("team.useDefaultOff")],
                  ["block", t("scan.blockOn")],
                  ["off", t("domain.off")],
                ]}
                onChange={setBlockPolicy}
              />
            </div>
            <div className="space-y-1.5 text-sm">
              <span className="font-medium">{t("scan.onError")}</span>
              <ChoiceMenu
                label={t("scan.onError")}
                className="flex h-10 w-full"
                value={curFail}
                options={[
                  ["default", t("team.useDefaultDeploy")],
                  ["block", t("scan.blockTheDeploy")],
                ]}
                onChange={setFailPolicy}
              />
            </div>
            <div className="space-y-1.5 text-sm">
              <span className="font-medium">{t("scan.countMedium")}</span>
              <ChoiceMenu
                label={t("scan.countMedium")}
                className="flex h-10 w-full"
                value={curMedium}
                options={[
                  ["default", t("team.useDefaultNo")],
                  ["yes", t("action.confirmDelete")],
                ]}
                onChange={setCountMedium}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!dirty || busy}>{t("action.save")}</Button>
            {saved && <span role="status" className="text-sm text-muted-foreground">{t("general.saved")}</span>}
          </div>
        </form>
      </SettingsCard>

      <SettingsCard title={t("team.ignoredFindings")}>
        <p className="py-6 text-center text-sm text-muted-foreground">{t("team.noIgnoredFindings")}</p>
      </SettingsCard>
    </TeamShell>
  );
}

export function TeamAdminPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.team(), []));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"asc" | "desc">("asc");

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const shown = [...data.members]
    .filter((m) => matches(`${m.name} ${m.email} ${m.role}`, query))
    .sort((a, b) => a.name.localeCompare(b.name) * (sort === "asc" ? 1 : -1));

  return (
    <TeamShell title={t("team.adminView")} teamName={data.team.name}>
      <SettingsCard title={t("team.instanceUsers")}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 basis-full sm:basis-60 sm:flex-1">
            <SearchInput label={t("team.searchUsers")} value={query} onChange={setQuery} />
          </div>
          <ChoiceMenu
            label={t("projects.sort")}
            value={sort}
            options={[
              ["asc", t("team.sortAZ")],
              ["desc", t("team.sortZA")],
            ]}
            onChange={(v) => setSort(v === "desc" ? "desc" : "asc")}
          />
        </div>

        {shown.length > 0 ? (
          <Table headings={[t("resource.name"), t("register.email"), t("team.role"), t("menu.security")]}>
            {shown.map((u) => (
              <tr key={u.isOwner ? "owner" : u.id} className="whitespace-nowrap *:px-4 *:py-3">
                <td className="font-medium">{u.name}</td>
                <td className="text-muted-foreground">{u.email}</td>
                <td className="capitalize">{u.role}</td>
                <td>{u.twoFactor ? t("servers.dockerUp") : t("domain.off")}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <DIconUsers className="size-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">{t("team.noUsersFound")}</p>
          </div>
        )}
      </SettingsCard>
    </TeamShell>
  );
}

export type { TeamOverview };
