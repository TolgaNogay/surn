"use client";

import { ChoiceMenu } from "@/components/ui/choice-menu";

import { Menu } from "@base-ui/react/menu";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { DIconChevronUpDown, DIconGlobe, DIconPlus } from "@dokedu/icons/react";
import { useState } from "react";
import { useApp } from "@/components/app";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { RichText } from "@/components/rich-text";
import { SearchInput } from "@/components/search-input";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { api, type DomainRecord } from "@/lib/api";
import { useText } from "@/lib/language";

const blank: DomainRecord = { host: "", path: "", http: false, port: 0, redirect: false, noIndex: false, permanent: false };

export function Domain() {
  const { app, run, busy, reload } = useApp();
  const t = useText();
  const rows = app.domains ?? [];
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<number>();
  const [dns, setDns] = useState<Record<string, string[] | null>>({});
  const [saved, setSaved] = useState(false);
  const visible = rows.filter(d => d.host.includes(search.trim().toLowerCase()));
  const permanent = !!rows[0]?.permanent;

  async function save(next: DomainRecord[]) {
    await api.setDomains(app.id, next);
    await reload();
    setEdit(undefined);
    setDns({});
    setSearch("");
    setSaved(true);
  }

  return <>
    <section className="min-w-0 rounded-2xl border border-b-2 bg-muted/50 p-1.5">
      <header className="flex flex-wrap items-center gap-2 px-2 py-2.5">
        <h2 className="mr-auto text-sm font-semibold">{t("domain.list")}</h2>
        <span role="status" className="text-xs text-muted-foreground">{saved && t("general.saved")}</span>
        <div className="order-last w-full sm:order-none sm:w-60">
          <SearchInput label={t("domain.search")} value={search} onChange={setSearch} />
        </div>
        <Button variant="outline" size="lg" disabled={busy || !rows.length} onClick={() => void run(async () => setDns(await api.dns(app.id)))}>
          <DIconGlobe />{"DNS"}
        </Button>
        <Button size="lg" disabled={busy} onClick={() => {setSaved(false); setEdit(rows.length)}}>
          <DIconPlus />{t("app.addDomain")}
        </Button>
      </header>
      <div className="overflow-x-auto rounded-xl border bg-card shadow-xs">
        {visible.length ? <table className="w-full text-center text-sm">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr className="*:px-3 *:py-3 *:font-medium">
              <th className="w-full min-w-56 text-left">{t("resource.domain")}</th>
              <th>{t("domain.upgrade")}</th><th>{t("domain.redirect")}</th>
              <th>{t("domain.port")}</th><th>{t("domain.index")}</th>
              <th className="min-w-32">{t("domain.dns")}</th><th>{t("overview.actions")}</th>
            </tr>
          </thead>
          <tbody>{visible.map(d => {
            const i = rows.indexOf(d);
            const url = app.links?.[i];
            const local = d.host.endsWith(".localhost");
            const ips = dns[d.host];
            return <tr key={d.host} className="border-t *:px-3 *:py-3">
              <td><div className="flex items-center gap-2 text-left">
                <DIconGlobe className="size-4 shrink-0 text-muted-foreground" />
                <a className="break-all underline decoration-border underline-offset-4 hover:text-primary" href={url} target="_blank" rel="noreferrer">{url ?? d.host}</a>
              </div></td>
              <td>{local || d.http ? t("domain.off") : "HTTP → HTTPS"}</td>
              <td className="break-all">{d.redirect ? rows[0].host : t("domain.off")}</td>
              <td>{d.redirect ? "—" : d.port || app.port}</td>
              <td>{d.noIndex ? "✕" : "✓"}</td>
              <td className="text-xs break-words">{local ? t("domain.local") : ips === undefined ? "—" : ips?.join(", ") || t("domain.failed")}</td>
              <td><Button variant="ghost" aria-label={t("domain.edit")+" "+d.host} disabled={busy} onClick={() => {setSaved(false);setEdit(i)}}>{"•••"}</Button></td>
            </tr>
          })}</tbody>
        </table> : <div className="space-y-2 px-4 py-8 text-center text-sm text-muted-foreground">
          <p>{rows.length ? t("domain.empty") : t("app.noDomain")}</p>
          {!rows.length && <RichText text={t("app.localDomain", {name: app.name})} />}
        </div>}
      </div>
    </section>
    <SettingsCard title={t("domain.redirects")}>
      <div>
        <div className="space-y-2 text-sm sm:w-1/2">
          <span>{t("domain.type")}</span>
          <ChoiceMenu label={t("domain.type")} className="flex h-10 w-full" disabled={!rows.length || busy}
            value={permanent ? "301" : "302"}
            options={[["302", t("domain.temporary")+" (302)"], ["301", t("domain.permanent")+" (301)"]]}
            onChange={v => void run(() => save([{...rows[0], permanent:v==="301"}, ...rows.slice(1)]))} />
        </div>
      </div>
    </SettingsCard>
    {edit !== undefined && <DomainDialog index={edit} save={save} close={() => setEdit(undefined)} />}
  </>;
}

function DomainSwitch({ label, detail, checked, onChange }: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-muted/40">
      <span className="min-w-0 font-medium">
        {label}
        {detail && <span className="mt-0.5 block text-xs font-normal break-all text-muted-foreground">{detail}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span aria-hidden className="flex h-5 w-9 shrink-0 items-center rounded-full bg-muted-foreground/40 p-0.5 transition-colors peer-checked:bg-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 peer-checked:*:translate-x-4">
        <span className="size-4 rounded-full bg-white shadow-sm motion-safe:transition-transform" />
      </span>
    </label>
  );
}

function DomainDialog({index, save, close}: {index:number; save:(rows:DomainRecord[])=>Promise<void>; close:()=>void}) {
  const {app} = useApp();
  const rows = app.domains ?? [];
  const t = useText();
  const [item, setItem] = useState(rows[index] ?? blank);
  const [port, setPort] = useState(item.port ? String(item.port) : "");
  const local = item.host.trim().toLowerCase().endsWith(".localhost");
  const patch = (change:Partial<DomainRecord>) => setItem({...item,...change});

  async function submit() {
    const next = [...rows];
    next[index] = {...item, http: local || item.http, port: !port ? 0 : /^[1-9]\d{0,4}$/.test(port) ? Number(port) : -1};
    await save(next);
  }

  async function remove() {
    const next = rows.filter((_,i)=>i!==index);
    if (!index && next.length) next[0] = {...next[0], redirect:false, permanent:rows[0].permanent};
    await save(next);
  }

  const ip = /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname) ? location.hostname : "127.0.0.1";

  function generate(suffix: string) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    const id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    patch({ host: id + "." + suffix, http: true });
  }

  const generator = (
    <Menu.Root>
      <Menu.Trigger render={<Button type="button" size="lg" className="mr-auto" variant="outline" />}>
        {t("domain.generate")}
        <DIconChevronUpDown />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={5} className="z-50 outline-none">
          <Menu.Popup className={`min-w-[var(--anchor-width)] ${menuPopup}`}>
            {["localhost", "sslip.io", "nip.io", "traefik.me"].map(provider => (
              <Menu.Item key={provider} aria-label={provider} className={menuRow} onClick={() => generate(provider === "localhost" ? provider : ip + "." + provider)}>
                <DIconGlobe className="size-4 text-muted-foreground" />
                {provider}
                {provider !== "localhost" && <span className="ml-auto text-xs text-muted-foreground">{ip}</span>}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );

  return <FormDialog wide icon={DIconGlobe} title={t(rows[index] ? "domain.edit" : "app.addDomain")} text={t("domain.text")}
    submitLabel={t("action.save")} onSubmit={submit} onClose={close}
    footerAction={generator}
    deletion={rows[index] ? {label:t("domain.remove"),run:remove} : undefined}>
    {errors => <>
      <div className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)_7rem]">
        <div className="space-y-2 text-sm font-medium">
          <span className="block leading-none">{t("domain.protocol")}</span>
          <ChoiceMenu label={t("domain.protocol")} className="h-10 w-full" disabled={local}
            options={[["https","https"],["http","http"]]} value={local || item.http ? "http" : "https"}
            onChange={v => patch({ http:v==="http" })} />
        </div>
        <Field name="domain" label={t("resource.domain")} placeholder={t("resource.domainExample")} required autoCapitalize="none" spellCheck={false}
          value={item.host} onChange={e=>patch({host:e.target.value})} error={errors.domain} />
        <Field name="port" label={t("resource.port")} placeholder={String(app.port)} inputMode="numeric" value={port} onChange={e=>setPort(e.target.value)} error={errors.port} />
      </div>
      <Field name="path" label={t("domain.path")} hint={t("domain.hint")} placeholder={"/api/v3"} value={item.path} onChange={e=>patch({path:e.target.value})} error={errors.path} />
      <div className="divide-y overflow-hidden rounded-xl border">
        <DomainSwitch label={t("domain.index")} checked={!item.noIndex} onChange={checked => patch({noIndex: !checked})} />
        {index > 0 && <DomainSwitch label={t("domain.to")} detail={rows[0].host} checked={item.redirect} onChange={checked => patch({redirect: checked})} />}
      </div>
    </>}
  </FormDialog>;
}
