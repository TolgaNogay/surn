"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError } from "@/components/auth-shell";
import { PasswordInput } from "@/components/password-input";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { failedRules } from "@/lib/password";
import { fieldTexts } from "@/lib/text";

export function ChangePassword(){
 const t=useText();
 const router=useRouter();
 const [password,setPassword]=useState("");
 const [next,setNext]=useState("");
 const [confirm,setConfirm]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<ApiError|null>(null);
 const fields=fieldTexts(t,error?.fields);
 const missing=failedRules(next);
 const weak=next.length>0 && missing.length>0;
 const mismatch=confirm.length>0 && next!==confirm;
 const valid=missing.length===0 && [...next.normalize("NFC")].length<=128;
 const missingText=t("password.missing",{rules:missing.map(rule=>t(`password.${rule}`)).join(", ")});

 async function submit(e:FormEvent){
 e.preventDefault();
 if(busy||!valid||next!==confirm)return;
 setBusy(true);setError(null);
 try{
 await api.changePassword(password,next,confirm);
 router.replace("/login");
 router.refresh();
 }catch(e){setError(toApiError(e));setBusy(false);}
 }
 return <SettingsCard className="flex h-full min-w-0 flex-col [&>div:last-child]:flex-1" title={t("passwordChange.title")}>
 <form onSubmit={submit}>
 <fieldset disabled={busy} className="space-y-5">
 <p className="text-sm text-muted-foreground">{t("passwordChange.notice")}</p>
 <div className="grid gap-5 2xl:grid-cols-2">
 <div className="2xl:col-span-2"><PasswordInput name="password" label={t("passwordChange.current")} autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)} error={fields.password}/></div>
 <PasswordInput name="newPassword" label={t("passwordChange.new")} hint={valid?t("password.ok"):t("passwordChange.rules")} ok={valid} autoComplete="new-password" required minLength={12} value={next} onChange={e=>setNext(e.target.value)} error={weak?missingText:fields.newPassword}/>
 <PasswordInput name="passwordConfirm" label={t("passwordChange.confirm")} autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)} error={mismatch?t("error.password_mismatch"):fields.passwordConfirm} hint={confirm && !mismatch?t("password.ok"):undefined} ok={!!confirm&&!mismatch}/>
 </div>
 <FormError problem={error}/>
 <div className="flex justify-end"><Button type="submit" disabled={busy||!password||!valid||next!==confirm}>{t("passwordChange.title")}</Button></div>
 </fieldset>
 </form>
 </SettingsCard>;
}
