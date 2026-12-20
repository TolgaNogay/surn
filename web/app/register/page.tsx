"use client";

import { Check, Circle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AuthShell, Code, FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { PasswordInput } from "@/components/password-input";
import { SessionGate } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, ApiError, errorMessage } from "@/lib/api";
import { failedRules, passwordRules } from "@/lib/password";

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
  if (!code) {
    return (
      <AuthShell title="Kayıt linki gerekli" intro="Kayıt için kurulumun verdiği linki aç.">
        <p className="text-sm leading-relaxed">
          Linki sunucuda <Code>kloudera setup-link</Code> komutuyla görebilirsin.
        </p>
      </AuthShell>
    );
  }
  return <RegisterForm code={code} />;
}

const empty = { fullName: "", username: "", email: "", password: "", passwordConfirm: "" };

function RegisterForm({ code }: { code: string }) {
  const router = useRouter();
  const [values, setValues] = useState(empty);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const bind = (name: keyof typeof empty) => ({
    name,
    value: values[name],
    error: fields[name],
    required: true,
    onChange: (e: { target: { value: string } }) => {
      setValues({ ...values, [name]: e.target.value });
      setFields({ ...fields, [name]: "" });
    },
  });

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
    if (failedRules(values.password).length) problems.password = "Şifre aşağıdaki kuralların hepsine uymalı";
    if (values.password !== values.passwordConfirm) problems.passwordConfirm = "Şifreler aynı değil";
    if (Object.keys(problems).length) return fail(problems);

    setBusy(true);
    try {
      await api.register({ code, ...values });
      router.replace("/");
    } catch (e) {
      setBusy(false);
      setError(errorMessage(e));
      if (e instanceof ApiError) fail(e.fields);
    }
  }

  const failed = failedRules(values.password);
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
        <div className="space-y-3">
          <PasswordInput label="Şifre" autoComplete="new-password" {...bind("password")} />
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-sm" aria-label="Şifre kuralları">
            {passwordRules.map(({ rule, label }) => {
              const met = !failed.includes(rule);
              const Icon = met ? Check : Circle;
              return (
                <li
                  key={rule}
                  data-met={met}
                  className="flex items-center gap-2 text-muted-foreground data-[met=true]:text-primary"
                >
                  <Icon className={met ? "size-4" : "size-4 scale-50"} aria-hidden="true" />
                  <span>{label}</span>
                  {met && <span className="sr-only">(tamam)</span>}
                </li>
              );
            })}
          </ul>
        </div>
        <PasswordInput label="Şifre tekrar" autoComplete="new-password" {...bind("passwordConfirm")} />
        <FormError message={error} />
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {busy ? "Oluşturuluyor..." : "Hesabı oluştur"}
        </Button>
      </form>
    </AuthShell>
  );
}
