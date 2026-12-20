"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconBell, DIconClose, DIconCheck, DIconChevronUpDown } from "@dokedu/icons/react";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useState } from "react";
import { FormError } from "@/components/auth-shell";
import { Field } from "@/components/field";
import { LoadError } from "@/components/load-error";
import { PageHeader } from "@/components/page-header";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useLanguage, useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { names, type Channel, type Config } from "@/lib/notifications";
import type { Key } from "@/lib/text";

const events: Record<string, Key> = {
  live:"notify.live", failed:"notify.failed", cancelled:"notify.cancelled",
  start:"notify.start", stop:"notify.stop", cpu:"notify.cpu", ram:"notify.ram",
  disk:"notify.disk", docker:"notify.docker", login:"notify.login", denied:"notify.denied", test:"notify.test",
};
const groups: [Key,string[]][] = [
  ["app.deployments",["live","failed","cancelled"]],
  ["monitor.app",["start","stop"]],
  ["menu.servers",["cpu","ram","disk","docker"]],
  ["notify.security",["login","denied"]],
];

export function Notifications({channel}:{channel:Channel}) {
  return channel==="history" ? <History /> : <ChannelPage channel={channel} />;
}

function ChannelPage({channel}:{channel:Channel}) {
  const t=useText();
  const {data,error,reload}=useLoaded(useCallback(()=>api.notification(channel),[channel]));
  return <>
    {error && <LoadError problem={error} onRetry={reload}/>}
    {data ? <Editor channel={channel} initial={data}/> :
      <PageHeader title={t(names[channel])} above={t("menu.notifications")}/>}
  </>;
}

function Editor({channel,initial}:{channel:Channel;initial:Config}) {
  const t=useText();
  const email=channel==="email";
  const telegram=channel==="telegram";
  const [saved,setSaved]=useState({...initial,Provider:initial.Provider || (email?"smtp":""),Port:initial.Port || (email?587:0)});
  const [value,setValue]=useState(saved);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<ApiError|null>(null);
  const [notice,setNotice]=useState("");
  const [testId,setTestId]=useState<number>();
  const [toast,setToast]=useState<Key>();
  useEffect(()=>{
    if(!toast || toast==="notify.queued") return;
    const timer=setTimeout(()=>setToast(undefined),4000);
    return ()=>clearTimeout(timer);
  },[toast]);
  useEffect(()=>{
    if(!testId) return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    async function check(){
      try {
        const history=await api.history();
        if(!active) return;
        const result=history.find(d=>d.ID===testId);
        if(result?.State==="queued"){
          timer=setTimeout(check,1000);
          return;
        }
        setToast(result?.State==="sent"?"notify.sent":result?.State==="cancelled"?"notify.skipped":result?"notify.deliveryFailed":"menu.history");
      } catch(e){
        if(!active) return;
        setToast(undefined);
        setError(toApiError(e));
      }
      setTestId(undefined);
    }
    void check();
    return ()=>{active=false;clearTimeout(timer);};
  },[testId]);
  const smtp=email && value.Provider==="smtp";
  const canReuse=saved.Configured && saved.Provider===value.Provider && saved.Host===value.Host && saved.Port===value.Port && saved.User===value.User;
  const patch=(change:Partial<Config>)=>{setValue({...value,...change});setError(null);setNotice("");};

  async function submit(test:boolean) {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      if(test){
        const {id}=await api.testNotification(channel);
        setToast("notify.queued");
        setTestId(id);
      } else {
        await api.saveNotification(channel,value);
        const clean={...value,Configured:true,Secret:""};
        setSaved(clean);
        setValue(clean);
        setNotice(t("general.saved"));
      }
    } catch(e){if(test)setToast("notify.deliveryFailed");setError(toApiError(e));}
    finally{setBusy(false);}
  }

  function field(key:"Host"|"User"|"From"|"To"|"Chat"|"Secret",label:string,placeholder?:string) {
    const secret=key==="Secret";
    return <Field name={key} type={secret?"password":"text"} autoComplete={secret?"new-password":"off"}
      label={label} required={!secret||!canReuse} spellCheck={false} placeholder={secret&&canReuse?"••••••••••••••••":placeholder}
      ok={secret&&canReuse&&!value.Secret} hint={secret&&canReuse&&!value.Secret?t("notify.keep"):undefined} value={value[key]} onChange={e=>patch({[key]:e.target.value})}/>;
  }

  return <>
    <PageHeader title={t(names[channel])} above={t("menu.notifications")} actions={
      <Button variant="outline" size="lg" disabled={!!testId||busy||!saved.Configured||saved!==value} onClick={()=>void submit(true)}>
        <DIconBell/>{t("notify.test")}
      </Button>
    }/>
    {toast && createPortal(
      <div role="status" className="fixed right-4 bottom-4 z-[100] flex w-80 max-w-[calc(100vw-2rem)] items-center gap-3 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl duration-200 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 sm:right-6 sm:bottom-6">
        <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${toast==="notify.deliveryFailed"?"bg-destructive/10 text-destructive":"bg-primary/10 text-primary"}`}>
          {toast==="notify.sent" ? <DIconCheck className="size-5"/> : toast==="notify.deliveryFailed" ? <DIconClose className="size-5"/> : <DIconBell className="size-5"/>}
        </span>
        <div className="flex-1">
          <div className="text-xs text-muted-foreground">{t(names[channel])}</div>
          <div className="text-sm font-semibold">{t(toast)}</div>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label={t("action.close")} onClick={()=>setToast(undefined)}><DIconClose/></Button>
      </div>, document.body
    )}
    <form onSubmit={e=>{e.preventDefault();void submit(false)}}>
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <SettingsCard title={email?t("notify.provider"):t(names[channel])}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            {email && <ChoiceMenu label={t("notify.provider")} className="w-64" value={value.Provider}
              options={[["smtp","SMTP"],["resend","Resend"],["brevo","Brevo"]]}
              onChange={Provider=>patch({Provider,Secret:"",Host:"",User:"",Port:587})}/>}
            <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
              {t("notify.enabled")}
              <input type="checkbox" role="switch" className="peer sr-only" checked={value.Enabled} onChange={e=>patch({Enabled:e.target.checked})}/>
              <span className="flex h-5 w-9 rounded-full bg-muted-foreground/40 p-0.5 peer-checked:bg-primary peer-focus-visible:ring-2 peer-checked:*:translate-x-4">
                <span className="size-4 rounded-full bg-white shadow-sm transition-transform"/>
              </span>
            </label>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {smtp && <>
              {field("Host",t("notify.host"),"smtp.example.com")}
              <Field name="Port" required type="number" min={1} max={65535} label={t("resource.port")} value={value.Port||""} onChange={e=>patch({Port:Number(e.target.value)})}/>
              {field("User",t("notify.user"))}
            </>}
            {field("Secret",email?(smtp?t("notify.secret"):"API Key"):telegram?"Bot Token":"Webhook URL",email?undefined:telegram?"123456789:…":channel==="slack"?"https://hooks.slack.com/services/…":"https://…")}
            {(channel==="discord" || channel==="webhook") && (
              <div className="min-w-0 space-y-2">
                <div className="text-sm font-medium">{channel==="webhook" && "Discord · "}{t("notify.mention")}</div>
                <ChoiceMenu label={t("notify.mention")} className="h-10 w-full"
                  value={value.MentionHere ? "here" : "off"}
                  options={[["here",t("notify.here")],["off",t("notify.silent")]]}
                  onChange={option=>patch({MentionHere:option==="here"})}/>
                <p className="text-xs text-muted-foreground">{t("notify.critical")}</p>
              </div>
            )}
            {telegram && field("Chat","Chat ID","-1001234567890 / @channel")}
            {email && <>
              {field("From",t("notify.from"),"Surn <surn@example.com>")}
              {field("To",t("notify.to"),"admin@example.com")}
            </>}
          </div>
        </SettingsCard>
        {(telegram || channel==="slack") && <p className="text-sm text-muted-foreground">
          {t(telegram?"notify.telegramHelp":"notify.slackHelp")}
        </p>}
        <SettingsCard title={t("notify.events")}>
          <div className="grid gap-5 md:grid-cols-2">
            {groups.map(([key,options])=>{
              const selected=options.filter(o=>value.Events.includes(o));
              return <div key={key} className="min-w-0 space-y-2">
                <p className="text-sm font-medium">{t(key)}</p>
                <Menu.Root>
                  <Menu.Trigger aria-label={t(key)} render={<Button type="button" size="lg" variant="outline" className="h-10 w-full justify-between font-normal"/>}>
                    <span className="truncate">{selected.map(o=>t(events[o])).join(", ")||t("notify.none")}</span>
                    <span className="ml-auto rounded-md bg-muted px-1.5 text-xs text-muted-foreground">{selected.length+"/"+options.length}</span>
                    <DIconChevronUpDown className="text-muted-foreground"/>
                  </Menu.Trigger>
                  <Menu.Portal>
                    <Menu.Positioner align="start" sideOffset={5} className="z-50">
                      <Menu.Popup className={menuPopup+" min-w-[var(--anchor-width)]"}>
                        {options.map(o=><Menu.CheckboxItem key={o} className={menuRow} closeOnClick={false} checked={selected.includes(o)}
                          onCheckedChange={checked=>patch({Events:checked?[...value.Events,o]:value.Events.filter(v=>v!==o)})}>
                          {t(events[o])}
                          <Menu.CheckboxItemIndicator className="ml-auto text-primary"><DIconCheck className="size-4"/></Menu.CheckboxItemIndicator>
                        </Menu.CheckboxItem>)}
                      </Menu.Popup>
                    </Menu.Positioner>
                  </Menu.Portal>
                </Menu.Root>
              </div>;
            })}
          </div>
        </SettingsCard>
        <FormError problem={error}/>
        <div className="flex flex-wrap items-center justify-end gap-4">
          <span role="status" className="text-sm text-muted-foreground">{notice}</span>
          <Button type="submit" size="lg" disabled={value===saved||busy}>{t("action.save")}</Button>
        </div>
      </fieldset>
    </form>
    {email && <History emailOnly/>}
  </>;
}

function History({emailOnly=false}:{emailOnly?:boolean}){
  const t=useText();
  const {language}=useLanguage();
  const {data,error,reload}=useLoaded(emailOnly?api.emailHistory:api.history,()=>5000);
  const [failure,setFailure]=useState<ApiError|null>(null);
  const [busy,setBusy]=useState(false);
  async function retry(id:number){
    setBusy(true);setFailure(null);
    try{await api.retryNotification(id);await reload();}
    catch(e){setFailure(toApiError(e));}
    finally{setBusy(false);}
  }
  return <>
    {emailOnly ? <h2 className="mt-6 text-base font-semibold">{t("notify.mailLog")}</h2> : <PageHeader title={t("menu.history")} above={t("menu.notifications")}/>}
    {error && <LoadError problem={error} onRetry={reload}/>}
    <FormError problem={failure}/>
    <div className="divide-y rounded-xl border bg-card text-sm">
      {data?.length===0 && <p className="p-6 text-center text-muted-foreground">{t("monitor.empty")}</p>}
      {data?.map(d=><div key={d.ID} className="flex flex-wrap items-center gap-4 p-4">
        <time className="text-xs text-muted-foreground">{new Date((d.Finished||d.Created)*1000).toLocaleString(language)}</time>
        <b>{d.Provider?.toUpperCase()||t(names[d.Channel])}</b>
        {d.To && <span className="min-w-0 basis-56 break-all">{d.To}</span>}
        <span className="min-w-0 flex-1 basis-48 break-words">{t(events[d.Event])} {d.Detail}</span>
        <span className={d.State==="failed"?"text-destructive":"text-primary"}>{t(d.State==="failed"?"notify.deliveryFailed":d.State==="sent"?"notify.sent":d.State==="queued"?"notify.queued":"notify.skipped")}</span>
        {d.State==="failed" && <Button variant="outline" disabled={busy} onClick={()=>void retry(d.ID)}>{t("notify.retry")}</Button>}
      </div>)}
    </div>
  </>;
}
