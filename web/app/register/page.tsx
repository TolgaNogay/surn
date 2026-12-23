"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { LoginShell } from "@/components/login-shell";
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
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const code = params.get("code");
  const invite = params.get("invite");
  const [rejected, setRejected] = useState<ApiError | null>(null);
  if (invite) {
    return <InviteAccept token={invite} />;
  }
  if (!code || rejected) {
    return (
      <LoginShell title={t("register.link.title")} intro={rejected ? problemText(t, rejected) : t("register.link.intro")}>
        <p className="text-sm leading-relaxed">
          <RichText text={t("register.link.help")} />
        </p>
      </LoginShell>
    );
  }
  return <RegisterForm code={code} onRejected={setRejected} />;
}

function InviteAccept({ token }: { token: string }) {
  const t = useText();
  const router = useRouter();
  const [info, setInfo] = useState<{ teamName: string; email: string; role: string } | null>(null);
  const [lookupError, setLookupError] = useState<ApiError | null>(null);
  const [step, setStep] = useState<"name" | "password">("name");
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [ownUsername, setOwnUsername] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useState(() => {
    void api
      .teamInviteLookup(token)
      .then((res) => setInfo(res))
      .catch((e) => setLookupError(toApiError(e)));
  });

  if (lookupError) {
    return (
      <LoginShell title={t("register.invite.invalidTitle")} intro={problemText(t, lookupError)}>
        <Button type="button" variant="outline" size="lg" className="w-full" onClick={() => router.replace("/login")}>
          {t("register.invite.goLogin")}
        </Button>
      </LoginShell>
    );
  }

  if (!info) {
    return (
      <LoginShell title={t("register.invite.title")} intro={t("register.invite.loading")}>
        <div className="h-10" />
      </LoginShell>
    );
  }

  const texts = fieldTexts(t, fields);
  const failed = failedRules(password);
  const metCount = passwordRules.length - failed.length;
  const rules = failed.map((rule) => t(`password.${rule}`)).join(", ");
  const same = password === passwordConfirm;

  function nextStep(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const problems: Record<string, string> = {};
    if (fullName.trim().length < 2) problems.fullName = "form_invalid";
    if (username.trim().length < 2) problems.username = "form_invalid";
    if (Object.keys(problems).length > 0) {
      setFields(problems);
      return;
    }
    setFields({});
    setStep("password");
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const problems: Record<string, string> = {};
    if (failed.length) problems.password = "password_weak";
    if (!same) problems.passwordConfirm = "password_mismatch";
    if (Object.keys(problems).length > 0) {
      setFields(problems);
      return;
    }
    setBusy(true);
    try {
      await api.acceptTeamInvite({
        token,
        name: fullName.trim(),
        username: username.trim(),
        password,
        passwordConfirm,
      });
      router.replace("/");
    } catch (err) {
      setBusy(false);
      setError(toApiError(err));
      if (err instanceof ApiError) {
        setFields(err.fields);
        if (err.fields.fullName || err.fields.username) {
          setStep("name");
        }
      }
    }
  }

  const introParts = t("register.invite.intro", {
    team: "\u0000TEAM\u0000",
    email: "\u0000EMAIL\u0000",
  }).split(/(\u0000TEAM\u0000|\u0000EMAIL\u0000)/);

  return (
    <LoginShell
      title={t("register.invite.title")}
      intro={introParts.map((part, i) => {
        if (part === "\u0000TEAM\u0000") {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {info.teamName}
            </strong>
          );
        }
        if (part === "\u0000EMAIL\u0000") {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {info.email}
            </strong>
          );
        }
        return part;
      })}
    >
      {step === "name" ? (
        <form className="space-y-4" onSubmit={nextStep} noValidate>
          <FormError problem={error} />
          <Field name="email" label={t("register.email")} value={info.email} readOnly />
          <Field
            name="fullName"
            label={t("register.fullName")}
            autoComplete="name"
            required
            autoFocus
            value={fullName}
            error={texts.fullName}
            onChange={(e) => {
              const val = e.target.value;
              setFullName(val);
              if (!ownUsername) setUsername(suggestUsername(val));
              setFields({ ...fields, fullName: "" });
            }}
          />
          <Field
            name="username"
            label={t("register.username")}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={username}
            error={texts.username}
            onChange={(e) => {
              const val = e.target.value;
              setUsername(val);
              setOwnUsername(val !== "");
              setFields({ ...fields, username: "" });
            }}
          />
          <Button type="submit" size="lg" className="w-full">
            {t("register.invite.next")}
          </Button>
        </form>
      ) : (
        <form className="space-y-4" onSubmit={submit} noValidate>
          <div className="space-y-2">
            <PasswordInput
              name="password"
              label={t("register.password")}
              autoComplete="new-password"
              autoFocus
              value={password}
              hint={failed.length ? t(password ? "password.missing" : "password.needed", { rules }) : t("password.ok")}
              ok={!failed.length}
              error={fields.password === "password_weak" ? t("password.missing", { rules }) : texts.password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFields({ ...fields, password: "" });
              }}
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
              name="passwordConfirm"
            label={t("register.passwordConfirm")}
            autoComplete="new-password"
            value={passwordConfirm}
            hint={passwordConfirm ? t(same ? "register.same" : "register.different") : undefined}
            ok={same}
            error={texts.passwordConfirm}
            onChange={(e) => {
              setPasswordConfirm(e.target.value);
              setFields({ ...fields, passwordConfirm: "" });
            }}
          />
          <FormError problem={error} />
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="lg" disabled={busy} onClick={() => setStep("name")}>
              {t("action.back")}
            </Button>
            <Button type="submit" size="lg" className="flex-1" disabled={busy}>
              {busy ? t("register.invite.busy") : t("register.invite.submit")}
            </Button>
          </div>
        </form>
      )}
    </LoginShell>
  );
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
    <LoginShell title={t("register.title")} intro={t("register.intro")}>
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
    </LoginShell>
  );
}
