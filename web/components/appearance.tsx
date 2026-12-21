"use client";

import { DIconMonitor, DIconMoon, DIconSun } from "@dokedu/icons/react";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/field";
import { useAppearance, choices, type Preferences } from "@/lib/appearance";
import { SettingsCard } from "@/components/settings-card";
import { DIconCheck } from "@dokedu/icons/react";
import { useText } from "@/lib/language";
import type { Key } from "@/lib/text";
import { useTheme, type ThemeChoice } from "@/lib/theme";

const options: { value: ThemeChoice; title: Key; text: Key; icon: typeof DIconSun }[] = [
  { value: null, title: "appearance.system", text: "appearance.systemText", icon: DIconMonitor },
  { value: "light", title: "appearance.light", text: "appearance.lightText", icon: DIconSun },
  { value: "dark", title: "appearance.dark", text: "appearance.darkText", icon: DIconMoon },
];

export function Appearance() {
  const t = useText();
  const { choice, choose } = useTheme();
  const {value,save,reset}=useAppearance();
  return (
    <div className="space-y-6"><SettingsCard title={t("appearance.theme")}><fieldset>
      <p className="mb-5 text-sm text-muted-foreground">{t("preferences.themeText")}</p>
      <legend className="sr-only">{t("appearance.theme")}</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {options.map(({ value, title, text, icon: Icon }) => (
          <label
            key={title}
            className="group relative cursor-pointer rounded-2xl border p-3 text-sm motion-safe:transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input type="radio" name="theme" className="sr-only" checked={choice === value} onChange={() => choose(value)} />
            <div aria-hidden="true" className="mb-4 flex h-32 overflow-hidden rounded-xl border border-black/10 bg-neutral-100">
              <div className={value === "dark" ? "w-full bg-neutral-900 p-3" : "w-full bg-white p-3"}>
                <div className="flex h-full gap-2">
                  <div className={`w-1/4 space-y-2 rounded-md p-2 ${value==="dark"?"bg-white/5":"bg-black/5"}`}>
                    <div className="h-2 w-3 rounded-full bg-primary/70"/><div className="h-1 rounded bg-primary/30"/><div className="h-1 rounded bg-primary/15"/>
                  </div>
                  <div className="flex-1 space-y-2 pt-1"><div className="h-2 w-2/3 rounded bg-primary/50"/><div className="h-1 w-1/2 rounded bg-primary/15"/><div className="grid grid-cols-2 gap-2 pt-2"><div className="h-10 rounded border border-primary/15 bg-primary/5"/><div className="h-10 rounded border border-primary/15 bg-primary/5"/></div></div>
                </div>
              </div>
              {value===null && <div className="w-1/3 bg-neutral-800 p-2"><div className="mt-2 h-2 rounded bg-white/20"/><div className="mt-3 h-12 rounded bg-white/10"/></div>}
            </div>
            <div className="flex items-center justify-between"><Icon className="size-4 text-primary" /><DIconCheck className={`size-4 text-primary ${choice===value?"opacity-100":"opacity-0"}`}/></div>
            <span className="mt-3 block font-medium">{t(title)}</span>
            <span className="mt-0.5 block text-muted-foreground">{t(text)}</span>
          </label>
        ))}
      </div>
    </fieldset></SettingsCard>
    <div className="grid items-stretch gap-6 xl:grid-cols-2">
      <SettingsCard className="flex h-full min-w-0 flex-col [&>div:last-child]:flex-1" title={t("appearance.customize")}>
        <div className="space-y-5">
          <p className="text-sm text-muted-foreground">{t("appearance.saved")}</p>
          {(Object.keys(choices) as (keyof Preferences)[]).map(key=><div key={key} className="grid items-center gap-2 sm:grid-cols-2">
            <span className="text-sm font-medium">{t(labels[key])}</span>
            <ChoiceMenu label={t(labels[key])} value={value[key]} options={choices[key].map(option=>[option,t(optionLabels[key][option])])} onChange={option=>save({...value,[key]:option})} className="w-full"/>
          </div>)}
          <div className="flex justify-end border-t pt-4"><Button variant="outline" onClick={()=>{reset();choose(null);}}>{t("appearance.reset")}</Button></div>
        </div>
      </SettingsCard>
      <SettingsCard className="flex h-full min-w-0 flex-col [&>div:last-child]:flex-1" title={t("appearance.preview")}>
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3">
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">{t("appearance.live")}</span>
            <span className="size-3 rounded-full bg-primary"/>
          </div>
          <div><h3 className="text-xl font-semibold tracking-tight">{t("appearance.sample")}</h3><p className="mt-2 text-sm text-muted-foreground">{t("appearance.sampleText")}</p></div>
          <div className="flex items-center gap-3 rounded-xl border p-3"><span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary"><DIconMonitor className="size-4"/></span><div className="flex-1"><p className="text-sm font-medium">{t("menu.projects")}</p><div className="mt-2 h-1.5 w-2/3 rounded-full bg-primary/15"/></div><DIconCheck className="size-4 text-primary"/></div>
          <Field name="appearance-preview" label={t("resource.name")} value={t("appearance.sample")} readOnly/>
          <div className="flex gap-2"><Button>{t("action.save")}</Button><Button variant="outline">{t("action.cancel")}</Button></div>
        </div>
      </SettingsCard>
    </div></div>
  );
}


const labels:Record<keyof Preferences,Key>={font:"appearance.font",size:"appearance.size",density:"appearance.density",accent:"appearance.accent",motion:"appearance.motion"};
const optionLabels:Record<keyof Preferences,Record<string,Key>>={
 font:{default:"appearance.fontDefault",system:"appearance.fontSystem",serif:"appearance.fontSerif"},
 size:{small:"appearance.small",default:"appearance.normal",large:"appearance.large"},
 density:{compact:"appearance.compact",default:"appearance.normal",comfortable:"appearance.comfortable"},
 accent:{default:"appearance.green",blue:"appearance.blue",purple:"appearance.purple",rose:"appearance.rose"},
 motion:{system:"appearance.system",reduced:"appearance.reduced"},
};
