"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { LoginShell } from "@/components/login-shell";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { ProviderIcon } from "@/components/provider-icon";
import { RichText } from "@/components/rich-text";
import { SessionGate } from "@/components/session-gate";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, ApiError, toApiError, type PublicAuthProvider } from "@/lib/api";
import { useText } from "@/lib/language";

export default function LoginPage() {
  return (
    <SessionGate page="login">
      <LoginForm />
    </SessionGate>
  );
}

function LoginForm() {
  const t = useText();
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<ApiError | null>(() => {
    const oauthErr = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("oauthError") : null;
    return oauthErr ? new ApiError(401, oauthErr) : null;
  });
  const [busy, setBusy] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [providers, setProviders] = useState<PublicAuthProvider[]>([]);

  useEffect(() => {
    let active = true;
    void api
      .publicAuthProviders()
      .then((res) => {
        if (active && res.providers.length > 0) {
          setProviders(res.providers);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.login(login, password, code);
      router.replace("/");
    } catch (e) {
      setBusy(false);
      const codeNeeded = e instanceof ApiError && e.codeNeeded;
      if (codeNeeded) setStep("code");
      // The first time, the code field itself says what is missing.
      if (!codeNeeded || code) setError(toApiError(e));
    }
  }

  function changeCodeKind(useRecovery: boolean) {
    setRecovery(useRecovery);
    setCode("");
    setError(null);
  }

  if (step === "code") {
    return (
      <LoginShell
        title={t("login.code.title")}
        intro={t(recovery ? "login.recovery.intro" : "login.code.intro")}
      >
        <form onSubmit={submit} className="space-y-5">
          <Field
            key={recovery ? "recovery" : "app"}
            name="code"
            label={t(recovery ? "login.recovery.label" : "login.code.label")}
            inputMode={recovery ? "text" : "numeric"}
            autoComplete={recovery ? "off" : "one-time-code"}
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <FormError problem={error} />
          <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl">
            {t(busy ? "login.code.busy" : "login.code.submit")}
          </Button>
        </form>
        <div className="mt-4 flex flex-wrap justify-between gap-x-4">
          <Button
            variant="link"
            className="px-0"
            onClick={() => {
              changeCodeKind(false);
              setPassword("");
              setStep("password");
            }}
          >
            {t("login.code.back")}
          </Button>
          <Button variant="link" className="px-0" onClick={() => changeCodeKind(!recovery)}>
            {t(recovery ? "login.code.useApp" : "login.recovery.use")}
          </Button>
        </div>
        {recovery && (
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            <RichText text={t("login.recovery.none")} />
          </p>
        )}
      </LoginShell>
    );
  }

  return (
    <LoginShell title={t("login.title")} intro={t("login.intro")}>
      <form onSubmit={submit} className="space-y-5">
        <Field
          name="login"
          label={t("login.name")}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <PasswordInput
          name="password"
          label={t("login.password")}
          autoComplete="current-password"
          required
          hint={capsLock ? t("login.capsLock") : undefined}
          onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <FormError problem={error} />
        <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl">
          {t(busy ? "login.busy" : "login.submit")}
        </Button>
      </form>
      {providers.length > 0 && (
        <div className="mt-6 space-y-3">
          <div className="relative flex items-center justify-center">
            <span className="h-px flex-1 bg-border" />
            <span className="px-3 text-xs tracking-wide text-muted-foreground uppercase">{t("login.or")}</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <div className="space-y-2.5">
            {providers.map((p) => (
              <a
                key={p.provider}
                href={`/auth/${p.provider}`}
                className={buttonVariants({
                  variant: "secondary",
                  size: "lg",
                  className: "h-10 w-full justify-center gap-2.5 border border-border bg-muted/70 text-foreground hover:bg-muted",
                })}
              >
                <ProviderIcon id={p.provider} />
                <span>{p.buttonLabel || t("login.continueWith", { provider: p.label })}</span>
              </a>
            ))}
          </div>
        </div>
      )}
      <p className="mt-6 rounded-xl border border-dashed bg-muted/20 p-3 text-xs leading-relaxed text-muted-foreground">
        <RichText text={t("login.forgot")} />
      </p>
    </LoginShell>
  );
}
