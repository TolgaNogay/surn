"use client";

import { DIconCopy, DIconDownload, DIconShieldCheck } from "@dokedu/icons/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { SettingsCard } from "@/components/settings-card";
import { PasswordInput } from "@/components/password-input";
import { QrCode } from "@/components/qr-code";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError, type TwoFactorSetup, type TwoFactorStatus } from "@/lib/api";
import { copyToClipboard } from "@/lib/clipboard";
import { useText } from "@/lib/language";
import { fieldTexts } from "@/lib/text";

type View = { name: "status" } | { name: "setup"; setup: TwoFactorSetup } | { name: "codes"; codes: string[] } | { name: "disable" };

export function TwoFactor() {
  const t = useText();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [view, setView] = useState<View>({ name: "status" });
  const [error, setError] = useState<ApiError | null>(null);
  const toStatus = () => setView({ name: "status" });

  useEffect(() => {
    let current = true;
    api.twoFactor().then(
      (found) => current && setStatus(found),
      (e) => current && setError(toApiError(e)),
    );
    return () => {
      current = false;
    };
  }, []);

  async function start() {
    setError(null);
    try {
      setView({ name: "setup", setup: await api.setupTwoFactor() });
    } catch (e) {
      setError(toApiError(e));
    }
  }

  return (
    <SettingsCard className="flex h-full min-w-0 flex-col [&>div:last-child]:flex-1" header={<div className="flex items-center gap-2">
        <h2 className="text-sm font-medium">{t("twoFactor.title")}</h2>
        {status?.enabled && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            <DIconShieldCheck className="size-3.5" />
            {t("twoFactor.badge")}
          </span>
        )}
      </div>}>
      <div>
      <p className="text-sm text-muted-foreground">
        {t("twoFactor.text")}
      </p>
      <div className="mt-5 space-y-5">
        {view.name === "status" && status && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm">{status.enabled ? t("twoFactor.left", { count: status.recoveryCodes }) : t("twoFactor.off")}</p>
            {status.enabled ? (
              <Button variant="outline" size="lg" onClick={() => setView({ name: "disable" })}>
                {t("twoFactor.turnOff")}
              </Button>
            ) : (
              <Button size="lg" onClick={start}>
                {t("twoFactor.turnOn")}
              </Button>
            )}
          </div>
        )}
        {view.name === "setup" && (
          <Setup
            setup={view.setup}
            onCancel={toStatus}
            onDone={(codes) => {
              setStatus({ enabled: true, recoveryCodes: codes.length });
              setView({ name: "codes", codes });
            }}
          />
        )}
        {view.name === "codes" && <RecoveryCodes codes={view.codes} onDone={toStatus} />}
        {view.name === "disable" && (
          <Disable
            onCancel={toStatus}
            onDone={() => {
              setStatus({ enabled: false, recoveryCodes: 0 });
              toStatus();
            }}
          />
        )}
        <FormError problem={error} />
      </div>
      </div>
    </SettingsCard>
  );
}

function Setup({ setup, onDone, onCancel }: { setup: TwoFactorSetup; onDone: (codes: string[]) => void; onCancel: () => void }) {
  const t = useText();
  return (
    <ConfirmForm
      codeLabel={t("twoFactor.appCode")}
      codeProps={{ inputMode: "numeric", autoComplete: "one-time-code" }}
      submitLabel={t("twoFactor.confirmOn")}
      onCancel={onCancel}
      onSubmit={async (password, code) => onDone((await api.enableTwoFactor(setup.secret, password, code)).recoveryCodes)}
    >
      <p className="text-sm">
        {t("twoFactor.scan")}
      </p>
      <div className="flex flex-wrap items-center gap-5">
        <QrCode text={setup.uri} label={t("twoFactor.qr")} />
        <div className="min-w-0 flex-1 basis-44 space-y-1 text-sm">
          <p className="text-muted-foreground">{t("twoFactor.manual")}</p>
          <p className="font-mono text-[0.85rem] break-words select-all">{setup.secret.replace(/(.{4})(?=.)/g, "$1 ")}</p>
        </div>
      </div>
    </ConfirmForm>
  );
}

function Disable({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const t = useText();
  return (
    <ConfirmForm
      codeLabel={t("twoFactor.anyCode")}
      codeProps={{ autoComplete: "one-time-code", autoCapitalize: "none", spellCheck: false }}
      submitLabel={t("twoFactor.confirmOff")}
      destructive
      onCancel={onCancel}
      onSubmit={async (password, code) => {
        await api.disableTwoFactor(password, code);
        onDone();
      }}
    />
  );
}

type ConfirmFormProps = {
  children?: ReactNode;
  codeLabel: string;
  codeProps: { inputMode?: "numeric"; autoComplete: string; autoCapitalize?: string; spellCheck?: boolean };
  submitLabel: string;
  destructive?: boolean;
  onSubmit: (password: string, code: string) => Promise<void>;
  onCancel: () => void;
};

/** Asks for a code and the password, which both changes need. */
function ConfirmForm({ children, codeLabel, codeProps, submitLabel, destructive, onSubmit, onCancel }: ConfirmFormProps) {
  const t = useText();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fields = fieldTexts(t, error?.fields);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onSubmit(password, code);
    } catch (e) {
      setBusy(false);
      setError(toApiError(e));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {children}
      <Field name="code" label={codeLabel} required autoFocus {...codeProps} error={fields.code} value={code} onChange={(e) => setCode(e.target.value)} />
      <PasswordInput
        name="password"
        label={t("twoFactor.password")}
        autoComplete="current-password"
        required
        error={fields.password}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <FormError problem={fields.code || fields.password ? null : error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" variant={destructive ? "destructive" : "default"} disabled={busy}>
          {submitLabel}
        </Button>
        <Button variant="ghost" size="lg" onClick={onCancel}>
          {t("action.cancel")}
        </Button>
      </div>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const t = useText();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const text = codes.join("\n");

  async function copy() {
    setError(null);
    try {
      if (!(await copyToClipboard(text))) throw new Error("copy failed");
      setCopied(true);
    } catch {
      setCopied(false);
      setError(new ApiError(0, "copy_failed"));
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([`${t("twoFactor.fileTitle")}\n\n${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = t("twoFactor.fileName");
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1 text-sm">
        <p className="font-medium">{t("twoFactor.codesTitle")}</p>
        <p className="text-muted-foreground">{t("twoFactor.codesText")}</p>
      </div>
      <ul className="grid gap-x-6 gap-y-2 rounded-lg bg-muted p-4 font-mono text-sm sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <FormError problem={error} />
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={onDone}>
          {t("twoFactor.saved")}
        </Button>
        <Button variant="outline" size="lg" onClick={copy}>
          <DIconCopy />
          {t(copied ? "twoFactor.copied" : "twoFactor.copy")}
        </Button>
        <Button variant="outline" size="lg" onClick={download}>
          <DIconDownload />
          {t("twoFactor.download")}
        </Button>
      </div>
    </div>
  );
}
