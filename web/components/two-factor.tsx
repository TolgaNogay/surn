"use client";

import { DIconCopy, DIconDownload, DIconShieldCheck } from "@dokedu/icons/react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { QrCode } from "@/components/qr-code";
import { Button } from "@/components/ui/button";
import { api, ApiError, errorMessage, type TwoFactorSetup, type TwoFactorStatus } from "@/lib/api";

type View = { name: "status" } | { name: "setup"; setup: TwoFactorSetup } | { name: "codes"; codes: string[] } | { name: "disable" };

export function TwoFactor() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [view, setView] = useState<View>({ name: "status" });
  const [error, setError] = useState("");
  const toStatus = () => setView({ name: "status" });

  useEffect(() => {
    let current = true;
    api.twoFactor().then(
      (found) => current && setStatus(found),
      (e) => current && setError(errorMessage(e)),
    );
    return () => {
      current = false;
    };
  }, []);

  async function start() {
    setError("");
    try {
      setView({ name: "setup", setup: await api.setupTwoFactor() });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <section className="max-w-xl rounded-xl border bg-card p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">İki adımlı doğrulama</h2>
        {status?.enabled && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            <DIconShieldCheck className="size-3.5" />
            Açık
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        Girişte şifrenden sonra telefonundaki uygulamanın gösterdiği kod da sorulur. Şifreni ele geçiren biri tek başına onunla giremez.
      </p>
      <div className="mt-5 space-y-5">
        {view.name === "status" && status && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm">{status.enabled ? `${status.recoveryCodes} yedek kodun kaldı.` : "Şu an kapalı."}</p>
            {status.enabled ? (
              <Button variant="outline" size="lg" onClick={() => setView({ name: "disable" })}>
                Kapat
              </Button>
            ) : (
              <Button size="lg" onClick={start}>
                Aç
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
        <FormError message={error} />
      </div>
    </section>
  );
}

function Setup({ setup, onDone, onCancel }: { setup: TwoFactorSetup; onDone: (codes: string[]) => void; onCancel: () => void }) {
  return (
    <ConfirmForm
      codeLabel="Uygulamadaki 6 haneli kod"
      codeProps={{ inputMode: "numeric", autoComplete: "one-time-code" }}
      submitLabel="Doğrula ve aç"
      onCancel={onCancel}
      onSubmit={async (password, code) => onDone((await api.enableTwoFactor(setup.secret, password, code)).recoveryCodes)}
    >
      <p className="text-sm">
        Bu kodu Google Authenticator, 1Password veya benzeri bir doğrulama uygulamasıyla tara, sonra uygulamada çıkan 6 haneli
        kodu yaz.
      </p>
      <div className="flex flex-wrap items-center gap-5">
        <QrCode text={setup.uri} label="QR kod" />
        <div className="min-w-0 flex-1 basis-44 space-y-1 text-sm">
          <p className="text-muted-foreground">Tarayamıyorsan bu anahtarı elle gir:</p>
          <p className="font-mono text-[0.85rem] break-words select-all">{setup.secret.replace(/(.{4})(?=.)/g, "$1 ")}</p>
        </div>
      </div>
    </ConfirmForm>
  );
}

function Disable({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  return (
    <ConfirmForm
      codeLabel="6 haneli kod veya yedek kod"
      codeProps={{ autoComplete: "one-time-code", autoCapitalize: "none", spellCheck: false }}
      submitLabel="Doğrulamayı kapat"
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
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fields = error?.fields ?? {};

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onSubmit(password, code);
    } catch (e) {
      setBusy(false);
      setError(e instanceof ApiError ? e : new ApiError(0, errorMessage(e)));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {children}
      <Field name="code" label={codeLabel} required autoFocus {...codeProps} error={fields.code} value={code} onChange={(e) => setCode(e.target.value)} />
      <PasswordInput
        name="password"
        label="Şifren"
        autoComplete="current-password"
        required
        error={fields.password}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <FormError message={error && !fields.code && !fields.password ? error.message : ""} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" variant={destructive ? "destructive" : "default"} disabled={busy}>
          {submitLabel}
        </Button>
        <Button variant="ghost" size="lg" onClick={onCancel}>
          Vazgeç
        </Button>
      </div>
    </form>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const text = codes.join("\n");

  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
      setError("Kopyalanamadı. Kodları indir veya elle kopyala.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([`Surn yedek kodları\n\n${text}\n`], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "surn-yedek-kodlar.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1 text-sm">
        <p className="font-medium">Yedek kodlarını şimdi kaydet, bir daha gösterilmeyecek.</p>
        <p className="text-muted-foreground">Telefonun yanında değilse bunlardan biriyle girersin. Her kod bir kez çalışır.</p>
      </div>
      <ul className="grid gap-x-6 gap-y-2 rounded-lg bg-muted p-4 font-mono text-sm sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={onDone}>
          Kaydettim
        </Button>
        <Button variant="outline" size="lg" onClick={copy}>
          <DIconCopy />
          {copied ? "Kopyalandı" : "Kopyala"}
        </Button>
        <Button variant="outline" size="lg" onClick={download}>
          <DIconDownload />
          İndir
        </Button>
      </div>
    </div>
  );
}
