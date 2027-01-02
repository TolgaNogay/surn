"use client";

import { DIconCheck, DIconCopy, DIconEye, DIconEyeOff } from "@dokedu/icons/react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError, type OAuthProvider } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { authProviders } from "@/lib/menu";
import { fieldTexts, type Key } from "@/lib/text";

type ExtraKind = "issuer" | "baseReq" | "baseOpt" | "tenant" | "domain";

type ProviderSpec = {
  id: string;
  label: string;
  extra?: ExtraKind;
  isOidc?: boolean;
};

const PROVIDER_META: Record<string, { extra?: ExtraKind; isOidc?: boolean }> = {
  oidc: { extra: "issuer", isOidc: true },
  authentik: { extra: "baseReq" },
  azure: { extra: "tenant" },
  bitbucket: {},
  clerk: { extra: "baseReq" },
  discord: {},
  github: {},
  gitlab: { extra: "baseOpt" },
  google: { extra: "domain" },
  infomaniak: {},
  zitadel: { extra: "baseReq" },
};

const SPECS: ProviderSpec[] = authProviders.map(([id, label]) => ({
  id,
  label,
  ...PROVIDER_META[id],
}));

const issuerPlaceholder = "https://auth.example.com/application/o/surn/";
const baseUrlPlaceholder = "https://auth.example.com";
const tenantPlaceholder = "common";
const domainPlaceholder = "example.com";
const scopesPlaceholder = "openid email profile";
const skewPlaceholder = "60";
const secretMask = "••••••••••••";

export function AuthSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(
    useCallback(async () => {
      const [auth, general] = await Promise.all([
        api.authSettings(),
        api.generalSettings().catch(() => null),
      ]);
      return { auth, general };
    }, []),
  );
  const [policyBusy, setPolicyBusy] = useState(false);
  const [policyFailure, setPolicyFailure] = useState<ApiError | null>(null);
  const [focusedProvider, setFocusedProvider] = useState<string>("");

  const ready = Boolean(data);
  useEffect(() => {
    if (!ready || typeof window === "undefined") return;
    const scrollToHash = () => {
      const id = window.location.hash.slice(1);
      if (!id) return;
      setFocusedProvider(id);
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    };
    scrollToHash();
    window.addEventListener("hashchange", scrollToHash);
    return () => window.removeEventListener("hashchange", scrollToHash);
  }, [ready]);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const baseUrl = data.general?.panelUrl
    ? data.general.panelUrl.replace(/\/+$/, "")
    : data.general?.publicIpv4
      ? `http://${data.general.publicIpv4}:8000`
      : typeof window !== "undefined"
        ? window.location.origin
        : "";

  const providerMap = new Map(data.auth.providers.map((p) => [p.provider, p]));

  async function toggleDisablePassword(checked: boolean) {
    setPolicyFailure(null);
    setPolicyBusy(true);
    try {
      await api.saveAuthSettings(checked);
      await reload();
    } catch (err) {
      setPolicyFailure(toApiError(err));
    } finally {
      setPolicyBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <SettingsCard title={t("adv.registration")}>
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
            <span className="font-medium">{t("oauth.disablePassword")}</span>
            <input
              type="checkbox"
              className="size-4 accent-primary"
              disabled={policyBusy}
              checked={data.auth.disablePasswordOnOAuth}
              onChange={(e) => void toggleDisablePassword(e.target.checked)}
            />
          </label>
          <FormError problem={policyFailure} />
        </div>
      </SettingsCard>

      {SPECS.map((spec) => {
        const provider = providerMap.get(spec.id);
        if (!provider) return null;
        return (
          <ProviderCard
            key={spec.id}
            spec={spec}
            provider={provider}
            focused={focusedProvider === spec.id}
            redirectUri={`${baseUrl}/auth/${spec.id}/callback`}
            onSaved={reload}
          />
        );
      })}
    </div>
  );
}

function extraLabelKey(extra: ExtraKind): Key {
  if (extra === "issuer") return "oauth.issuerUrl";
  if (extra === "tenant") return "oauth.tenant";
  if (extra === "domain") return "oauth.hostedDomain";
  return "oauth.baseUrl";
}

function extraPlaceholder(extra: ExtraKind): string {
  if (extra === "issuer") return issuerPlaceholder;
  if (extra === "tenant") return tenantPlaceholder;
  if (extra === "domain") return domainPlaceholder;
  return baseUrlPlaceholder;
}

function ProviderCard({
  spec,
  provider,
  focused,
  redirectUri,
  onSaved,
}: {
  spec: ProviderSpec;
  provider: OAuthProvider;
  focused: boolean;
  redirectUri: string;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [extraUrl, setExtraUrl] = useState<string | null>(null);
  const [scopes, setScopes] = useState<string | null>(null);
  const [clockSkew, setClockSkew] = useState<string | null>(null);
  const [buttonLabel, setButtonLabel] = useState<string | null>(null);
  const [allowCreate, setAllowCreate] = useState<boolean | null>(null);
  const [usePkce, setUsePkce] = useState<boolean | null>(null);
  const [requireVerified, setRequireVerified] = useState<boolean | null>(null);
  const [autoJoin, setAutoJoin] = useState<boolean | null>(null);

  const [copiedUri, setCopiedUri] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  const curClientId = clientId ?? provider.clientId;
  const curExtraUrl = extraUrl ?? provider.extraUrl;
  const curScopes = scopes ?? provider.scopes;
  const curClockSkew = clockSkew ?? String(provider.clockSkew);
  const curButtonLabel = buttonLabel ?? provider.buttonLabel;
  const curAllowCreate = allowCreate ?? provider.allowCreate;
  const curUsePkce = usePkce ?? provider.usePkce;
  const curVerified = requireVerified ?? provider.requireVerified;
  const curAutoJoin = autoJoin ?? provider.autoJoin;

  const dirty =
    curClientId !== provider.clientId ||
    clientSecret !== "" ||
    curExtraUrl !== provider.extraUrl ||
    curScopes !== provider.scopes ||
    curClockSkew !== String(provider.clockSkew) ||
    curButtonLabel !== provider.buttonLabel ||
    curAllowCreate !== provider.allowCreate ||
    curUsePkce !== provider.usePkce ||
    curVerified !== provider.requireVerified ||
    curAutoJoin !== provider.autoJoin;

  const fields = fieldTexts(t, failure?.fields);

  async function persist(nextEnabled: boolean) {
    setFailure(null);
    setSaved(false);
    setBusy(true);
    const parsedSkew = /^\d{1,5}$/.test(curClockSkew.trim()) ? Number(curClockSkew) : -1;
    try {
      await api.saveOAuthProvider(spec.id, {
        enabled: nextEnabled,
        clientId: curClientId,
        clientSecret,
        extraUrl: curExtraUrl,
        scopes: curScopes,
        clockSkew: parsedSkew,
        buttonLabel: curButtonLabel,
        allowCreate: curAllowCreate,
        usePkce: curUsePkce,
        requireVerified: curVerified,
        autoJoin: curAutoJoin,
      });
      await onSaved();
      setClientId(null);
      setClientSecret("");
      setRevealedSecret(null);
      setShowSecret(false);
      setExtraUrl(null);
      setScopes(null);
      setClockSkew(null);
      setButtonLabel(null);
      setAllowCreate(null);
      setUsePkce(null);
      setRequireVerified(null);
      setAutoJoin(null);
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void persist(provider.enabled);
  }

  async function copyUri() {
    try {
      if (!(await copyToClipboard(redirectUri))) throw new Error("copy failed");
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      setFailure(new ApiError(0, "copy_failed"));
    }
  }

  async function resolveSecret(): Promise<string> {
    if (clientSecret !== "") return clientSecret;
    if (revealedSecret !== null) return revealedSecret;
    if (!provider.hasSecret) return "";
    const res = await api.oauthProviderSecret(spec.id);
    setRevealedSecret(res.clientSecret);
    return res.clientSecret;
  }

  async function toggleSecretVisibility() {
    if (showSecret) {
      setShowSecret(false);
      return;
    }
    try {
      await resolveSecret();
      setShowSecret(true);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }

  async function copySecret() {
    try {
      const value = await resolveSecret();
      if (!value) return;
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }

  const displayedSecret =
    clientSecret !== "" ? clientSecret : showSecret ? (revealedSecret ?? "") : provider.hasSecret ? secretMask : "";
  const SecretEye = showSecret ? DIconEyeOff : DIconEye;

  return (
    <div
      id={spec.id}
      className={`scroll-mt-8 rounded-2xl transition-shadow duration-300 ${focused ? "ring-2 ring-primary/40 ring-offset-2 ring-offset-background" : ""}`}
    >
      <SettingsCard
        title={spec.label}
        action={
          <Button
            type="button"
            variant={provider.enabled ? "outline" : "default"}
            size="sm"
            disabled={busy}
            onClick={() => void persist(!provider.enabled)}
          >
            {t(provider.enabled ? "oauth.disable" : "oauth.enable")}
          </Button>
        }
      >
        <form onSubmit={submit} className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name={`${spec.id}-redirect`}
              label={t("oauth.redirectUri")}
              readOnly
              value={redirectUri}
              className="pr-10 font-mono text-xs"
              action={
                <button
                  type="button"
                  onClick={() => void copyUri()}
                  aria-label={t(copiedUri ? "twoFactor.copied" : "twoFactor.copy")}
                  className="absolute inset-y-0 right-0 grid w-9 place-items-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {copiedUri ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
                </button>
              }
            />
            {spec.extra && (
              <Field
                name={`${spec.id}-extra`}
                label={t(extraLabelKey(spec.extra))}
                placeholder={extraPlaceholder(spec.extra)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                error={fields.extraUrl}
                value={curExtraUrl}
                onChange={(e) => {
                  setExtraUrl(e.target.value);
                  setSaved(false);
                }}
              />
            )}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name={`${spec.id}-clientId`}
              label={t("oauth.clientId")}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              error={fields.clientId}
              value={curClientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setSaved(false);
              }}
            />
            <Field
              name={`${spec.id}-clientSecret`}
              label={t("oauth.clientSecret")}
              type={showSecret ? "text" : "password"}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              className="pr-20 font-mono text-sm"
              error={fields.clientSecret}
              value={displayedSecret}
              onChange={(e) => {
                setClientSecret(e.target.value);
                setSaved(false);
              }}
              action={
                <div className="absolute inset-y-0 right-0 flex items-center">
                  <button
                    type="button"
                    disabled={!provider.hasSecret && clientSecret === ""}
                    onClick={() => void copySecret()}
                    aria-label={t(copiedSecret ? "twoFactor.copied" : "twoFactor.copy")}
                    className="grid h-full w-9 place-items-center text-muted-foreground outline-none hover:text-foreground disabled:opacity-40 focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    {copiedSecret ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleSecretVisibility()}
                    aria-label={t(showSecret ? "password.hide" : "password.show", { label: t("oauth.clientSecret") })}
                    className="grid h-full w-9 place-items-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <SecretEye className="size-4" />
                  </button>
                </div>
              }
            />
          </div>

          {spec.isOidc && (
            <>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  name={`${spec.id}-scopes`}
                  label={t("oauth.scopes")}
                  placeholder={scopesPlaceholder}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={curScopes}
                  onChange={(e) => {
                    setScopes(e.target.value);
                    setSaved(false);
                  }}
                />
                <Field
                  name={`${spec.id}-clockSkew`}
                  label={t("oauth.clockSkew")}
                  placeholder={skewPlaceholder}
                  inputMode="numeric"
                  error={fields.clockSkew}
                  value={curClockSkew}
                  onChange={(e) => {
                    setClockSkew(e.target.value);
                    setSaved(false);
                  }}
                />
                <Field
                  name={`${spec.id}-buttonLabel`}
                  label={t("oauth.buttonLabel")}
                  placeholder={t("oauth.buttonLabelPlaceholder")}
                  autoComplete="off"
                  value={curButtonLabel}
                  onChange={(e) => {
                    setButtonLabel(e.target.value);
                    setSaved(false);
                  }}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <CheckboxRow
                  label={t("oauth.allowCreate")}
                  checked={curAllowCreate}
                  onChange={(v) => {
                    setAllowCreate(v);
                    setSaved(false);
                  }}
                />
                <CheckboxRow
                  label={t("oauth.usePkce")}
                  checked={curUsePkce}
                  onChange={(v) => {
                    setUsePkce(v);
                    setSaved(false);
                  }}
                />
              </div>
            </>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <CheckboxRow
              label={t("oauth.requireVerified")}
              checked={curVerified}
              onChange={(v) => {
                setRequireVerified(v);
                setSaved(false);
              }}
            />
            <CheckboxRow
              label={t("oauth.autoJoin")}
              checked={curAutoJoin}
              onChange={(v) => {
                setAutoJoin(v);
                setSaved(false);
              }}
            />
          </div>

          <FormError problem={Object.keys(fields).length === 0 ? failure : null} />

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
        </form>
      </SettingsCard>
    </div>
  );
}

function CheckboxRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <input
        type="checkbox"
        className="size-4 shrink-0 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
