"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthShell, Code, FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";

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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.login(login, password);
      router.replace("/");
    } catch (e) {
      setBusy(false);
      setError(errorMessage(e));
    }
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
        Şifreni mi unuttun? Sunucuda <Code>kloudera reset-password</Code> çalıştır.
      </p>
    </AuthShell>
  );
}
