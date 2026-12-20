"use client";

import { Menu } from "@base-ui/react/menu";
import { DIconCheck, DIconGlobe } from "@dokedu/icons/react";
import { buttonVariants } from "@/components/ui/button";
import { menuPopup, menuRow } from "@/components/ui/menu";
import { useLanguage, useText } from "@/lib/language";
import { languageCodes, languages, type Language } from "@/lib/languages";

/** The settings page. */
export function LanguageChoice() {
  const t = useText();
  const { choice, choose } = useLanguage();
  const option = (value: Language | null, title: string) => (
    <label
      key={title}
      lang={value ?? undefined}
      className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-sm font-medium outline-none has-checked:text-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-focus-visible:ring-inset sm:px-6"
    >
      <input type="radio" name="language" className="peer sr-only" checked={choice === value} onChange={() => choose(value)} />
      {title}
      <DIconCheck className="size-4 opacity-0 peer-checked:opacity-100" />
    </label>
  );
  return (
    <fieldset className="max-w-xl overflow-hidden rounded-xl border bg-card">
      <legend className="sr-only">{t("language.choose")}</legend>
      <div className="divide-y">
        {option(null, t("language.system"))}
        {languageCodes.map((code) => option(code, languages[code].name))}
      </div>
    </fieldset>
  );
}

/** A small menu for pages without the settings, such as login. */
export function LanguageMenu() {
  const t = useText();
  const { language, choose } = useLanguage();
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={t("language.choose")} title={t("language.choose")} className={buttonVariants({ variant: "ghost", size: "icon-lg" })}>
        <DIconGlobe />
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
