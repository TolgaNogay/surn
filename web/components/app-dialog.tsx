"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconBox, DIconChevronDown, DIconChevronUpDown, DIconDatabase, DIconFolderGit, DIconGlobe, DIconPlus, DIconTrash } from "@dokedu/icons/react";
import { useCallback, useEffect, useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { ServiceIcon } from "@/components/service-icon";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { api, type AppInput, type GitConnection, type GitHubRepo, type ResourceCatalogItem } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

/** "https://github.com/ada/Yeni_Site.git" suggests "yeni-site". */
const suggestName = (repo: string) =>
  (repo.trim().replace(/\/+$/, "").replace(/\.git$/, "").split("/").slice(3).at(-1) ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

const defaultDockerImage = "nginx:alpine";
const defaultComposeYaml = "services:\n  app:\n    image: nginx:alpine\n    restart: unless-stopped\n";
const defaultDockerfile = "FROM nginx:alpine\nEXPOSE 80\n";
const defaultPrimaryService = "app";
const envKeyPlaceholder = "KEY";
const envValuePlaceholder = "value";
const devDomainProviders = ["sslip.io", "nip.io", "traefik.me"] as const;

/** Returns true only for a routable IPv4 address, not loopback/private/link-local space. */
export function isPublicIPv4(value: string) {
  const parts = value.trim().split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [first, second] = parts;
  return first !== 10 && first !== 127 && first !== 169 && !(first === 172 && second >= 16 && second <= 31) && !(first === 192 && second === 168);
}

type Props = {
  environmentId: number;
  template?: ResourceCatalogItem;
  connection?: GitConnection | null;
  publicIpv4?: string;
  onClose: () => void;
  onSaved: (id: number) => void;
};

/** Adds an app, database, Docker resource, or 1-click service to an environment. */
export function AppDialog({ environmentId, template, connection, publicIpv4 = "", onClose, onSaved }: Props) {
  const t = useText();
  const sourceType = template?.sourceType ?? "git";
  const isTemplate = !!template && (template.kind !== "application" || sourceType !== "git");
  const needsSSH = !!template?.requiresSsh;
  const { data: sshKeys } = useLoaded(useCallback(() => (needsSSH ? api.sshKeys() : Promise.resolve([])), [needsSSH]));
  const externalGit = template?.id === "gitlab-app" || template?.id === "gitea-app";
  const { data: githubData } = useLoaded(
    useCallback(
      () => (sourceType === "git" && !needsSSH && !externalGit ? api.githubIntegrations() : Promise.resolve({ items: [], oauthConfigured: false })),
      [sourceType, needsSSH, externalGit],
    ),
  );
  const [githubId, setGithubId] = useState("");
  const [githubRepos, setGithubRepos] = useState<GitHubRepo[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState("");

  const effectiveGithubId =
    githubId ||
    (githubData?.items.length
      ? (() => {
          const saved = typeof window !== "undefined" ? window.localStorage.getItem("surn.lastGithubId") : "";
          if (saved && githubData.items.some((g) => String(g.id) === saved)) return saved;
          return String(githubData.items[0].id);
        })()
      : "");

  useEffect(() => {
    if (!effectiveGithubId) return;
    let active = true;
    api
      .githubIntegrationRepos(Number(effectiveGithubId))
      .then((list) => {
        if (active) setGithubRepos(list);
      })
      .catch(() => {
        if (active) setGithubRepos([]);
      });
    return () => {
      active = false;
    };
  }, [effectiveGithubId]);

  const [repo, setRepo] = useState(template?.repository ?? "");
  const [typedName, setTypedName] = useState<string>();
  const [description, setDescription] = useState("");
  const [branch, setBranch] = useState("");
  const [port, setPort] = useState(String(template?.defaultPort ?? 3000));
  const [domain, setDomain] = useState("");
  const [domainProtocol, setDomainProtocol] = useState<"https" | "http">("https");
  const [sshKeyId, setSshKeyId] = useState("0");
  const [serverId, setServerId] = useState("0");
  const { data: serverNodes } = useLoaded(
    useCallback(() => api.serverNodes().catch(() => []), []),
  );
  const remoteServers = (serverNodes ?? []).filter((n) => !n.isLocal);
  const [image, setImage] = useState(template?.image ?? (sourceType === "image" ? defaultDockerImage : ""));
  const [command, setCommand] = useState(template?.command ?? "");
  const [composeYaml, setComposeYaml] = useState(
    template?.composeYaml ?? (sourceType === "compose" ? defaultComposeYaml : sourceType === "dockerfile" ? defaultDockerfile : ""),
  );
  const [primaryService, setPrimaryService] = useState(template?.primaryService ?? (sourceType === "compose" ? defaultPrimaryService : ""));
  const [deployNow, setDeployNow] = useState(template ? template.kind !== "application" : false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customEnv, setCustomEnv] = useState<{ key: string; value: string }[]>([]);

  const suggested = sourceType === "git" ? suggestName(repo) : (template?.id ?? "");
  const name = typedName ?? suggested;

  const isCustomCompose = template?.id === "docker-compose";
  const isCustomImage = template?.id === "docker-image";
  const isDockerfile = sourceType === "dockerfile";
  const isDatabase = template?.kind === "database";
  const isOneClick = !!template && (template.kind === "service" || template.kind === "database");
  const isLocalHost = domain.trim().toLowerCase().endsWith(".localhost");

  function generateDomain(provider: (typeof devDomainProviders)[number]) {
    const slug = (name || "app").replace(/[^a-z0-9-]/gi, "-").toLowerCase();
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const hostIp = publicIpv4 || (/^\d+\.\d+\.\d+\.\d+$/.test(window.location.hostname) ? window.location.hostname : "127.0.0.1");
    setDomain(`${slug}-${rand}.${hostIp}.${provider}`);
    setDomainProtocol(isPublicIPv4(hostIp) ? "https" : "http");
  }

  async function submit() {
    const parsedPort = /^\d{1,9}$/.test(port.trim()) ? Number(port) : -1;
    const envMap: Record<string, string> = {};
    for (const pair of customEnv) {
      const k = pair.key.trim();
      if (k) envMap[k] = pair.value;
    }

    if (!template || sourceType === "git") {
      const input: AppInput = {
        name,
        description,
        repo,
        branch,
        domain,
        port: parsedPort,
      };
      if (template) {
        input.kind = template.kind;
        input.sourceType = template.sourceType;
        input.templateId = template.id;
        input.healthMode = template.healthMode;
      }
      if (Number(sshKeyId) > 0) input.sshKeyId = Number(sshKeyId);
      if (Number(serverId) > 0) input.serverId = Number(serverId);
      if (deployNow) input.deployNow = true;
      if (domain.trim() && (isLocalHost || domainProtocol === "http")) input.domainHttp = true;
    if (Number(serverId) > 0) input.serverId = Number(serverId);
      if (Object.keys(envMap).length > 0) input.env = envMap;
      onSaved((await api.createApp(environmentId, input)).id);
      return;
    }

    const input: AppInput = {
      name,
      description: description.trim() || template.description,
      repo: "",
      branch: "",
      domain,
      port: parsedPort,
      kind: template.kind,
      sourceType: template.sourceType,
      templateId: template.id,
      healthMode: template.healthMode,
      deployNow,
    };
    if (domain.trim() && (isLocalHost || domainProtocol === "http")) input.domainHttp = true;
    if (Number(serverId) > 0) input.serverId = Number(serverId);
    if (Object.keys(envMap).length > 0) input.env = envMap;
    if (sourceType === "image") {
      input.image = image;
      if (command.trim()) input.command = command.trim();
    } else if (sourceType === "compose") {
      if (composeYaml.trim()) input.composeYaml = composeYaml;
      if (primaryService.trim()) input.primaryService = primaryService.trim();
    } else if (sourceType === "dockerfile") {
      input.composeYaml = composeYaml;
    }
    onSaved((await api.createApp(environmentId, input)).id);
  }

  const plain = { autoComplete: "off", autoCapitalize: "none", spellCheck: false } as const;
  const sshOptions: [string, string][] = [["0", t("ssh.none")]];
  for (const key of sshKeys ?? []) {
    sshOptions.push([String(key.id), `${key.name} (${key.fingerprint})`]);
  }

  const icon = template?.kind === "database" ? DIconDatabase : isOneClick ? DIconBox : DIconFolderGit;
  const title = template ? template.name : t("resource.new");
  const subtitle = template ? template.description : t("resource.newText");

  const hostIpLabel = publicIpv4 || "127.0.0.1";

  const domainField = (errors: Record<string, string>) => (
    <>
      {remoteServers.length > 0 && (
        <div className="space-y-1.5 text-sm">
          <span className="font-medium">{t("resource.targetServer")}</span>
          <ChoiceMenu
            label={t("resource.targetServer")}
            className="flex h-10 w-full"
            value={serverId}
            options={[
              ["0", t("resource.localServer")],
              ...remoteServers.map((s) => [String(s.id), s.name] as [string, string]),
            ]}
            onChange={setServerId}
          />
        </div>
      )}
      {!isDatabase && (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="domain">{t("resource.domainOptional")}</Label>
        <Menu.Root>
          <Menu.Trigger render={<Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" />}>
            <DIconGlobe className="size-3.5" />
            <span>{t("domain.generate")}</span>
            <DIconChevronUpDown className="size-3.5" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner align="end" sideOffset={4} className="z-50 outline-none">
              <Menu.Popup className={`min-w-44 ${menuPopup}`}>
                {devDomainProviders.map((provider) => (
                  <Menu.Item key={provider} className={menuRow} onClick={() => generateDomain(provider)}>
                    <DIconGlobe className="size-4 text-muted-foreground" />
                    <span>{provider}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{hostIpLabel}</span>
                  </Menu.Item>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>
      <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-2">
        <ChoiceMenu
          label={t("domain.protocol")}
          className="h-10 w-full"
          disabled={isLocalHost}
          value={isLocalHost ? "http" : domainProtocol}
          options={[
            ["https", "https"],
            ["http", "http"],
          ]}
          onChange={(v) => setDomainProtocol(v === "http" ? "http" : "https")}
        />
        <Input
          id="domain"
          name="domain"
          aria-label={t("resource.domainOptional")}
          aria-invalid={errors.domain ? true : undefined}
          aria-describedby="domain-note"
          placeholder={t("resource.domainExample")}
          inputMode="url"
          {...plain}
          className="h-10 px-3"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
        />
      </div>
      <p id="domain-note" className={`text-xs ${errors.domain ? "text-destructive" : "text-muted-foreground"}`}>
        {errors.domain || t("resource.domainHint")}
      </p>
    </div>
      )}
    </>
  );

  return (
    <FormDialog
      wide={!!template}
      deletion={connection ? {
        label: t("gitSetup.disconnect"),
        run: async () => {
          await api.disconnectGit(connection.provider);
          onClose();
        },
      } : undefined}
      icon={icon}
      headerIcon={template ? <ServiceIcon id={template.id} category={template.category} /> : undefined}
      text={subtitle}
      title={title}
      submitLabel={t("action.add")}
      onSubmit={submit}
      onClose={onClose}
    >
      {(errors) => (
        <>
          {sourceType === "git" && (
            <>
              {!needsSSH && githubData && githubData.items.length > 0 && (
                <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                  <div className="space-y-1.5 text-sm">
                    <span className="font-medium">{t("resource.githubAccount")}</span>
                    <ChoiceMenu
                      label={t("resource.githubAccount")}
                      className="flex h-10 w-full"
                      value={effectiveGithubId}
                      options={[
                        ["", t("resource.githubChooseAccount")],
                        ...githubData.items.map((g) => [String(g.id), g.account ? `${g.name} (@${g.account})` : g.name] as [string, string]),
                      ]}
                      onChange={(id) => {
                        setGithubId(id);
                        setSelectedRepoId("");
                        if (typeof window !== "undefined") {
                          if (id) window.localStorage.setItem("surn.lastGithubId", id);
                          else window.localStorage.removeItem("surn.lastGithubId");
                        }
                        if (!id) setGithubRepos([]);
                      }}
                    />
                  </div>
                  {effectiveGithubId && (
                    <div className="space-y-1.5 text-sm">
                      <span className="font-medium">{t("resource.githubRepo")}</span>
                      <ChoiceMenu
                        label={t("resource.githubRepo")}
                        className="flex h-10 w-full"
                        value={selectedRepoId}
                        options={[
                          ["", t("resource.githubChooseRepo")],
                          ...githubRepos.map((rp) => [
                            String(rp.id),
                            rp.private ? `${rp.fullName} (${t("githubInt.private")})` : rp.fullName,
                          ] as [string, string]),
                        ]}
                        onChange={(rid) => {
                          setSelectedRepoId(rid);
                          const found = githubRepos.find((r) => String(r.id) === rid);
                          if (found) {
                            setRepo(found.cloneUrl);
                            if (found.defaultBranch) setBranch(found.defaultBranch);
                          }
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
              <Field
                name="repo"
                label={t("resource.repo")}
                placeholder={externalGit ? `${connection?.origin ?? (template?.id === "gitlab-app" ? "https://gitlab.com" : "https://codeberg.org")}/user/repo.git` : t("resource.repoExample")}
                hint={connection ? `@${connection.account} · ${connection.origin}` : undefined}
                inputMode="url"
                required
                {...plain}
                error={errors.repo}
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
              />
              {needsSSH && (
                <div className="space-y-1.5 text-sm">
                  <span className="font-medium">{t("ssh.keyForApp")}</span>
                  <ChoiceMenu
                    label={t("ssh.keyForApp")}
                    className="flex h-10 w-full"
                    value={sshKeyId}
                    options={sshOptions}
                    onChange={setSshKeyId}
                  />
                </div>
              )}
              <Field
                name="name"
                label={t("resource.name")}
                required
                {...plain}
                error={errors.name}
                value={name}
                onChange={(e) => setTypedName(e.target.value)}
              />
              <div className="grid grid-cols-2 items-start gap-4">
                <Field
                  name="branch"
                  label={t("resource.branch")}
                  placeholder={t("resource.branchDefault")}
                  {...plain}
                  error={errors.branch}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                />
                <Field
                  name="port"
                  label={t("resource.port")}
                  inputMode="numeric"
                  required
                  {...plain}
                  error={errors.port}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
            </>
          )}

          {sourceType === "image" && (
            <>
              <Field
                name="image"
                label={t("resource.image")}
                placeholder={t("resource.imagePlaceholder")}
                required
                {...plain}
                error={errors.image}
                value={image}
                onChange={(e) => setImage(e.target.value)}
              />
              <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-start gap-4">
                <Field
                  name="name"
                  label={t("resource.name")}
                  required
                  {...plain}
                  error={errors.name}
                  value={name}
                  onChange={(e) => setTypedName(e.target.value)}
                />
                <Field
                  name="port"
                  label={t("resource.port")}
                  inputMode="numeric"
                  required
                  {...plain}
                  error={errors.port}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
              {isCustomImage && (
                <Field
                  name="command"
                  label={t("resource.commandOptional")}
                  placeholder={t("resource.commandPlaceholder")}
                  {...plain}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                />
              )}
            </>
          )}

          {isDockerfile && (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-start gap-4">
                <Field
                  name="name"
                  label={t("resource.name")}
                  required
                  {...plain}
                  error={errors.name}
                  value={name}
                  onChange={(e) => setTypedName(e.target.value)}
                />
                <Field
                  name="port"
                  label={t("resource.port")}
                  inputMode="numeric"
                  required
                  {...plain}
                  error={errors.port}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
              <Field
                name="composeYaml"
                label={t("resource.dockerfile")}
                multiline={6}
                required
                {...plain}
                className="font-mono text-xs"
                error={errors.composeYaml}
                value={composeYaml}
                onChange={(e) => setComposeYaml(e.target.value)}
              />
            </>
          )}

          {sourceType === "compose" && (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-start gap-4">
                <Field
                  name="name"
                  label={t("resource.name")}
                  required
                  {...plain}
                  error={errors.name}
                  value={name}
                  onChange={(e) => setTypedName(e.target.value)}
                />
                <Field
                  name="port"
                  label={t("resource.port")}
                  inputMode="numeric"
                  required
                  {...plain}
                  error={errors.port}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                />
              </div>
              {(isCustomCompose || showAdvanced) && (
                <>
                  <Field
                    name="composeYaml"
                    label={t("resource.composeYaml")}
                    multiline={7}
                    required
                    {...plain}
                    className="font-mono text-xs"
                    error={errors.composeYaml}
                    value={composeYaml}
                    onChange={(e) => setComposeYaml(e.target.value)}
                  />
                  <Field
                    name="primaryService"
                    label={t("resource.primaryService")}
                    placeholder={t("resource.primaryServicePlaceholder")}
                    {...plain}
                    value={primaryService}
                    onChange={(e) => setPrimaryService(e.target.value)}
                  />
                </>
              )}
            </>
          )}

          {domainField(errors)}

          {isOneClick && (
            <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
              <p>{t("resource.provisionNote")}</p>
              {template.volumes && template.volumes.length > 0 && (
                <p className="font-mono">{t("resource.volumesIncluded", { volumes: template.volumes.join(", ") })}</p>
              )}
            </div>
          )}

          <div className="rounded-lg border">
            <button
              type="button"
              onClick={() => setShowAdvanced((cur) => !cur)}
              className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              <span>{t("resource.advanced")}</span>
              <DIconChevronDown className={`size-4 transition-transform ${showAdvanced ? "rotate-180" : ""}`} />
            </button>
            {showAdvanced && (
              <div className="space-y-3 border-t p-3">
                <Field
                  name="description"
                  label={t("projects.description")}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                {sourceType === "image" && !isCustomImage && (
                  <Field
                    name="command"
                    label={t("resource.commandOptional")}
                    placeholder={t("resource.commandPlaceholder")}
                    {...plain}
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                  />
                )}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">{t("resource.envOverrides")}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs"
                      onClick={() => setCustomEnv((prev) => [...prev, { key: "", value: "" }])}
                    >
                      <DIconPlus className="size-3.5" />
                      {t("resource.envAdd")}
                    </Button>
                  </div>
                  {customEnv.map((pair, idx) => (
                    <div key={idx} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
                      <Input
                        placeholder={envKeyPlaceholder}
                        {...plain}
                        className="h-9 font-mono text-xs"
                        value={pair.key}
                        onChange={(e) =>
                          setCustomEnv((prev) => prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)))
                        }
                      />
                      <Input
                        placeholder={envValuePlaceholder}
                        {...plain}
                        className="h-9 font-mono text-xs"
                        value={pair.value}
                        onChange={(e) =>
                          setCustomEnv((prev) => prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)))
                        }
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t("action.confirmDelete")}
                        onClick={() => setCustomEnv((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <DIconTrash className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {isTemplate && (
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={deployNow}
                onChange={(e) => setDeployNow(e.target.checked)}
                className="size-4 rounded border-input accent-primary"
              />
              <span>{t("resource.deployNow")}</span>
            </label>
          )}
        </>
      )}
    </FormDialog>
  );
}
