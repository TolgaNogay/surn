"use client";

import { DIconPlus, DIconTag } from "@dokedu/icons/react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { useApp } from "@/components/app";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { SearchInput } from "@/components/search-input";
import { SettingsCard } from "@/components/settings-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { api, toApiError, type ApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";
import { matches } from "@/lib/search";

const colors = ["slate", "blue", "emerald", "amber", "rose", "violet"] as const;
const dots: Record<string, string> = { slate: "bg-slate-500", blue: "bg-blue-500", emerald: "bg-emerald-500", amber: "bg-amber-500", rose: "bg-rose-500", violet: "bg-violet-500" };

export function AppTags() {
  const { app } = useApp();
  const t = useText();
  const { data, error, reload } = useLoaded(useCallback(() => api.appTags(app.id), [app.id]));
  const [draft, setDraft] = useState<number[] | null>(null);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>("slate");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);
  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <p className="text-sm text-muted-foreground">{t("loading")}</p>;
  const selected = (draft ?? data.selected).filter(id => data.tags.some(tag => tag.id === id));
  const dirty = selected.length !== data.selected.length || selected.some(id => !data.selected.includes(id));
  const shown = data.tags.filter(tag => matches(tag.name, query));

  return <div className="space-y-5">
    <SettingsCard title={t("menu.tags")} action={<Button variant="outline" onClick={() => { setName(""); setColor("slate"); setAdding(true); }}><DIconPlus />{t("tags.add")}</Button>}>
      <div className="space-y-3"><p className="text-sm text-muted-foreground">{t("appTags.description")}</p><Link href="/tags" className={buttonVariants({ variant: "link", size: "sm", className: "px-0" })}>{t("appTags.manage")}</Link></div>
      {data.tags.length === 0 ? <EmptyPage icon={DIconTag} title={t("tags.emptyTitle")} text={t("tags.emptyText")} /> : <>
        <div><SearchInput label={t("tags.searchPlaceholder")} value={query} onChange={setQuery} /></div>
        <div className="grid gap-2 sm:grid-cols-2">
          {shown.length === 0 && <p className="text-sm text-muted-foreground">{t("tags.noMatchText")}</p>}
          {shown.map(tag => <label key={tag.id} className="flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm has-checked:border-primary/50 has-checked:bg-primary/5">
            <input type="checkbox" className="size-4 accent-primary" disabled={busy} checked={selected.includes(tag.id)} onChange={e => { setDraft(e.target.checked ? [...selected, tag.id] : selected.filter(id => id !== tag.id)); setSaved(false); }} />
            <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${dots[tag.color] ?? dots.slate}`} /><span className="min-w-0 break-words">{tag.name}</span>
          </label>)}
        </div>
      </>}
      <div className="space-y-3"><FormError problem={failure} /><div className="flex items-center gap-3"><Button disabled={!dirty || busy} onClick={async () => { setBusy(true); setFailure(null); setSaved(false); try { await api.setAppTags(app.id, selected); await reload(); setDraft(null); setSaved(true); } catch (e) { setFailure(toApiError(e)); } finally { setBusy(false); } }}>{t("action.save")}</Button><span role="status" className="text-sm text-muted-foreground">{saved && t("general.saved")}</span></div></div>
    </SettingsCard>
    {adding && <FormDialog icon={DIconTag} title={t("tags.add")} text={t("appTags.createText")} submitLabel={t("tags.add")} onClose={() => setAdding(false)} onSubmit={async () => { const tag = await api.createTag(name, color); setDraft([...selected, tag.id]); await reload(); setAdding(false); setSaved(false); }}>{errors => <>
      <Field name="name" label={t("resource.name")} value={name} onChange={e => setName(e.target.value)} error={errors.name} required />
      <div className="space-y-2"><p className="text-sm font-medium">{t("tags.color")}</p><ChoiceMenu label={t("tags.color")} className="w-full" value={color} onChange={setColor} options={colors.map(value => [value, t(`tags.color.${value}`)])} /></div>
    </>}</FormDialog>}
  </div>;
}
