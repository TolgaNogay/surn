"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ClipboardEvent, type KeyboardEvent } from "react";
import { LoginShell } from "@/components/login-shell";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { PasskeyLogin } from "@/components/passkeys";
import { ProviderIcon } from "@/components/provider-icon";
import { RichText } from "@/components/rich-text";
import { SessionGate } from "@/components/session-gate";
import { Button, buttonVariants } from "@/components/ui/button";
import { api, ApiError, toApiError, type PublicAuthProvider } from "@/lib/api";
import { addonReturnPath } from "@/lib/addon-return";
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
  const [returnTo] = useState(() => {
    if (typeof window === "undefined") return "";
    return addonReturnPath(new URLSearchParams(window.location.search).get("redirect") ?? "");
  });

  function finishLogin() {
    if (returnTo) window.location.replace(returnTo);
    else router.replace("/");
  }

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
  const codeInputs = useRef<Array<HTMLInputElement | null>>([]);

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
      finishLogin();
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

  function formatLoginCode(value: string, useRecovery: boolean) {
    const normalized = useRecovery
      ? value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16)
      : value.replace(/\D/g, "").slice(0, 6);
    return useRecovery
      ? normalized.match(/.{1,4}/g)?.join("-") ?? ""
      : normalized.length > 3 ? `${normalized.slice(0, 3)}-${normalized.slice(3)}` : normalized;
  }

  function changeOtpDigit(index: number, value: string) {
    const digits = value.replace(/\D/g, "");
    if (!digits) {
      const next = code.slice(0, index) + code.slice(index + 1);
      setCode(next);
      return;
    }
    if (digits.length > 1) {
      const pasted = (code.slice(0, index) + digits + code.slice(index + 1)).slice(0, 6);
      setCode(pasted);
      codeInputs.current[Math.min(index + digits.length, 5)]?.focus();
      return;
    }
    const next = (code.slice(0, index) + digits + code.slice(index + 1)).slice(0, 6);
    setCode(next);
    if (index < 5) codeInputs.current[index + 1]?.focus();
  }

  function handleOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !code[index] && index > 0) {
      codeInputs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowLeft" && index > 0) codeInputs.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < 5) codeInputs.current[index + 1]?.focus();
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>, index: number) {
    const digits = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!digits) return;
    event.preventDefault();
    const pasted = (code.slice(0, index) + digits + code.slice(index + 1)).slice(0, 6);
    setCode(pasted);
    codeInputs.current[Math.min(index + digits.length, 5)]?.focus();
  }

  if (step === "code") {
    return (
      <LoginShell
        title={t("login.code.title")}
        intro={t(recovery ? "login.recovery.intro" : "login.code.intro")}
      >
        <form onSubmit={submit} className="space-y-6">
          {recovery ? (
            <Field
              name="code"
              label={t("login.recovery.label")}
              type="text"
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder={t("login.recovery.placeholder")}
              maxLength={19}
              className="h-14 text-center font-mono text-xl tracking-[0.16em] placeholder:text-sm placeholder:tracking-[0.12em] sm:h-16"
              autoFocus
              required
              value={formatLoginCode(code, true)}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16))}
            />
          ) : (
            <div className="space-y-3">
              <label id="code-label" className="text-sm leading-none font-medium">{t("login.code.label")}</label>
              <div className="flex items-center justify-start gap-1.5 sm:gap-2" role="group" aria-labelledby="code-label">
                {Array.from({ length: 6 }, (_, index) => (
                  <span key={index} className="contents">
                    {index === 3 && <span aria-hidden="true" className="px-0.5 text-lg text-muted-foreground/60 sm:px-1">{"–"}</span>}
                    <input
                      ref={(element) => { codeInputs.current[index] = element; }}
                      aria-label={`${t("login.code.label")} ${index + 1}`}
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      autoFocus={index === 0}
                      inputMode="numeric"
                      pattern="[0-9]*"
                      required
                      value={code[index] ?? ""}
                      onChange={(event) => changeOtpDigit(index, event.target.value)}
                      onKeyDown={(event) => handleOtpKeyDown(index, event)}
                      onPaste={(event) => handleOtpPaste(event, index)}
                      className="h-12 w-10 rounded-lg border border-border bg-muted/30 text-center font-mono text-xl font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:bg-background focus:ring-2 focus:ring-primary/20 sm:h-14 sm:w-12"
                    />
                  </span>
                ))}
              </div>
            </div>
          )}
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
          placeholder={t("login.namePlaceholder")}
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
          placeholder={t("login.passwordPlaceholder")}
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
                href={`/auth/${p.provider}${returnTo ? "?redirect=" + encodeURIComponent(returnTo) : ""}`}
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
      <PasskeyLogin disabled={busy} onBusy={setBusy} onSuccess={finishLogin} />
      <p className="mt-6 rounded-xl border border-dashed bg-muted/20 p-3 text-xs leading-relaxed text-muted-foreground">
        <RichText text={t("login.forgot")} />
      </p>
    </LoginShell>
  );
}
