"use client";

import Image from "next/image";
import { SettingsCard } from "@/components/settings-card";
import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconGlobe } from "@dokedu/icons/react";
import { buttonVariants } from "@/components/ui/button";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { useLanguage, useText } from "@/lib/language";
import { languageCodes, languages, type Language } from "@/lib/languages";

const flags: Record<Language,string> = {tr:"tr",en:"gb",de:"de",fr:"fr",ko:"kr"};

/** The settings page. */
export function LanguageChoice() {
  const t = useText();
  const { choice, choose } = useLanguage();
  const option = (value: Language | null, title: string) => (
    <label
      key={title}
      lang={value ?? undefined}
      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-4 text-sm font-medium outline-none motion-safe:transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-primary/5 has-checked:text-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
    >
      <input type="radio" name="language" className="peer sr-only" checked={choice === value} onChange={() => choose(value)} />
      <span className="flex items-center gap-3"><span aria-hidden="true" className="grid size-9 place-items-center rounded-lg bg-muted text-xs font-semibold uppercase">{value ? <Image src={`/flags/${flags[value]}.svg`} alt="" width={32} height={24} unoptimized className="h-6 w-8 rounded-sm object-cover shadow-sm"/> : <DIconGlobe className="size-4"/>}</span>{title}</span>
      <DIconCheck className="size-4 opacity-0 peer-checked:opacity-100" />
    </label>
  );
  return (
    <SettingsCard title={t("language.choose")}><fieldset>
      <p className="mb-5 text-sm text-muted-foreground">{t("preferences.languageText")}</p>
      <legend className="sr-only">{t("language.choose")}</legend>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {option(null, t("language.system"))}
        {languageCodes.map((code) => option(code, languages[code].name))}
      </div>
    </fieldset></SettingsCard>
  );
}

/** A small menu for pages without the settings, such as login. */
export function LanguageMenu() {
  const t = useText();
  const { language, choose } = useLanguage();
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={`${t("language.choose")}: ${languages[language].name}`} title={t("language.choose")} className={buttonVariants({ variant: "secondary", size: "sm", className: "min-w-20 gap-2 border border-border bg-muted font-normal text-foreground hover:bg-muted/75 aria-expanded:bg-muted aria-expanded:text-foreground" })}>
        <Image src={`/flags/${flags[language]}.svg`} alt="" width={20} height={15} unoptimized aria-hidden="true" className="h-3.5 w-5 rounded-[2px] object-cover" />
        {languages[language].name}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={6} className="z-10 outline-none">
          <Menu.Popup className={`min-w-40 ${menuPopup}`}>
            <Menu.RadioGroup value={language} onValueChange={choose}>
              {languageCodes.map((code) => (
                <Menu.RadioItem key={code} value={code} lang={code} closeOnClick className={menuRow}>
                  {languages[code].name}
                  <Menu.RadioItemIndicator className="ml-auto text-primary">
                    <DIconCheck className="size-4" />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
