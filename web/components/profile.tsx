"use client";

import { DIconCamera } from "@dokedu/icons/react";
import { useRef, useState, type ChangeEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { SettingsCard } from "@/components/settings-card";
import { Avatar } from "@/components/avatar";
import { useSetUser, useUser } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { api, ApiError, toApiError, type User } from "@/lib/api";
import { useText } from "@/lib/language";
import { PhotoCrop } from "@/components/photo-crop";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";

export function Profile() {
  const t = useText();
  const user = useUser();
  const setUser = useSetUser();
  const input = useRef<HTMLInputElement>(null);
  const [cropFile,setCropFile]=useState<File|null>(null);
  const [editing,setEditing]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function save(request: () => Promise<User>) {
    setError(null);
    setBusy(true);
    try {
      setUser(await request());
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  }

  async function choose(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so that the same file can be chosen again
    if (!file) return;
    setCropFile(file);
  }

  const rows = [
    [t("register.fullName"), user.fullName],
    [t("register.username"), user.username],
    [t("register.email"), user.email],
  ];
  return (
    <>
    <div className="grid items-stretch gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
      <SettingsCard className="flex h-full min-w-0 flex-col [&>div:last-child]:flex [&>div:last-child]:flex-1 [&>div:last-child]:flex-col" title={t("profile.photo")}>
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <Avatar user={user} className="size-24 border-4 border-background text-3xl shadow-sm" />
        <div className="space-y-1"><p className="text-lg font-semibold">{user.fullName}</p><p className="text-sm text-muted-foreground">{`@${user.username}`}</p></div>
        <div className="flex flex-wrap justify-center gap-2">
          <input ref={input} type="file" accept="image/*" aria-label={t("profile.choose")} className="sr-only" tabIndex={-1} onChange={choose} />
          <Button variant="secondary" size="lg" disabled={busy} onClick={() => input.current?.click()}>
            <DIconCamera />
            {t(user.avatar ? "profile.change" : "profile.upload")}
          </Button>
          {user.avatar && (
            <Button variant="ghost" size="lg" disabled={busy} onClick={() => save(api.deleteAvatar)}>
              {t("profile.remove")}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <div className="pb-5">
          <FormError problem={error} />
        </div>
      )}
      </SettingsCard>
      <SettingsCard className="flex h-full min-w-0 flex-col [&>div:last-child]:flex-1" title={t("profile.details")} action={<Button variant="outline" onClick={()=>setEditing(true)}>{t("profile.edit")}</Button>}>
      <dl className="space-y-5">
        {rows.map(([name, value]) => (
          <div key={name} className="space-y-2 text-sm">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 rounded-xl border bg-muted/30 px-3 py-2.5 font-medium break-all">{value}</dd>
          </div>
        ))}
      </dl>
      </SettingsCard>
    </div>
    {editing && <ProfileEditor user={user} onClose={()=>setEditing(false)} onSaved={updated=>{setUser(updated);setEditing(false);}}/>}
    {cropFile && <PhotoCrop file={cropFile} onClose={()=>setCropFile(null)} onSave={async photo=>{setUser(await api.setAvatar(photo));}}/>}
    </>
  );
}

function ProfileEditor({user,onClose,onSaved}:{user:User;onClose:()=>void;onSaved:(user:User)=>void}){
 const t=useText();
 const [form,setForm]=useState({fullName:user.fullName,username:user.username,email:user.email});
 return <FormDialog icon={DIconCamera} title={t("profile.edit")} text={t("profile.editText")} submitLabel={t("action.save")} onClose={onClose} onSubmit={async()=>onSaved(await api.updateProfile(form))}>
 {errors=><>
 <Field name="fullName" label={t("register.fullName")} required maxLength={100} autoComplete="name" value={form.fullName} error={errors.fullName} onChange={e=>setForm({...form,fullName:e.target.value})}/>
 <Field name="username" label={t("register.username")} required autoComplete="username" autoCapitalize="none" spellCheck={false} value={form.username} error={errors.username} onChange={e=>setForm({...form,username:e.target.value})}/>
 <Field name="email" label={t("register.email")} type="email" required autoComplete="email" value={form.email} error={errors.email} onChange={e=>setForm({...form,email:e.target.value})}/>
 </>}
 </FormDialog>;
}
