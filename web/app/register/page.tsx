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
import { failedRules, passwordRules } from "@/lib/password";
import { fieldTexts, problemText } from "@/lib/text";
import { suggestUsername } from "@/lib/username";

export default function RegisterPage() {
  return (
    <SessionGate page="register">
      <Register />
    </SessionGate>
  );
}

function Register() {
  const t = useText();
  // The gate renders this only in the browser, so window is available.
  const [code] = useState(() => new URLSearchParams(window.location.search).get("code"));
  const [rejected, setRejected] = useState<ApiError | null>(null);
  if (!code || rejected) {
    return (
      <AuthShell title={t("register.link.title")} intro={rejected ? problemText(t, rejected) : t("register.link.intro")}>
        <p className="text-sm leading-relaxed">
          <RichText text={t("register.link.help")} />
        </p>
      </AuthShell>
    );
  }
  return <RegisterForm code={code} onRejected={setRejected} />;
}

const empty = { fullName: "", username: "", email: "", password: "", passwordConfirm: "" };

function RegisterForm({ code, onRejected }: { code: string; onRejected: (problem: ApiError) => void }) {
  const t = useText();
  const router = useRouter();
  const [values, setValues] = useState(empty);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [ownUsername, setOwnUsername] = useState(false);

  const texts = fieldTexts(t, fields);
  const bind = (name: keyof typeof empty) => ({
    name,
    value: values[name],
    error: texts[name],
    required: true,
    onChange: (e: { target: { value: string } }) => {
      const next = { ...values, [name]: e.target.value };
      if (name === "username") setOwnUsername(next.username !== "");
      if (name === "fullName" && !ownUsername) next.username = suggestUsername(next.fullName);
      setValues(next);
      setFields({ ...fields, [name]: "" });
    },
  });

  const failed = failedRules(values.password);
  const metCount = passwordRules.length - failed.length;
  const rules = failed.map((rule) => t(`password.${rule}`)).join(", ");
  const same = values.password === values.passwordConfirm;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fail = (problems: Record<string, string>) => {
      setFields(problems);
      const first = Object.keys(empty).find((name) => problems[name]);
      if (first) (form.elements.namedItem(first) as HTMLElement | null)?.focus();
    };
    setError(null);
    const problems: Record<string, string> = {};
    if (failed.length) problems.password = "password_weak";
    if (!same) problems.passwordConfirm = "password_mismatch";
    if (Object.keys(problems).length) return fail(problems);

    setBusy(true);
    try {
      await api.register({ code, ...values });
      router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) return onRejected(e);
      if (e instanceof ApiError && e.status === 409) return router.replace("/login");
      setBusy(false);
      setError(toApiError(e));
      if (e instanceof ApiError) fail(e.fields);
    }
  }

  return (
    <AuthShell title={t("register.title")} intro={t("register.intro")}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field label={t("register.fullName")} autoComplete="name" autoFocus {...bind("fullName")} />
        <Field
          label={t("register.username")}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          {...bind("username")}
        />
        <Field label={t("register.email")} type="email" autoComplete="email" {...bind("email")} />
        <div className="space-y-2">
          <PasswordInput
            label={t("register.password")}
            autoComplete="new-password"
            hint={failed.length ? t(values.password ? "password.missing" : "password.needed", { rules }) : t("password.ok")}
            ok={!failed.length}
            {...bind("password")}
            {...(fields.password === "password_weak" && { error: t("password.missing", { rules }) })}
          />
          <div className="grid grid-cols-5 gap-1" aria-hidden="true">
            {passwordRules.map((rule, i) => (
              <i
                key={rule}
                className={`h-1 rounded-full transition-colors ${i < metCount ? "bg-primary" : "bg-muted"}`}
              />
            ))}
          </div>
        </div>
        <PasswordInput
          label={t("register.passwordConfirm")}
          autoComplete="new-password"
          hint={values.passwordConfirm && t(same ? "register.same" : "register.different")}
          ok={same}
          {...bind("passwordConfirm")}
        />
        <FormError problem={error} />
        <Button type="submit" disabled={busy} className="h-10 w-full">
          {t(busy ? "register.busy" : "register.submit")}
        </Button>
      </form>
    </AuthShell>
  );
}
