import { languageCodes, languages, type Key, type Language } from "@/lib/languages";

export type { Key };
export type Translate = (key: Key, values?: Record<string, string | number>) => string;

/**
 * Texts may hold values, as in "{project}: settings". A text that counts something has its
 * forms for one and for more separated by "|", and {count} chooses between them.
 */
function makeTranslator(language: Language): Translate {
  const { texts } = languages[language];
  const plural = new Intl.PluralRules(language);
  return (key, values = {}) => {
    const forms = texts[key].split("|");
    const form = plural.select(Number(values.count ?? 1)) === "one" ? forms[0] : forms[forms.length - 1];
    return form.replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
  };
}

const translators = Object.fromEntries(languageCodes.map((code) => [code, makeTranslator(code)])) as Record<Language, Translate>;

export const translator = (language: Language) => translators[language];

/** What went wrong, as a code that has a text under "error." in lang/. */
export type Problem = { code: string; minutes?: number };

export function problemText(t: Translate, { code, minutes = 0 }: Problem): string {
  const key = `error.${code}`;
  return key in languages.en.texts ? t(key as Key, { minutes }) : t("error.unexpected");
}

/** The texts for the fields of a form that have something wrong, from their codes. */
export const fieldTexts = (t: Translate, fields: Record<string, string> = {}): Record<string, string> =>
  Object.fromEntries(Object.entries(fields)
      .filter(([, code]) => code)
      .map(([name, code]) => [name, problemText(t, { code })]));
