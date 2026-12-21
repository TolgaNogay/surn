"use client";

import { DIconCheck, DIconMessageCircle, DIconPlus } from "@dokedu/icons/react";
import { useEffect, useState } from "react";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { SettingsCard } from "@/components/settings-card";
import { useUser } from "@/components/session-gate";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, type Feedback } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import type { Key } from "@/lib/text";

const kinds:Record<Feedback["kind"],Key>={bug:"feedback.bug",idea:"feedback.idea",question:"feedback.question"};
const empty={kind:"idea" as Feedback["kind"],title:"",message:"",page:""};

export function FeedbackPage(){
 const t=useText();
 const user=useUser();
 const {language}=useLanguage();
 const [open,setOpen]=useState(true);
 const [value,setValue]=useState({...empty});
 const [sending,setSending]=useState(false);
 const [sent,setSent]=useState(false);
 const history=useLoaded(api.feedback);
 useEffect(()=>{
 if(!sent)return;
 const timer=setTimeout(()=>setSent(false),5000);
 return ()=>clearTimeout(timer);
 },[sent]);
 const action=<Button onClick={()=>setOpen(true)}><DIconPlus/>{t("feedback.new")}</Button>;
 return <div className="space-y-6">
 <section className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border bg-primary/5 p-5 sm:p-6">
 <div className="flex items-start gap-4">
 <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><DIconMessageCircle className="size-5"/></span>
 <div><h2 className="text-lg font-semibold tracking-tight">{t("feedback.introTitle")}</h2><p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">{t("feedback.intro")}</p></div>
 </div>{action}
 </section>
 <SettingsCard title={t("feedback.history")}>
 <div className="space-y-4">
 <p className="text-xs leading-relaxed text-muted-foreground">{t("feedback.historyText")}</p>
 {history.error&&<LoadError problem={history.error} onRetry={history.reload}/>}
 {!history.data&&!history.error&&<p className="text-sm text-muted-foreground">{t("loading")}</p>}
 {history.data?.length===0&&<div className="rounded-xl border border-dashed p-8 text-center"><DIconMessageCircle className="mx-auto mb-3 size-6 text-muted-foreground"/><p className="text-sm text-muted-foreground">{t("feedback.empty")}</p></div>}
 <div className="space-y-3">{history.data?.map(entry=><details key={entry.id} className="rounded-xl border p-4">
 <summary className="cursor-pointer break-words text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">{entry.title}</summary>
 <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
 <span className="rounded-full bg-muted px-2 py-0.5">{t(kinds[entry.kind])}</span>
 <span className={entry.state==="failed"?"text-destructive":entry.state==="sent"?"text-primary":""}>{t(entry.state==="sent"?"feedback.delivered":entry.state==="failed"?"notify.deliveryFailed":"feedback.draft")}</span>
 <time dateTime={new Date(entry.created*1000).toISOString()}>{new Date(entry.created*1000).toLocaleString(language)}</time>
 </div>
 <p className="mt-3 break-words whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">{entry.message}</p>
 {entry.page&&<p className="mt-2 break-all font-mono text-xs text-muted-foreground">{entry.page}</p>}
 </details>)}</div>
 </div>
 </SettingsCard>
 {sent&&<div role="status" className="fixed right-5 bottom-5 z-50 flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-2xl border bg-popover p-4 text-sm shadow-xl"><span className="grid size-9 place-items-center rounded-full bg-primary/10 text-primary"><DIconCheck/></span><div><p className="font-medium">{t("feedback.mailOpened")}</p><p className="max-w-sm text-xs text-muted-foreground">{t("feedback.mailNote")}</p></div></div>}
 {open&&<FormDialog wide icon={DIconMessageCircle} title={t("feedback.help")} text={t("feedback.intro")} submitLabel={t(sending?"feedback.sending":"feedback.send")} submitDisabled={sending||value.title.trim().length<3||value.message.trim().length<10} onClose={()=>{if(!sending)setOpen(false);}} footerAction={<span className="max-w-sm text-xs text-muted-foreground">{t("feedback.reply",{email:user.email})}</span>} onSubmit={async()=>{
 setSending(true);
 try{
 await api.createFeedback(value);
 const body=[value.message,"","Type: "+value.kind,"Reply email: "+user.email].join("\n");
 window.location.assign("mailto:help@surn.dev?"+new URLSearchParams({subject:value.title,body}).toString().replaceAll("+","%20"));
 setOpen(false);setSent(true);
 await history.reload();
 }catch(e){void history.reload();throw e;}
 finally{setSending(false);}
 }}>
 {errors=><>
 <div className="space-y-2"><p className="text-sm font-medium">{t("feedback.kind")}</p><ChoiceMenu label={t("feedback.kind")} className="w-full" value={value.kind} options={Object.entries(kinds).map(([key,label])=>[key,t(label)])} onChange={kind=>setValue({...value,kind:kind as Feedback["kind"]})}/></div>
 <Field name="title" label={t("feedback.title")} value={value.title} onChange={e=>setValue({...value,title:e.target.value})} required minLength={3} maxLength={120} error={errors.title} placeholder={t("feedback.titlePlaceholder")}/>
 <Field name="message" label={t("feedback.message")} value={value.message} onChange={e=>setValue({...value,message:e.target.value})} required minLength={10} maxLength={6000} multiline={7} error={errors.message} placeholder={t(value.kind==="bug"?"feedback.bugPlaceholder":"feedback.messagePlaceholder")}/>
 </>}
 </FormDialog>}
 </div>;
}
