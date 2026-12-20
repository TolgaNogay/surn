import de from "@/lang/de.json";
import en from "@/lang/en.json";
import fr from "@/lang/fr.json";
import ko from "@/lang/ko.json";
import tr from "@/lang/tr.json";

export type Key = keyof typeof en;

/** To add a language, put its texts in lang/ and list it here. */
export const languages = {
  tr: { name: "Türkçe", texts: tr },
  en: { name: "English", texts: en },
  de: { name: "Deutsch", texts: de },
  fr: { name: "Français", texts: fr },
  ko: { name: "한국어", texts: ko },
} satisfies Record<string, { name: string; texts: Record<Key, string> }>;

export type Language = keyof typeof languages;

/** Used when the browser asks for none of the languages above. */
export const FALLBACK: Language = "en";

export const languageCodes = Object.keys(languages) as Language[];
