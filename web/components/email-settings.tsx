"use client";

import { DIconBell, DIconCheck, DIconCopy, DIconEye, DIconEyeOff, DIconMail, DIconPencil, DIconPlus, DIconWarning } from "@dokedu/icons/react";
import { useCallback, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, ApiError, toApiError, type SMTPServer } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { fieldTexts } from "@/lib/text";

const fromNamePlaceholder = "Surn";
const fromAddrPlaceholder = "no_reply@surn.example.com";
const hostPlaceholder = "smtp.mailgun.org";
const portPlaceholder = "587";
const timeoutPlaceholder = "30";
const ehloPlaceholder = "surn.example.com";
const testEmailPlaceholder = "admin@example.com";
const serverNamePlaceholder = "Mailgun";
const secretMask = "••••••••••••";

export function EmailSettings() {
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.emailSettings(), []));

  const [mode, setMode] = useState<string | null>(null);
  const [fromName, setFromName] = useState<string | null>(null);
  const [fromAddress, setFromAddress] = useState<string | null>(null);
  const [notifFromName, setNotifFromName] = useState<string | null>(null);
  const [notifFromAddress, setNotifFromAddress] = useState<string | null>(null);
  const [resendKey, setResendKey] = useState("");
  const [revealedResend, setRevealedResend] = useState<string | null>(null);
  const [showResend, setShowResend] = useState(false);

  const [selectedServerId, setSelectedServerId] = useState<number | null>(null);
  const [host, setHost] = useState<string | null>(null);
  const [port, setPort] = useState<string | null>(null);
  const [encryption, setEncryption] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [smtpPass, setSmtpPass] = useState("");
  const [revealedPass, setRevealedPass] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [timeoutSec, setTimeoutSec] = useState<string | null>(null);
  const [ehloDomain, setEhloDomain] = useState<string | null>(null);

  const [copiedKey, setCopiedKey] = useState<"resend" | "smtp" | null>(null);
  const [dialog, setDialog] = useState<"add" | "rename" | "test" | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testSent, setTestSent] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={3} />;

  const curMode = mode ?? data.deliveryMode;
  const activeServer: SMTPServer =
    data.servers.find((s) => s.id === (selectedServerId ?? data.activeSmtpId)) ??
    data.servers[0] ?? {
      id: 1,
      name: "Default",
      host: "",
      port: 587,
      encryption: "starttls",
      username: "",
      hasPassword: false,
      timeoutSec: 30,
      ehloDomain: "",
      updatedAt: 0,
    };

  const curFromName = fromName ?? data.fromName;
  const curFromAddress = fromAddress ?? data.fromAddress;
  const curNotifName = notifFromName ?? data.notifFromName;
  const curNotifAddr = notifFromAddress ?? data.notifFromAddress;

  const curHost = host ?? activeServer.host;
  const curPort = port ?? String(activeServer.port || 587);
  const curEncryption = encryption ?? (activeServer.encryption || "starttls");
  const curUsername = username ?? activeServer.username;
  const curTimeout = timeoutSec ?? String(activeServer.timeoutSec || 30);
  const curEhlo = ehloDomain ?? activeServer.ehloDomain;

  const smtpChanged =
    activeServer.id !== data.activeSmtpId ||
    curHost !== activeServer.host ||
    curPort !== String(activeServer.port || 587) ||
    curEncryption !== (activeServer.encryption || "starttls") ||
    curUsername !== activeServer.username ||
    smtpPass !== "" ||
    curTimeout !== String(activeServer.timeoutSec || 30) ||
    curEhlo !== activeServer.ehloDomain;

  const dirty =
    curMode !== data.deliveryMode ||
    curFromName !== data.fromName ||
    curFromAddress !== data.fromAddress ||
    curNotifName !== data.notifFromName ||
    curNotifAddr !== data.notifFromAddress ||
    resendKey !== "" ||
    (curMode === "smtp" && smtpChanged);

  const fields = fieldTexts(t, failure?.fields);

  function resetSMTPDraft() {
    setHost(null);
    setPort(null);
    setEncryption(null);
    setUsername(null);
    setSmtpPass("");
    setRevealedPass(null);
    setShowPass(false);
    setTimeoutSec(null);
    setEhloDomain(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    setSaved(false);
    setBusy(true);
    const parsedPort = /^\d{1,5}$/.test(curPort.trim()) ? Number(curPort) : -1;
    const parsedTimeout = /^\d{1,4}$/.test(curTimeout.trim()) ? Number(curTimeout) : -1;
    try {
      await api.saveEmailSettings({
        deliveryMode: curMode,
        fromName: curFromName,
        fromAddress: curFromAddress,
        notifFromName: curNotifName,
        notifFromAddress: curNotifAddr,
        resendApiKey: resendKey,
        activeSmtpId: activeServer.id,
        smtp:
          curMode === "smtp"
            ? {
                id: activeServer.id,
                host: curHost,
                port: parsedPort,
                encryption: curEncryption,
                username: curUsername,
                password: smtpPass,
                timeoutSec: parsedTimeout,
                ehloDomain: curEhlo,
              }
            : undefined,
      });
      await reload();
      setMode(null);
      setFromName(null);
      setFromAddress(null);
      setNotifFromName(null);
      setNotifFromAddress(null);
      setResendKey("");
      setRevealedResend(null);
      setShowResend(false);
      setSelectedServerId(null);
      resetSMTPDraft();
      setSaved(true);
    } catch (err) {
      setFailure(toApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function revealSecret(kind: "resend" | "smtp"): Promise<string> {
    if (kind === "resend") {
      if (resendKey !== "") return resendKey;
      if (revealedResend !== null) return revealedResend;
      if (!data?.hasResendKey) return "";
      const res = await api.emailSecret("resend");
      setRevealedResend(res.secret);
      return res.secret;
    }
    if (smtpPass !== "") return smtpPass;
    if (revealedPass !== null) return revealedPass;
    if (!activeServer.hasPassword) return "";
    const res = await api.emailSecret("smtp", activeServer.id);
    setRevealedPass(res.secret);
    return res.secret;
  }

  async function toggleSecret(kind: "resend" | "smtp") {
    const isShown = kind === "resend" ? showResend : showPass;
    if (isShown) {
      if (kind === "resend") setShowResend(false);
      else setShowPass(false);
      return;
    }
    try {
      await revealSecret(kind);
      if (kind === "resend") setShowResend(true);
      else setShowPass(true);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }

  async function copySecret(kind: "resend" | "smtp") {
    try {
      const value = await revealSecret(kind);
      if (!value) return;
      if (!(await copyToClipboard(value))) throw new Error("copy failed");
      setCopiedKey(kind);
      setTimeout(() => setCopiedKey((cur) => (cur === kind ? null : cur)), 2000);
    } catch (err) {
      setFailure(toApiError(err));
    }
  }

  const displayedResend =
    resendKey !== "" ? resendKey : showResend ? (revealedResend ?? "") : data.hasResendKey ? secretMask : "";
  const displayedPass =
    smtpPass !== "" ? smtpPass : showPass ? (revealedPass ?? "") : activeServer.hasPassword ? secretMask : "";

  return (
    <>
      <SettingsCard
        header={
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium">{t("emailSettings.delivery")}</span>
            <ChoiceMenu
              label={t("emailSettings.delivery")}
              className="h-9 min-w-36"
              value={curMode}
              options={[
                ["none", t("emailSettings.modeNone")],
                ["resend", t("emailSettings.modeResend")],
                ["smtp", t("emailSettings.modeSmtp")],
              ]}
              onChange={(v) => {
                setMode(v);
                setSaved(false);
                setTestSent(false);
              }}
            />
          </div>
        }
        action={
          <div className="flex items-center gap-3">
            {testSent && <span className="text-xs text-primary">{t("emailSettings.testSent")}</span>}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={curMode === "none" || data.deliveryMode === "none" || dirty || busy}
              onClick={() => {
                setTestSent(false);
                setDialog("test");
              }}
            >
              <DIconBell />
              {t("emailSettings.sendTest")}
            </Button>
          </div>
        }
      >
        <form onSubmit={(e) => void submit(e)} className="space-y-6">
          {curMode === "none" && <p className="text-sm text-muted-foreground">{t("emailSettings.noneText")}</p>}

          {curMode === "resend" && (
            <>
              <div className="grid gap-5 md:grid-cols-3">
                <SecretField
                  name="resendApiKey"
                  label={t("emailSettings.resendKey")}
                  value={displayedResend}
                  hasSaved={data.hasResendKey}
                  draftValue={resendKey}
                  shown={showResend}
                  copied={copiedKey === "resend"}
                  error={fields.resendApiKey}
                  onToggle={() => void toggleSecret("resend")}
                  onCopy={() => void copySecret("resend")}
                  onChange={(v) => {
                    setResendKey(v);
                    setSaved(false);
                  }}
                />
                <Field
                  name="fromName"
                  label={t("emailSettings.fromName")}
                  placeholder={fromNamePlaceholder}
                  required
                  error={fields.fromName}
                  value={curFromName}
                  onChange={(e) => {
                    setFromName(e.target.value);
                    setSaved(false);
                  }}
                />
                <Field
                  name="fromAddress"
                  label={t("emailSettings.fromAddress")}
                  placeholder={fromAddrPlaceholder}
                  type="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  error={fields.fromAddress}
                  value={curFromAddress}
                  onChange={(e) => {
                    setFromAddress(e.target.value);
                    setSaved(false);
                  }}
                />
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <Field
                  name="notifFromName"
                  label={t("emailSettings.notifFromName")}
                  placeholder={t("emailSettings.notifFromNamePlaceholder")}
                  value={curNotifName}
                  onChange={(e) => {
                    setNotifFromName(e.target.value);
                    setSaved(false);
                  }}
                />
                <Field
                  name="notifFromAddress"
                  label={t("emailSettings.notifFromAddress")}
                  placeholder={t("emailSettings.notifFromAddressPlaceholder")}
                  type="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  error={fields.notifFromAddress}
                  value={curNotifAddr}
                  onChange={(e) => {
                    setNotifFromAddress(e.target.value);
                    setSaved(false);
                  }}
                />
              </div>
            </>
          )}

          {curMode === "smtp" && (
            <>
              {data.deliveryMode !== "smtp" && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-sm">
                  <DIconWarning className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-0.5">
                    <p className="font-medium text-amber-800 dark:text-amber-300">{t("emailSettings.notActiveTitle")}</p>
                    <p className="text-xs text-muted-foreground">{t("emailSettings.notActiveText")}</p>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <span className="text-sm font-medium">{t("emailSettings.smtpServer")}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <ChoiceMenu
                    label={t("emailSettings.smtpServer")}
                    className="h-10 w-64"
                    value={String(activeServer.id)}
                    options={data.servers.map((s) => [String(s.id), s.name])}
                    onChange={(v) => {
                      setSelectedServerId(Number(v));
                      resetSMTPDraft();
                      setSaved(false);
                    }}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-lg"
                    aria-label={t("emailSettings.renameServer")}
                    title={t("emailSettings.renameServer")}
                    onClick={() => setDialog("rename")}
                  >
                    <DIconPencil />
                  </Button>
                  <Button type="button" variant="outline" size="lg" onClick={() => setDialog("add")}>
                    <DIconPlus />
                    {t("emailSettings.addServer")}
                  </Button>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-medium">{t("emailSettings.senderSection")}</h3>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field
                    name="fromName"
                    label={t("emailSettings.fromName")}
                    placeholder={fromNamePlaceholder}
                    required
                    error={fields.fromName}
                    value={curFromName}
                    onChange={(e) => {
                      setFromName(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <Field
                    name="fromAddress"
                    label={t("emailSettings.fromAddress")}
                    placeholder={fromAddrPlaceholder}
                    type="email"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    error={fields.fromAddress}
                    value={curFromAddress}
                    onChange={(e) => {
                      setFromAddress(e.target.value);
                      setSaved(false);
                    }}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-medium">{t("emailSettings.connectionSection")}</h3>
                <div className="grid gap-5 md:grid-cols-3">
                  <Field
                    name="host"
                    label={t("emailSettings.host")}
                    placeholder={hostPlaceholder}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    error={fields.host}
                    value={curHost}
                    onChange={(e) => {
                      setHost(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <Field
                    name="port"
                    label={t("emailSettings.port")}
                    placeholder={portPlaceholder}
                    inputMode="numeric"
                    required
                    error={fields.port}
                    value={curPort}
                    onChange={(e) => {
                      setPort(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <div className="space-y-2">
                    <span className="text-sm font-medium">{t("emailSettings.encryption")}</span>
                    <ChoiceMenu
                      label={t("emailSettings.encryption")}
                      className="flex h-10 w-full"
                      value={curEncryption}
                      options={[
                        ["starttls", t("emailSettings.encStartTls")],
                        ["tls", t("emailSettings.encTls")],
                        ["none", t("emailSettings.modeNone")],
                      ]}
                      onChange={(v) => {
                        setEncryption(v);
                        setSaved(false);
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-medium">{t("emailSettings.authSection")}</h3>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field
                    name="username"
                    label={t("emailSettings.username")}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={curUsername}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <SecretField
                    name="password"
                    label={t("login.password")}
                    value={displayedPass}
                    hasSaved={activeServer.hasPassword}
                    draftValue={smtpPass}
                    shown={showPass}
                    copied={copiedKey === "smtp"}
                    error={fields.password}
                    onToggle={() => void toggleSecret("smtp")}
                    onCopy={() => void copySecret("smtp")}
                    onChange={(v) => {
                      setSmtpPass(v);
                      setSaved(false);
                    }}
                  />
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="text-sm font-medium">{t("menu.settingsAdvanced")}</h3>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field
                    name="timeoutSec"
                    label={t("emailSettings.timeout")}
                    placeholder={timeoutPlaceholder}
                    inputMode="numeric"
                    error={fields.timeoutSec}
                    value={curTimeout}
                    onChange={(e) => {
                      setTimeoutSec(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <Field
                    name="ehloDomain"
                    label={t("emailSettings.ehloDomain")}
                    placeholder={ehloPlaceholder}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    error={fields.ehloDomain}
                    value={curEhlo}
                    onChange={(e) => {
                      setEhloDomain(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <Field
                    name="notifFromName"
                    label={t("emailSettings.notifFromName")}
                    placeholder={t("emailSettings.notifFromNamePlaceholder")}
                    value={curNotifName}
                    onChange={(e) => {
                      setNotifFromName(e.target.value);
                      setSaved(false);
                    }}
                  />
                  <Field
                    name="notifFromAddress"
                    label={t("emailSettings.notifFromAddress")}
                    placeholder={t("emailSettings.notifFromAddressPlaceholder")}
                    type="email"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    error={fields.notifFromAddress}
                    value={curNotifAddr}
                    onChange={(e) => {
                      setNotifFromAddress(e.target.value);
                      setSaved(false);
                    }}
                  />
                </div>
              </div>
            </>
          )}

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

      {dialog === "add" && (
        <ServerNameDialog
          title={t("emailSettings.addServer")}
          text={t("emailSettings.addServerText")}
          submitLabel={t("action.create")}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            const res = await api.createSMTPServer(name);
            setSelectedServerId(res.activeSmtpId);
            resetSMTPDraft();
            await reload();
            setDialog(null);
          }}
        />
      )}

      {dialog === "rename" && (
        <ServerNameDialog
          initialName={activeServer.name}
          title={t("emailSettings.renameServer")}
          text={activeServer.name}
          submitLabel={t("action.save")}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            await api.renameSMTPServer(activeServer.id, name);
            await reload();
            setDialog(null);
          }}
        />
      )}

      {dialog === "test" && (
        <SendTestDialog
          onClose={() => setDialog(null)}
          onSent={() => {
            setDialog(null);
            setTestSent(true);
          }}
        />
      )}
    </>
  );
}

function SecretField({
  name,
  label,
  value,
  hasSaved,
  draftValue,
  shown,
  copied,
  error,
  onToggle,
  onCopy,
  onChange,
}: {
  name: string;
  label: string;
  value: string;
  hasSaved: boolean;
  draftValue: string;
  shown: boolean;
  copied: boolean;
  error?: string;
  onToggle: () => void;
  onCopy: () => void;
  onChange: (value: string) => void;
}) {
  const t = useText();
  const Eye = shown ? DIconEyeOff : DIconEye;
  return (
    <Field
      name={name}
      label={label}
      type={shown ? "text" : "password"}
      autoComplete="new-password"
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
            disabled={!hasSaved && draftValue === ""}
            onClick={onCopy}
            aria-label={t(copied ? "twoFactor.copied" : "twoFactor.copy")}
            className="grid h-full w-9 place-items-center text-muted-foreground outline-none hover:text-foreground disabled:opacity-40 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {copied ? <DIconCheck className="size-4 text-primary" /> : <DIconCopy className="size-4" />}
          </button>
          <button
            type="button"
            onClick={onToggle}
            aria-label={t(shown ? "password.hide" : "password.show", { label })}
            className="grid h-full w-9 place-items-center rounded-r-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <Eye className="size-4" />
          </button>
        </div>
      }
    />
  );
}

function ServerNameDialog({
  initialName = "",
  title,
  text,
  submitLabel,
  onClose,
  onSave,
}: {
  initialName?: string;
  title: string;
  text: string;
  submitLabel: string;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const t = useText();
  const [name, setName] = useState(initialName);
  return (
    <FormDialog icon={DIconMail} title={title} text={text} submitLabel={submitLabel} onClose={onClose} onSubmit={() => onSave(name)}>
      {(errors) => (
        <Field
          name="name"
          label={t("projects.name")}
          placeholder={serverNamePlaceholder}
          required
          error={errors.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      )}
    </FormDialog>
  );
}

function SendTestDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const t = useText();
  const [to, setTo] = useState("");
  return (
    <FormDialog
      icon={DIconBell}
      title={t("emailSettings.sendTest")}
      text={t("emailSettings.sendTestText")}
      submitLabel={t("emailSettings.sendTest")}
      onClose={onClose}
      onSubmit={async () => {
        await api.sendTestEmail(to);
        onSent();
      }}
    >
      {(errors) => (
        <Field
          name="to"
          label={t("emailSettings.testRecipient")}
          placeholder={testEmailPlaceholder}
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.to}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      )}
    </FormDialog>
  );
}
