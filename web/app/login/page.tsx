"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthShell, Code, FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, ApiError, errorMessage } from "@/lib/api";

export default function LoginPage() {
  return (
    <SessionGate page="login">
      <LoginForm />
    </SessionGate>
  );
}

function LoginForm() {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [step, setStep] = useState<"password" | "code">("password");
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.login(login, password, code);
      router.replace("/");
    } catch (e) {
      setBusy(false);
      const codeNeeded = e instanceof ApiError && e.codeNeeded;
      if (codeNeeded) setStep("code");
      // The first time, the code field itself says what is missing.
      if (!codeNeeded || code) setError(errorMessage(e));
    }
  }

  function changeCodeKind(useRecovery: boolean) {
    setRecovery(useRecovery);
    setCode("");
    setError("");
  }

  if (step === "code") {
    return (
      <AuthShell
        title="Doğrulama kodu"
        intro={recovery ? "Kaydettiğin yedek kodlardan birini yaz." : "Telefonundaki doğrulama uygulamasında görünen kodu yaz."}
      >
        <form onSubmit={submit} className="space-y-5">
          <Field
            key={recovery ? "recovery" : "app"}
            name="code"
            label={recovery ? "Yedek kod" : "6 haneli kod"}
            inputMode={recovery ? "text" : "numeric"}
            autoComplete={recovery ? "off" : "one-time-code"}
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <FormError message={error} />
          <Button type="submit" disabled={busy} className="h-10 w-full">
            {busy ? "Doğrulanıyor..." : "Doğrula"}
          </Button>
        </form>
        <div className="mt-4 flex justify-between">
          <Button
            variant="link"
            className="px-0"
            onClick={() => {
              changeCodeKind(false);
              setPassword("");
              setStep("password");
            }}
          >
            Geri dön
          </Button>
          <Button variant="link" className="px-0" onClick={() => changeCodeKind(!recovery)}>
            {recovery ? "Uygulamadaki kodu kullan" : "Yedek kod kullan"}
          </Button>
        </div>
        {recovery && (
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Yedek kodun da yoksa sunucuda <Code>surn disable-2fa</Code> çalıştır.
          </p>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Giriş yap" intro="Sunucunu yönetmek için hesabına gir.">
      <form onSubmit={submit} className="space-y-5">
        <Field
          name="login"
          label="Kullanıcı adı veya e-posta"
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
          label="Şifre"
          autoComplete="current-password"
          required
          hint={capsLock ? "Caps Lock açık" : undefined}
          onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <FormError message={error} />
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {busy ? "Giriş yapılıyor..." : "Giriş yap"}
        </Button>
      </form>
      <p className="mt-6 text-sm leading-relaxed text-muted-foreground">
        Şifreni mi unuttun? Sunucuda <Code>surn reset-password</Code> çalıştır.
      </p>
    </AuthShell>
  );
}
