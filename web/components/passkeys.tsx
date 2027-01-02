"use client";

import { DIconKey, DIconPlus } from "@dokedu/icons/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { PasswordInput } from "@/components/password-input";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, type ApiError, type Passkey } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { createPasskey, getPasskey, passkeyError, passkeysSupported } from "@/lib/passkeys";

const subscribeSupport = () => () => {};
const serverSupport = () => false;

export function Passkeys() {
  const t = useText();
  const { language } = useLanguage();
  const { data, error, reload } = useLoaded(api.passkeys);
  const [action, setAction] = useState<"add" | Passkey | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const supported = useSyncExternalStore(subscribeSupport, passkeysSupported, serverSupport);
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;
  function open(next: "add" | Passkey) { setName(""); setPassword(""); setAction(next); }
  return <>
    <SettingsCard title={t("passkey.title")} action={<Button variant="outline" disabled={!supported || !data.available || data.keys.length >= 20} onClick={() => open("add")}><DIconPlus />{t("passkey.add")}</Button>}>
      <div className="space-y-2"><p className="text-sm leading-6 text-muted-foreground">{t("passkey.description")}</p>{(!supported || !data.available) && <p className="text-sm text-muted-foreground">{t("error.passkey_unavailable")}</p>}</div>
      {data.keys.length === 0 ? <p className="text-sm text-muted-foreground">{t("passkey.empty")}</p> : data.keys.map(key => <div key={key.id} className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1"><p className="text-sm font-medium break-words">{key.name}</p><p className="text-xs text-muted-foreground">{t("passkey.created", { date: new Date(key.createdAt * 1000).toLocaleDateString(language) })}</p><p className="text-xs text-muted-foreground">{key.lastUsedAt ? t("passkey.lastUsed", { date: new Date(key.lastUsedAt * 1000).toLocaleString(language) }) : t("passkey.neverUsed")}</p></div>
        <Button size="sm" variant="destructive" onClick={() => open(key)}>{t("profile.remove")}</Button>
      </div>)}
    </SettingsCard>
    {action && <FormDialog icon={DIconKey} title={t(action === "add" ? "passkey.add" : "passkey.delete")} text={t(action === "add" ? "passkey.addText" : "passkey.deleteText")} submitLabel={t(busy ? "passkey.waiting" : action === "add" ? "passkey.add" : "action.confirmDelete")} submitDisabled={busy || !password || (action === "add" && !name.trim())} submitVariant={action === "add" ? "default" : "destructive"} onClose={() => { if (!busy) setAction(null); }} onSubmit={async () => {
      setBusy(true);
      try {
        if (action === "add") {
          const options = await api.beginPasskeyRegistration(name, password);
          const credential = await createPasskey(options.publicKey);
          await api.finishPasskeyRegistration(credential);
        } else await api.deletePasskey(action.id, password);
        setAction(null); await reload();
      } catch (e) { throw passkeyError(e); }
      finally { setBusy(false); }
    }}>{errors => <>
      {action === "add" ? <Field name="name" label={t("passkey.name")} value={name} onChange={e => setName(e.target.value)} error={errors.name} required /> : <p className="text-sm">{action.name}</p>}
      <PasswordInput name="passkey-password" label={t("appBackup.password")} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} error={errors.password} required />
    </>}</FormDialog>}
  </>;
}

export function PasskeyLogin({ disabled, onBusy, onSuccess }: { disabled: boolean; onBusy: (busy: boolean) => void; onSuccess: () => void }) {
  const t = useText();
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    if (!passkeysSupported()) return;
    let active = true;
    void api.passkeyStatus().then(value => { if (active) setAvailable(value.available); }).catch(() => {});
    return () => { active = false; };
  }, []);
  if (!available) return null;
  return <div className="mt-3 space-y-3">
    <Button className="h-11 w-full rounded-xl" variant="outline" disabled={disabled} onClick={async () => {
      onBusy(true); setError(null);
      try { const options = await api.beginPasskeyLogin(); const credential = await getPasskey(options.publicKey); await api.finishPasskeyLogin(credential); onSuccess(); }
      catch (e) { setError(passkeyError(e)); }
      finally { onBusy(false); }
    }}><DIconKey />{t("passkey.login")}</Button>
    <FormError problem={error} />
  </div>;
}
