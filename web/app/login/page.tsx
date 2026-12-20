"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthShell, FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { RichText } from "@/components/rich-text";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError } from "@/lib/api";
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
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);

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
      <AuthShell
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
          <Button type="submit" disabled={busy} className="h-10 w-full">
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
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t("login.title")} intro={t("login.intro")}>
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
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {t(busy ? "login.busy" : "login.submit")}
        </Button>
      </form>
      <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
        <RichText text={t("login.forgot")} />
      </p>
    </AuthShell>
  );
}
