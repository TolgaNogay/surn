"use client";

import { DIconCheck, DIconCopy, DIconInfo, DIconWarning } from "@dokedu/icons/react";
import Link from "next/link";
import { useCallback, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError, type AdvancedSettings as AdvancedData } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";

const allowedIpsPlaceholder = "192.168.1.100, 10.0.0.0/8";
const customDnsPlaceholder = "1.1.1.1";
const internalTargetsPlaceholder = "hooks.company.local, 10.50.0.0/16";
const cdnUrlPlaceholder = "https://images.example.com";

type Draft = Partial<Omit<AdvancedData, "updatedAt">>;
type CardKey = "access" | "network" | "interface" | "storage";

export function AdvancedSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [advanced, general] = await Promise.all([
        api.advancedSettings(),
        api.generalSettings().catch(() => null),
      ]);
      return { advanced, general };
    }, []),
  );
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [savedCard, setSavedCard] = useState<CardKey | null>(null);
  const [failedCard, setFailedCard] = useState<CardKey | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;
  const savedData = data.advanced;
  const generalData = data.general;

  const cur: Omit<AdvancedData, "updatedAt"> = {
    registration: draft.registration ?? savedData.registration,
    oauthPasswordRegistration: draft.oauthPasswordRegistration ?? savedData.oauthPasswordRegistration,
    destructiveConfirmation: draft.destructiveConfirmation ?? savedData.destructiveConfirmation,
    passkeys: draft.passkeys ?? savedData.passkeys,
    apiAccess: draft.apiAccess ?? savedData.apiAccess,
    mcpServer: draft.mcpServer ?? savedData.mcpServer,
    allowedIps: draft.allowedIps ?? savedData.allowedIps,
    dnsValidation: draft.dnsValidation ?? savedData.dnsValidation,
    customDnsServers: draft.customDnsServers ?? savedData.customDnsServers,
    allowedInternalTargets: draft.allowedInternalTargets ?? savedData.allowedInternalTargets,
    localhostTargets: draft.localhostTargets ?? savedData.localhostTargets,
    navigation: draft.navigation ?? savedData.navigation,
    anonymousTelemetry: draft.anonymousTelemetry ?? savedData.anonymousTelemetry,
    sponsorshipReminders: draft.sponsorshipReminders ?? savedData.sponsorshipReminders,
    imageStorage: draft.imageStorage ?? savedData.imageStorage,
    imageCdnUrl: draft.imageCdnUrl ?? savedData.imageCdnUrl,
    downloadMethod: draft.downloadMethod ?? savedData.downloadMethod,
    monitorWarningPercent: draft.monitorWarningPercent ?? savedData.monitorWarningPercent,
    monitorCriticalPercent: draft.monitorCriticalPercent ?? savedData.monitorCriticalPercent,
  };

  function setField<K extends keyof Omit<AdvancedData, "updatedAt">>(key: K, val: Omit<AdvancedData, "updatedAt">[K]) {
    setDraft((prev) => ({ ...prev, [key]: val }));
    setSavedCard(null);
  }

  function cardDirty(keys: (keyof Omit<AdvancedData, "updatedAt">)[]) {
    return keys.some((k) => cur[k] !== savedData[k]);
  }

  const baseUrl = generalData?.panelUrl
    ? generalData.panelUrl.replace(/\/+$/, "")
    : generalData?.publicIpv4
      ? `http://${generalData.publicIpv4}:8000`
      : typeof window !== "undefined"
        ? window.location.origin
        : "";
  const mcpEndpoint = `${baseUrl}/mcp`;
  const [mcpBefore, mcpAfter] = t("adv.mcpAuthHint", { link: "{link}" }).split("{link}");

  async function copyMcpUrl() {
    try {
      if (!(await copyToClipboard(mcpEndpoint))) throw new Error("copy failed");
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 2000);
    } catch {
      setFailedCard("access");
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  async function save(card: CardKey, keys: (keyof Omit<AdvancedData, "updatedAt">)[], e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setFailedCard(null);
    setSavedCard(null);
    setBusy(true);
    const payload: Omit<AdvancedData, "updatedAt"> = {
      registration: savedData.registration,
      oauthPasswordRegistration: savedData.oauthPasswordRegistration,
      destructiveConfirmation: savedData.destructiveConfirmation,
      passkeys: savedData.passkeys,
      apiAccess: savedData.apiAccess,
      mcpServer: savedData.mcpServer,
      allowedIps: savedData.allowedIps,
      dnsValidation: savedData.dnsValidation,
      customDnsServers: savedData.customDnsServers,
      allowedInternalTargets: savedData.allowedInternalTargets,
      localhostTargets: savedData.localhostTargets,
      navigation: savedData.navigation,
      anonymousTelemetry: savedData.anonymousTelemetry,
      sponsorshipReminders: savedData.sponsorshipReminders,
      imageStorage: savedData.imageStorage,
      imageCdnUrl: savedData.imageCdnUrl,
      downloadMethod: savedData.downloadMethod,
      monitorWarningPercent: savedData.monitorWarningPercent,
      monitorCriticalPercent: savedData.monitorCriticalPercent,
    };
    for (const k of keys) Object.assign(payload, { [k]: cur[k] });
    try {
      await api.saveAdvancedSettings(payload);
      await reload();
      setDraft((prev) => {
        const next = { ...prev };
        for (const k of keys) delete next[k];
        return next;
      });
      setSavedCard(card);
    } catch (err) {
      setFailedCard(card);
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const fields = fieldTexts(t, failure?.fields);

  const accessKeys: (keyof Omit<AdvancedData, "updatedAt">)[] = [
    "registration",
    "oauthPasswordRegistration",
    "destructiveConfirmation",
    "passkeys",
    "apiAccess",
    "mcpServer",
    "allowedIps",
  ];
  const networkKeys: (keyof Omit<AdvancedData, "updatedAt">)[] = [
    "dnsValidation",
    "customDnsServers",
    "allowedInternalTargets",
    "localhostTargets",
  ];
  const interfaceKeys: (keyof Omit<AdvancedData, "updatedAt">)[] = [
    "navigation",
    "anonymousTelemetry",
    "sponsorshipReminders",
    "monitorWarningPercent",
    "monitorCriticalPercent",
  ];
  const storageKeys: (keyof Omit<AdvancedData, "updatedAt">)[] = [
    "imageStorage",
    "imageCdnUrl",
    "downloadMethod",
  ];

  const yesNo: [string, string][] = [
    ["enabled", t("adv.enabled")],
    ["disabled", t("adv.disabled")],
  ];

  return (
    <div className="space-y-6">
      <SettingsCard title={t("adv.accessTitle")}>
        <form onSubmit={(e) => void save("access", accessKeys, e)} className="space-y-6">
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField
              label={t("adv.registration")}
              value={cur.registration}
              options={[
                ["disabled", t("adv.regDisabled")],
                ["enabled", t("adv.regEnabled")],
              ]}
              onChange={(v) => setField("registration", v)}
            />
            <SelectField
              label={t("adv.oauthPassword")}
              value={cur.oauthPasswordRegistration}
              options={[
                ["allow", t("adv.oauthAllow")],
                ["oauth_only", t("adv.oauthOnly")],
              ]}
              onChange={(v) => setField("oauthPasswordRegistration", v)}
            />
            <SelectField
              label={t("adv.destructive")}
              value={cur.destructiveConfirmation}
              options={[
                ["two_step", t("adv.twoStep")],
                ["password_only", t("adv.passwordOnly")],
              ]}
              onChange={(v) => setField("destructiveConfirmation", v)}
            />
            <SelectField
              label={t("adv.passkeys")}
              value={cur.passkeys}
              options={yesNo}
              onChange={(v) => setField("passkeys", v)}
            />
          </div>

          <div className="space-y-4 border-t pt-5">
            <h3 className="text-sm font-medium">{t("adv.apiAndMcp")}</h3>
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField
                label={t("adv.apiAccess")}
                value={cur.apiAccess}
                options={yesNo}
                onChange={(v) => setField("apiAccess", v)}
              />
              <SelectField
                label={t("adv.mcpServer")}
                value={cur.mcpServer}
                options={yesNo}
                onChange={(v) => setField("mcpServer", v)}
              />
            </div>
            <Field
              name="allowedIps"
              label={t("adv.allowedIps")}
              hint={t("adv.allowedIpsHint")}
              placeholder={allowedIpsPlaceholder}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              error={fields.allowedIps}
              value={cur.allowedIps}
              onChange={(e) => setField("allowedIps", e.target.value)}
            />
            {cur.apiAccess === "enabled" && cur.allowedIps.trim() === "" && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-sm">
                <DIconWarning className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="space-y-0.5">
                  <p className="font-medium text-amber-800 dark:text-amber-300">{t("adv.apiOpenTitle")}</p>
                  <p className="text-xs text-muted-foreground">{t("adv.apiOpenText")}</p>
                </div>
              </div>
            )}
            {cur.mcpServer === "enabled" && (
              <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-sm">
                <DIconInfo className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-medium text-primary">{t("adv.mcpEndpointTitle")}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="font-mono text-xs break-all text-foreground">{mcpEndpoint}</code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t(copiedMcp ? "twoFactor.copied" : "twoFactor.copy")}
                      onClick={() => void copyMcpUrl()}
                    >
                      {copiedMcp ? <DIconCheck className="text-primary" /> : <DIconCopy />}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {mcpBefore}
                    <Link href="/keys/api" className="underline underline-offset-4 hover:text-foreground">
                      {`${t("menu.keys")} → ${t("menu.apiKeys")}`}
                    </Link>
                    {mcpAfter}
                  </p>
                </div>
              </div>
            )}
          </div>

          <CardActions dirty={cardDirty(accessKeys)} busy={busy} saved={savedCard === "access"} failure={failedCard === "access" && Object.keys(fields).length === 0 ? failure : null} />
        </form>
      </SettingsCard>

      <SettingsCard title={t("adv.networkTitle")}>
        <form onSubmit={(e) => void save("network", networkKeys, e)} className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-sm font-medium">{t("adv.dnsValidation")}</h3>
            <div className="grid gap-5 sm:grid-cols-2">
              <SelectField
                label={t("adv.dnsValidation")}
                value={cur.dnsValidation}
                options={yesNo}
                onChange={(v) => setField("dnsValidation", v)}
              />
              <Field
                name="customDnsServers"
                label={t("adv.customDns")}
                hint={t("adv.customDnsHint")}
                placeholder={customDnsPlaceholder}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                error={fields.customDnsServers}
                value={cur.customDnsServers}
                onChange={(e) => setField("customDnsServers", e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-4 border-t pt-5">
            <h3 className="text-sm font-medium">{t("adv.outboundEndpoints")}</h3>
            <Field
              name="allowedInternalTargets"
              label={t("adv.internalTargets")}
              hint={t("adv.internalTargetsHint")}
              placeholder={internalTargetsPlaceholder}
              multiline
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              error={fields.allowedInternalTargets}
              value={cur.allowedInternalTargets}
              onChange={(e) => setField("allowedInternalTargets", e.target.value)}
            />
            <div className="sm:w-1/2 sm:pr-2.5">
              <SelectField
                label={t("adv.localhostTargets")}
                value={cur.localhostTargets}
                options={[
                  ["blocked", t("adv.blocked")],
                  ["allowed", t("adv.allowed")],
                ]}
                onChange={(v) => setField("localhostTargets", v)}
              />
            </div>
          </div>

          <CardActions dirty={cardDirty(networkKeys)} busy={busy} saved={savedCard === "network"} failure={failedCard === "network" && Object.keys(fields).length === 0 ? failure : null} />
        </form>
      </SettingsCard>

      <SettingsCard title={t("adv.interfaceTitle")}>
        <form onSubmit={(e) => void save("interface", interfaceKeys, e)} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <SelectField
              label={t("adv.navigation")}
              value={cur.navigation}
              options={[
                ["spa", t("adv.navSpa")],
                ["standard", t("adv.navStandard")],
              ]}
              onChange={(v) => setField("navigation", v)}
            />
            <SelectField
              label={t("adv.telemetry")}
              value={cur.anonymousTelemetry}
              options={yesNo}
              onChange={(v) => setField("anonymousTelemetry", v)}
            />
            <SelectField
              label={t("adv.sponsorship")}
              value={cur.sponsorshipReminders}
              options={yesNo}
              onChange={(v) => setField("sponsorshipReminders", v)}
            />
            <Field
              name="monitorWarningPercent"
              label={t("adv.monitorWarningPercent")}
              hint={t("adv.monitorThresholdHint")}
              type="number"
              min={1}
              max={98}
              value={String(cur.monitorWarningPercent)}
              onChange={(e) => setField("monitorWarningPercent", Number(e.target.value))}
            />
            <Field
              name="monitorCriticalPercent"
              label={t("adv.monitorCriticalPercent")}
              type="number"
              min={2}
              max={99}
              value={String(cur.monitorCriticalPercent)}
              onChange={(e) => setField("monitorCriticalPercent", Number(e.target.value))}
            />
          </div>

          <CardActions dirty={cardDirty(interfaceKeys)} busy={busy} saved={savedCard === "interface"} failure={failedCard === "interface" && Object.keys(fields).length === 0 ? failure : null} />
        </form>
      </SettingsCard>

      <SettingsCard title={t("adv.storageTitle")}>
        <form onSubmit={(e) => void save("storage", storageKeys, e)} className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-sm font-medium">{t("adv.imageStorage")}</h3>
            <div className="sm:w-1/2 sm:pr-2.5">
              <SelectField
                label={t("adv.storageDest")}
                value={cur.imageStorage}
                options={[
                  ["local", t("adv.storageLocal")],
                  ["s3", t("adv.storageS3")],
                ]}
                onChange={(v) => setField("imageStorage", v)}
              />
            </div>
            <div className="sm:w-1/2 sm:pr-2.5">
              <Field
                name="imageCdnUrl"
                label={t("adv.imageCdnUrl")}
                hint={t("adv.imageCdnUrlHint")}
                placeholder={cdnUrlPlaceholder}
                autoComplete="url"
                autoCapitalize="none"
                spellCheck={false}
                error={fields.imageCdnUrl}
                value={cur.imageCdnUrl}
                onChange={(e) => setField("imageCdnUrl", e.target.value)}
              />
            </div>
            <NoticeBox title={t("adv.s3NoticeTitle")} text={t("adv.s3NoticeText")} />
          </div>

          <div className="space-y-4 border-t pt-5">
            <h3 className="text-sm font-medium">{t("adv.fileDownloads")}</h3>
            <div className="sm:w-1/2 sm:pr-2.5">
              <SelectField
                label={t("adv.downloadMethod")}
                value={cur.downloadMethod}
                options={[
                  ["stream", t("adv.downloadStream")],
                  ["presigned", t("adv.downloadPresigned")],
                ]}
                onChange={(v) => setField("downloadMethod", v)}
              />
            </div>
            <NoticeBox title={t("adv.lifecycleTitle")} text={t("adv.lifecycleText")} />
          </div>

          <CardActions dirty={cardDirty(storageKeys)} busy={busy} saved={savedCard === "storage"} failure={failedCard === "storage" && Object.keys(fields).length === 0 ? failure : null} />
        </form>
      </SettingsCard>
    </div>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{label}</span>
      <ChoiceMenu label={label} className="flex h-10 w-full" value={value} options={options} onChange={onChange} />
    </div>
  );
}

function NoticeBox({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-sm">
      <DIconInfo className="mt-0.5 size-4 shrink-0 text-primary" />
      <div className="space-y-0.5">
        <p className="font-medium text-primary">{title}</p>
        <p className="text-xs text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

function CardActions({
  dirty,
  busy,
  saved,
  failure = null,
}: {
  dirty: boolean;
  busy: boolean;
  saved: boolean;
  failure?: ApiError | null;
}) {
  const t = useText();
  return (
    <div className="space-y-3">
      <FormError problem={failure} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!dirty || busy}>
          {t("action.save")}
        </Button>
        {saved && (
          <span role="status" className="text-sm text-muted-foreground">
            {t("general.saved")}
          </span>
        )}
      </div>
    </div>
  );
}
