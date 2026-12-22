"use client";

import { useEffect, useSyncExternalStore } from "react";
import { FALLBACK, languageCodes, type Language } from "@/lib/languages";
import { readStored, store, subscribeStored } from "@/lib/stored";
import { translator } from "@/lib/text";

// Must agree with lib/head-script.ts.
const KEY = "language";
const known = (code: string | null) => languageCodes.find((language) => language === code);

/** null follows the browser. */
const readChoice = (): Language | null => known(readStored(KEY)) ?? null;

function read(): Language {
  const wanted = navigator.languages.map((tag) => known(tag.split("-")[0].toLowerCase()));
  return readChoice() ?? wanted.find(Boolean) ?? FALLBACK;
}

function subscribe(notify: () => void) {
  const update = () => {
    document.documentElement.lang = read();
    notify();
  };
  return subscribeStored(update);
}

const choose = (next: Language | null) => store(KEY, next);

export function useLanguage() {
  const language = useSyncExternalStore(subscribe, read, () => FALLBACK);
  const choice = useSyncExternalStore(subscribe, readChoice, () => null);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return {
    language,
    choice,
    choose,
  };
}

/** Returns the function that gives a text in the language of the reader. */
export const useText = () => translator(useLanguage().language);
