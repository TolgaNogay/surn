"use client";

import { DIconCheck, DIconCopy, DIconKey, DIconPlay, DIconSparkles } from "@dokedu/icons/react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { PasswordInput } from "@/components/password-input";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, toApiError, type ApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const EXAMPLE_TOKEN = "surn_your_api_key_here";

type ClientTab = "claude" | "cursor" | "windsurf" | "codex" | "antigravity";

const CLIENT_LOGOS: Record<ClientTab, string> = {
  claude: "/logos/claude.svg",
  cursor: "/logos/cursor.svg",
  windsurf: "/logos/windsurf.svg",
  codex: "/logos/codex.svg",
  antigravity: "/logos/antigravity.svg",
};

function ClientIcon({ tab }: { tab: ClientTab }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={CLIENT_LOGOS[tab]} alt="" width={16} height={16} className="size-4 shrink-0 object-contain" />
  );
}

const MCP_GROUPS = [
  {
    title: "mcp.groupDeploy",
    tools: [
      { name: "trigger_deploy", desc: "mcp.tool.trigger_deploy", args: { app_id: 1 }, runnable: false },
      { name: "rollback_deployment", desc: "mcp.tool.rollback_deployment", args: { app_id: 1, deployment_id: 5 }, runnable: false },
      { name: "get_deployment", desc: "mcp.tool.get_deployment", args: { id: 5 }, runnable: false },
      { name: "list_recent_deployments", desc: "mcp.tool.list_recent_deployments", args: {}, runnable: true },
    ],
  },
  {
    title: "mcp.groupResources",
    tools: [
      { name: "list_projects", desc: "mcp.tool.list_projects", args: {}, runnable: true },
      { name: "list_resources", desc: "mcp.tool.list_resources", args: {}, runnable: true },
      { name: "get_resource", desc: "mcp.tool.get_resource", args: { id: 1 }, runnable: false },
      { name: "get_panel_status", desc: "mcp.tool.get_panel_status", args: {}, runnable: true },
    ],
  },
  {
    title: "mcp.groupContainers",
    tools: [
      { name: "list_containers", desc: "mcp.tool.list_containers", args: {}, runnable: true },
      { name: "container_action", desc: "mcp.tool.container_action", args: { id: "surn-web", action: "restart" }, runnable: false },
      { name: "get_container_logs", desc: "mcp.tool.get_container_logs", args: { id: "surn-web", tail: 50 }, runnable: false },
      { name: "list_addons", desc: "mcp.tool.list_addons", args: {}, runnable: true },
    ],
  },
  {
    title: "mcp.groupLogs",
    tools: [
      { name: "list_mail_domains", desc: "mcp.tool.list_mail_domains", args: {}, runnable: true },
      { name: "verify_mail_dns", desc: "mcp.tool.verify_mail_dns", args: { id: 1 }, runnable: false },
      { name: "list_mailboxes", desc: "mcp.tool.list_mailboxes", args: {}, runnable: true },
      { name: "get_logs", desc: "mcp.tool.get_logs", args: { source: "app" }, runnable: true },
      { name: "list_backup_executions", desc: "mcp.tool.list_backup_executions", args: { app_id: 1 }, runnable: false },
      { name: "list_env_keys", desc: "mcp.tool.list_env_keys", args: { app_id: 1 }, runnable: false },
    ],
  },
] as const;

type MCPToolMeta = (typeof MCP_GROUPS)[number]["tools"][number];

const SAMPLE_PROMPTS = [
  "mcp.prompt1",
  "mcp.prompt2",
  "mcp.prompt3",
] as const;

export function MCPConnectPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [adv, team, keys] = await Promise.all([api.advancedSettings(), api.team(), api.apiKeys()]);
      return { adv, team: team.team, keyCount: keys.keys.length };
    }, []),
  );
  const [token, setToken] = useState("");
  const [clientTab, setClientTab] = useState<ClientTab>("claude");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toolSearch, setToolSearch] = useState("");
  const [selectedTool, setSelectedTool] = useState<MCPToolMeta>(MCP_GROUPS[1].tools[0]);
  const [toolOutput, setToolOutput] = useState<string | null>(null);
  const [runningTool, setRunningTool] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const { adv, team, keyCount } = data;
  const enabled = adv.mcpServer === "enabled" && team.mcpEnabled;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://panel.example.com";
  const endpoint = `${origin}/mcp`;
  const effectiveToken = token.trim() || EXAMPLE_TOKEN;

  const claudeCli = `claude mcp add --transport http surn ${endpoint} --header "Authorization: Bearer ${effectiveToken}"`;
  const jsonConfig = JSON.stringify(
    {
      mcpServers: {
        surn: {
          type: "http",
          url: endpoint,
          headers: {
            Authorization: `Bearer ${effectiveToken}`,
          },
        },
      },
    },
    null,
    2,
  );
  const codexToml = `[mcp_servers.surn]\nurl = "${endpoint}"\nbearer_token_env_var = "SURN_API_KEY"`;

  async function copy(key: string, value: string) {
    try {
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      // Ignore clipboard failures.
    }
  }

  async function toggleMCP(next: boolean) {
    setBusy(true);
    setFailure(null);
    setTestResult(null);
    try {
      await Promise.all([
        api.saveAdvancedSettings({
          ...adv,
          mcpServer: next ? "enabled" : "disabled",
        }),
        api.saveTeam({ mcpEnabled: next }),
      ]);
      await reload();
    } catch (e) {
      setFailure(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function testHandshake() {
    setTesting(true);
    setTestResult(null);
    const started = performance.now();
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token.trim()) {
        headers.Authorization = `Bearer ${token.trim()}`;
      }
      const res = await fetch("/mcp", {
        method: "POST",
        credentials: token.trim() ? "omit" : "include",
        headers,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      });
      const ms = Math.round(performance.now() - started);
      if (!res.ok) {
        setTestResult({ ok: false, detail: `HTTP ${res.status}` });
        return;
      }
      const body = (await res.json()) as { result?: { tools?: unknown[] }; error?: { message?: string } };
      if (body.error) {
        setTestResult({ ok: false, detail: body.error.message || "RPC error" });
        return;
      }
      const count = body.result?.tools?.length ?? 0;
      setTestResult({ ok: true, detail: t("mcp.testOk", { count: String(count), ms: String(ms) }) });
    } catch (e) {
      setTestResult({ ok: false, detail: e instanceof Error ? e.message : "Failed" });
    } finally {
      setTesting(false);
    }
  }

  async function runSelectedTool() {
    setRunningTool(true);
    setToolOutput(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token.trim()) {
        headers.Authorization = `Bearer ${token.trim()}`;
      }
      const res = await fetch("/mcp", {
        method: "POST",
        credentials: token.trim() ? "omit" : "include",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: selectedTool.name, arguments: selectedTool.args },
        }),
      });
      const json = (await res.json()) as unknown;
      setToolOutput(JSON.stringify(json, null, 2));
    } catch (e) {
      setToolOutput(e instanceof Error ? e.message : "Failed");
    } finally {
      setRunningTool(false);
    }
  }

  const toolCallSnippet = JSON.stringify(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: selectedTool.name, arguments: selectedTool.args },
    },
    null,
    2,
  );
  const tq = toolSearch.trim().toLowerCase();

  return (
    <div className="space-y-6">
      <FormError problem={failure} />

      <SettingsCard title={t("mcp.title")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={
                  enabled
                    ? "rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
                    : "rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground"
                }
              >
                {t(enabled ? "mcp.statusActive" : "mcp.statusInactive")}
              </span>
              <code className="rounded-md border bg-muted/60 px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {endpoint}
              </code>
              <Button type="button" size="xs" variant="ghost" onClick={() => void copy("endpoint", endpoint)}>
                {copiedKey === "endpoint" ? <DIconCheck className="size-3.5 text-primary" /> : <DIconCopy className="size-3.5" />}
              </Button>
              <span className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                {t("mcp.keyCount", { count: String(keyCount) })}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{t("mcp.hint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" disabled={!enabled || testing} onClick={() => void testHandshake()}>
              <DIconPlay className="size-3.5" />
              {t("mcp.testConnection")}
            </Button>
            <Link href="/keys/api" className={buttonVariants({ size: "sm", variant: "outline" })}>
              <DIconKey className="size-3.5" />
              {t("mcp.manageKeys")}
            </Link>
            <Button type="button" size="sm" variant={enabled ? "outline" : "default"} disabled={busy} onClick={() => void toggleMCP(!enabled)}>
              <DIconSparkles className="size-3.5" />
              {t(enabled ? "mcp.disable" : "mcp.enable")}
            </Button>
          </div>
        </div>

        {testResult && (
          <div
            className={
              testResult.ok
                ? "flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
                : "flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            }
          >
            <DIconCheck className="size-4 shrink-0" />
            <span>{testResult.detail}</span>
          </div>
        )}

        <PasswordInput
          name="mcpToken"
          label={t("mcp.tokenInputLabel")}
          placeholder={EXAMPLE_TOKEN}
          hint={t("mcp.tokenInputHint")}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />

        <div className="space-y-3 rounded-xl border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["claude", "Claude Code"],
                  ["cursor", "Cursor"],
                  ["windsurf", "Windsurf"],
                  ["codex", "Codex CLI"],
                  ["antigravity", "Antigravity"],
                ] as const
              ).map(([tab, label]) => (
                <Button
                  key={tab}
                  type="button"
                  size="sm"
                  variant={clientTab === tab ? "secondary" : "ghost"}
                  onClick={() => setClientTab(tab)}
                >
                  <ClientIcon tab={tab} />
                  {label}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  void copy(
                    "setup-prompt",
                    t("mcp.setupPrompt", { endpoint }),
                  )
                }
              >
                {copiedKey === "setup-prompt" ? <DIconCheck className="size-3.5" /> : <DIconCopy className="size-3.5" />}
                {t("mcp.copyPrompt")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  void copy(
                    `tab-${clientTab}`,
                    clientTab === "claude" ? claudeCli : clientTab === "codex" ? codexToml : jsonConfig,
                  )
                }
              >
                {copiedKey === `tab-${clientTab}` ? <DIconCheck className="size-3.5 text-primary" /> : <DIconCopy className="size-3.5" />}
                {t("mcp.copy")}
              </Button>
            </div>
          </div>

          {clientTab === "claude" && (
            <div className="space-y-3">
              <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">{claudeCli}</pre>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">{t("mcp.jsonAlternative")}</span>
                <Button type="button" size="xs" variant="ghost" onClick={() => void copy("json-alt", jsonConfig)}>
                  {copiedKey === "json-alt" ? <DIconCheck className="size-3.5 text-primary" /> : <DIconCopy className="size-3.5" />}
                  {t("mcp.copy")}
                </Button>
              </div>
              <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">{jsonConfig}</pre>
            </div>
          )}

          {(clientTab === "cursor" || clientTab === "windsurf" || clientTab === "antigravity") && (
            <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">{jsonConfig}</pre>
          )}

          {clientTab === "codex" && (
            <div className="space-y-2">
              <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">{codexToml}</pre>
              <p className="font-mono text-[11px] text-muted-foreground">{`export SURN_API_KEY="${effectiveToken}"`}</p>
            </div>
          )}
        </div>
      </SettingsCard>

      <SettingsCard title={t("mcp.promptsTitle")}>
        <div className="grid gap-2.5 md:grid-cols-3">
          {SAMPLE_PROMPTS.map((key) => {
            const text = t(key);
            return (
              <button
                key={key}
                type="button"
                onClick={() => void copy(key, text)}
                className="flex items-start justify-between gap-2 rounded-xl border bg-background px-3.5 py-3 text-left text-xs transition-colors hover:border-primary/40"
              >
                <span className="leading-relaxed text-foreground">{text}</span>
                {copiedKey === key ? (
                  <DIconCheck className="mt-0.5 size-3.5 shrink-0 text-primary" />
                ) : (
                  <DIconCopy className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                )}
              </button>
            );
          })}
        </div>
      </SettingsCard>

      <SettingsCard title={t("mcp.toolsTitle")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="search"
            value={toolSearch}
            onChange={(e) => setToolSearch(e.target.value)}
            placeholder={t("mcp.searchTools")}
            className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-w-52"
          />
        </div>

        <div className="space-y-5">
          {MCP_GROUPS.map((group) => {
            const visibleTools = group.tools.filter(
              (tool) => !tq || tool.name.toLowerCase().includes(tq) || t(tool.desc).toLowerCase().includes(tq),
            );
            if (visibleTools.length === 0) return null;
            return (
              <div key={group.title} className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t(group.title)}</h3>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {visibleTools.map((tool) => {
                    const active = selectedTool.name === tool.name;
                    return (
                      <button
                        key={tool.name}
                        type="button"
                        onClick={() => {
                          setSelectedTool(tool);
                          setToolOutput(null);
                        }}
                        className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                          active ? "border-primary bg-primary/5" : "bg-background hover:border-primary/40"
                        }`}
                      >
                        <code className="font-mono text-xs font-semibold text-primary">{tool.name}</code>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t(tool.desc)}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="space-y-3 rounded-xl border bg-background p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <code className="font-mono text-xs font-semibold text-primary">{selectedTool.name}</code>
              <span className="text-xs text-muted-foreground">{t(selectedTool.desc)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" size="xs" variant="outline" onClick={() => void copy("tool-call", toolCallSnippet)}>
                {copiedKey === "tool-call" ? <DIconCheck className="size-3.5 text-primary" /> : <DIconCopy className="size-3.5" />}
                {t("mcp.copy")}
              </Button>
              {selectedTool.runnable && (
                <Button type="button" size="xs" disabled={!enabled || runningTool} onClick={() => void runSelectedTool()}>
                  <DIconPlay className="size-3" />
                  {t("mcp.runTool")}
                </Button>
              )}
            </div>
          </div>
          <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
            {toolCallSnippet}
          </pre>
          {toolOutput && (
            <pre className="max-h-64 overflow-auto rounded-lg border bg-muted/30 p-3 font-mono text-xs leading-relaxed">
              {toolOutput}
            </pre>
          )}
        </div>
      </SettingsCard>
    </div>
  );
}
