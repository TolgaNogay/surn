import { applyAppearance } from "@/lib/appearance-script";
import { FALLBACK, languageCodes } from "@/lib/languages";

// Must agree with lib/theme.ts and lib/language.ts. Kept apart because the server layout cannot import a client hook.

/** Runs in <head> before the first paint, so a page never flashes in the wrong theme. */
export const HEAD_SCRIPT = `(() => {
  const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const theme = stored("theme");
  const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  (${applyAppearance.toString()})();
  const known = ${JSON.stringify(languageCodes)};
  const wanted = [stored("language"), ...navigator.languages.map((tag) => tag.split("-")[0].toLowerCase())];
  root.lang = wanted.find((code) => known.includes(code)) ?? "${FALLBACK}";
})();`;
