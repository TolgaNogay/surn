// Must agree with lib/theme.ts. Kept apart because the server layout cannot import a client hook.

/** Runs in <head> before the first paint, so a page never flashes in the wrong theme. */
export const THEME_SCRIPT = `(() => {
  let theme = null;
  try { theme = localStorage.getItem("theme"); } catch {}
  const dark = theme ? theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
})();`;
