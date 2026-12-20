"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthShell, Code, FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, ApiError, errorMessage } from "@/lib/api";
import { failedRules, missingText, passwordRules } from "@/lib/password";
import { suggestUsername } from "@/lib/username";

export default function RegisterPage() {
  return (
    <SessionGate page="register">
      <Register />
    </SessionGate>
  );
}

function Register() {
  // The gate renders this only in the browser, so window is available.
  const [code] = useState(() => new URLSearchParams(window.location.search).get("code"));
  const [rejected, setRejected] = useState("");
  if (!code || rejected) {
    return (
      <AuthShell title="Kayıt linki gerekli" intro={rejected || "Kayıt için kurulumun verdiği linki aç."}>
        <p className="text-sm leading-relaxed">
          Güncel linki sunucuda <Code>kloudera setup-link</Code> komutuyla görebilirsin. Linkin tamamını kopyala.
        </p>
      </AuthShell>
    );
  }
  return <RegisterForm code={code} onRejected={setRejected} />;
}

const empty = { fullName: "", username: "", email: "", password: "", passwordConfirm: "" };

function RegisterForm({ code, onRejected }: { code: string; onRejected: (message: string) => void }) {
  const router = useRouter();
  const [values, setValues] = useState(empty);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ownUsername, setOwnUsername] = useState(false);

  const bind = (name: keyof typeof empty) => ({
    name,
    value: values[name],
    error: fields[name],
    required: true,
    onChange: (e: { target: { value: string } }) => {
      const next = { ...values, [name]: e.target.value };
      if (name === "username") setOwnUsername(next.username !== "");
      if (name === "fullName" && !ownUsername) next.username = suggestUsername(next.fullName);
      setValues(next);
      setFields({ ...fields, [name]: "" });
    },
  });

  const missing = missingText(values.password);
  const metCount = passwordRules.length - failedRules(values.password).length;
  const same = values.password === values.passwordConfirm;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fail = (problems: Record<string, string>) => {
      setFields(problems);
      const first = Object.keys(empty).find((name) => problems[name]);
      if (first) (form.elements.namedItem(first) as HTMLElement | null)?.focus();
    };
    setError("");
    const problems: Record<string, string> = {};
    if (missing) problems.password = missing;
    if (!same) problems.passwordConfirm = "Şifreler aynı değil";
    if (Object.keys(problems).length) return fail(problems);

    setBusy(true);
    try {
      await api.register({ code, ...values });
      router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) return onRejected(e.message);
      if (e instanceof ApiError && e.status === 409) return router.replace("/login");
      setBusy(false);
      setError(errorMessage(e));
      if (e instanceof ApiError) fail(e.fields);
    }
  }

  return (
    <AuthShell title="Admin hesabını oluştur" intro="İlk hesap admin olur, sonra kayıt kapanır.">
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label="Ad soyad" autoComplete="name" autoFocus {...bind("fullName")} />
        <Field
          label="Kullanıcı adı"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...bind("username")}
        />
        <Field label="E-posta" type="email" autoComplete="email" {...bind("email")} />
        <div className="space-y-2">
          <PasswordInput
            label="Şifre"
            autoComplete="new-password"
            hint={missing.replace("Eksik", values.password ? "Eksik" : "Gerekli") || "Şifre uygun"}
            ok={!missing}
            {...bind("password")}
          />
          <div className="grid grid-cols-5 gap-1" aria-hidden="true">
            {passwordRules.map(({ rule }, i) => (
              <i
                key={rule}
                className={`h-1 rounded-full transition-colors ${i < metCount ? "bg-primary" : "bg-muted"}`}
              />
            ))}
          </div>
        </div>
        <PasswordInput
          label="Şifre tekrar"
          autoComplete="new-password"
          hint={values.passwordConfirm && (same ? "Şifreler aynı" : "Şifreler henüz aynı değil")}
          ok={same}
          {...bind("passwordConfirm")}
        />
        <FormError message={error} />
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {busy ? "Oluşturuluyor..." : "Hesabı oluştur"}
        </Button>
      </form>
    </AuthShell>
  );
}
