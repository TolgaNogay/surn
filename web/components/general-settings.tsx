"use client";

import { DIconCheck, DIconCopy, DIconEye, DIconEyeOff } from "@dokedu/icons/react";
import { useCallback, useMemo, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";

const urlPlaceholder = "https://surn.example.com";
const namePlaceholder = "Surn";
const ipv4Placeholder = "203.0.113.10";
const ipv6Placeholder = "2001:db8::1";
const fallbackTimezones = [
  "UTC",
  "Europe/Istanbul",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Los_Angeles",
  "Asia/Tokyo",
  "Asia/Seoul",
];

function availableTimezones(current: string): [string, string][] {
  const supported =
    typeof Intl !== "undefined" && "supportedValuesOf" in Intl && typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : fallbackTimezones;
  const set = new Set<string>(["UTC", ...supported]);
  if (current) set.add(current);
  return Array.from(set).map((tz) => [tz, tz]);
}

export function GeneralSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.generalSettings(), []));

  const [panelUrl, setPanelUrl] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [timezone, setTimezone] = useState<string | null>(null);
  const [publicIpv4, setPublicIpv4] = useState<string | null>(null);
  const [publicIpv6, setPublicIpv6] = useState<string | null>(null);

  const [showIpv4, setShowIpv4] = useState(false);
  const [showIpv6, setShowIpv6] = useState(false);
  const [copied, setCopied] = useState<"ipv4" | "ipv6" | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedCard, setSavedCard] = useState<"identity" | "network" | null>(null);
  const [failedCard, setFailedCard] = useState<"identity" | "network" | null>(null);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const curTimezone = timezone ?? (data?.timezone || "UTC");
  const tzOptions = useMemo(() => availableTimezones(curTimezone), [curTimezone]);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;
  const currentData = data;

  const baseName = data.name || namePlaceholder;
  const baseTimezone = data.timezone || "UTC";

  const curPanelUrl = panelUrl ?? data.panelUrl;
  const curName = name ?? baseName;
  const curPublicIpv4 = publicIpv4 ?? data.publicIpv4;
  const curPublicIpv6 = publicIpv6 ?? data.publicIpv6;

  const identityDirty = curPanelUrl !== data.panelUrl || curName !== baseName || curTimezone !== baseTimezone;
  const networkDirty = curPublicIpv4 !== data.publicIpv4 || curPublicIpv6 !== data.publicIpv6;
  const fields = fieldTexts(t, failure?.fields);

  async function save(card: "identity" | "network", e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setFailedCard(null);
    setSavedCard(null);
    setBusy(true);
    const payload =
      card === "identity"
        ? {
            panelUrl: curPanelUrl,
            name: curName,
            timezone: curTimezone,
            publicIpv4: currentData.publicIpv4,
            publicIpv6: currentData.publicIpv6,
          }
        : {
            panelUrl: currentData.panelUrl,
            name: currentData.name,
            timezone: currentData.timezone,
            publicIpv4: curPublicIpv4,
            publicIpv6: curPublicIpv6,
          };
    try {
      await api.saveGeneralSettings(payload);
      await reload();
      if (card === "identity") {
        setPanelUrl(null);
        setName(null);
        setTimezone(null);
      } else {
        setPublicIpv4(null);
        setPublicIpv6(null);
      }
      setSavedCard(card);
    } catch (err) {
      setFailedCard(card);
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function detect() {
    setFailure(null);
    setFailedCard(null);
    setSavedCard(null);
    setDetecting(true);
    try {
      await api.detectGeneralIPs();
      setPublicIpv4(null);
      setPublicIpv6(null);
      await reload();
      setSavedCard("network");
    } catch (err) {
      setFailedCard("network");
      setFailure(toApiError(err));
    } finally {
      setDetecting(false);
    }
  }

  async function copy(which: "ipv4" | "ipv6", value: string) {
    if (!value) return;
    try {
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopied(which);
      setTimeout(() => setCopied((cur) => (cur === which ? null : cur)), 2000);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  return (
    <div className="space-y-6">
      <SettingsCard title={t("menu.settingsGeneral")}>
        <form onSubmit={(e) => void save("identity", e)} className="space-y-5">
          <Field
            name="panelUrl"
            label={t("generalSettings.url")}
            hint={t("generalSettings.urlHint")}
            placeholder={urlPlaceholder}
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            error={fields.panelUrl}
            value={curPanelUrl}
            onChange={(e) => {
              setPanelUrl(e.target.value);
              setSavedCard(null);
            }}
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name="name"
              label={t("generalSettings.name")}
              hint={t("generalSettings.nameHint")}
              placeholder={namePlaceholder}
              autoComplete="off"
              required
              error={fields.name}
              value={curName}
              onChange={(e) => {
                setName(e.target.value);
                setSavedCard(null);
              }}
            />
            <div className="space-y-2">
              <span className="text-sm font-medium">{t("generalSettings.timezone")}</span>
              <ChoiceMenu
                label={t("generalSettings.timezone")}
                className="flex h-10 w-full"
                value={curTimezone}
                options={tzOptions}
                onChange={(v) => {
                  setTimezone(v);
                  setSavedCard(null);
                }}
              />
              {fields.timezone ? (
                <p className="text-sm text-destructive">{fields.timezone}</p>
              ) : (
                <p className="text-sm text-muted-foreground">{t("generalSettings.timezoneHint")}</p>
              )}
            </div>
          </div>

          <FormError problem={failedCard === "identity" && Object.keys(fields).length === 0 ? failure : null} />

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!identityDirty || busy}>
              {t("action.save")}
            </Button>
            {savedCard === "identity" && (
              <span role="status" className="text-sm text-muted-foreground">
                {t("general.saved")}
              </span>
            )}
          </div>
        </form>
      </SettingsCard>

      <SettingsCard
        title={t("generalSettings.network")}
        action={
          <Button type="button" variant="outline" size="sm" disabled={detecting || busy} onClick={() => void detect()}>
            {t("generalSettings.detect")}
          </Button>
        }
      >
        <form onSubmit={(e) => void save("network", e)} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <SecretAddressField
              name="publicIpv4"
              label={t("generalSettings.publicIpv4")}
              hint={t("generalSettings.publicIpv4Hint")}
              placeholder={ipv4Placeholder}
              value={curPublicIpv4}
              visible={showIpv4}
              copied={copied === "ipv4"}
              error={fields.publicIpv4}
              onToggle={() => setShowIpv4((v) => !v)}
              onCopy={() => void copy("ipv4", curPublicIpv4)}
              onChange={(v) => {
                setPublicIpv4(v);
                setSavedCard(null);
              }}
            />
            <SecretAddressField
              name="publicIpv6"
              label={t("generalSettings.publicIpv6")}
              hint={t("generalSettings.publicIpv6Hint")}
              placeholder={ipv6Placeholder}
              value={curPublicIpv6}
              visible={showIpv6}
              copied={copied === "ipv6"}
              error={fields.publicIpv6}
              onToggle={() => setShowIpv6((v) => !v)}
              onCopy={() => void copy("ipv6", curPublicIpv6)}
              onChange={(v) => {
                setPublicIpv6(v);
                setSavedCard(null);
              }}
            />
          </div>

          <FormError problem={failedCard === "network" && Object.keys(fields).length === 0 ? failure : null} />

          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!networkDirty || busy}>
              {t("action.save")}
            </Button>
            {savedCard === "network" && (
              <span role="status" className="text-sm text-muted-foreground">
                {t("general.saved")}
              </span>
            )}
          </div>
        </form>
      </SettingsCard>
    </div>
  );
}

function SecretAddressField({
  name,
  label,
  hint,
  placeholder,
  value,
  visible,
  copied,
  error,
  onToggle,
  onCopy,
  onChange,
}: {
  name: string;
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  visible: boolean;
  copied: boolean;
  error?: string;
  onToggle: () => void;
  onCopy: () => void;
  onChange: (value: string) => void;
}) {
  const t = useText();
  const EyeIcon = visible ? DIconEyeOff : DIconEye;
  return (
    <Field
      name={name}
      label={label}
      hint={hint}
      placeholder={placeholder}
      type={visible ? "text" : "password"}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      className="pr-20 font-mono text-sm"
      error={error}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      action={
        <div className="absolute inset-y-0 right-0 flex items-center">
          <button
            type="button"
            disabled={!value}
            onClick={onCopy}
            aria-label={t(copied ? "twoFactor.copied" : "twoFactor.copy")}
            className="grid h-full w-9 place-items-center text-muted-foreground outline-none hover:text-foreground disabled:opacity-40 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {copied ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-label={t(visible ? "password.hide" : "password.show", { label })}
            className="grid h-full w-9 place-items-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <EyeIcon className="size-4" />
          </button>
        </div>
      }
    />
  );
}
