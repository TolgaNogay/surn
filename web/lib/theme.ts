"use client";

import { applyAppearance } from "./appearance-script";
import { useSyncExternalStore } from "react";

/** null follows the system. */
export type ThemeChoice = "light" | "dark" | null;

const KEY = "theme";
const CHANGED = "surn:theme";

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

// Without storage (blocked by the browser) the choice lasts until the page is left.
let choice: ThemeChoice = null;

function readChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    return choice;
  }
}

function isDark(): boolean {
  const theme = readChoice();
  return theme ? theme === "dark" : systemDark().matches;
}

function apply() {
  document.documentElement.classList.toggle("dark", isDark());
  applyAppearance();
}

/** Going back to what the system uses means following it again. */
function toggle() {
  const next = isDark() ? "light" : "dark";
  choose(next === (systemDark().matches ? "dark" : "light") ? null : next);
}

function choose(next: ThemeChoice) {
  choice = next;
  try {
    if (choice) localStorage.setItem(KEY, choice);
    else localStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(notify: () => void) {
  const update = () => {
    apply();
    notify();
  };
  const system = systemDark();
  system.addEventListener("change", update);
  window.addEventListener(CHANGED, update);
  window.addEventListener("storage", update); // changed in another tab
  return () => {
    system.removeEventListener("change", update);
    window.removeEventListener(CHANGED, update);
    window.removeEventListener("storage", update);
  };
}

export function useTheme() {
  return {
    dark: useSyncExternalStore(subscribe, isDark, () => false),
    choice: useSyncExternalStore(subscribe, readChoice, () => null),
    toggle,
    choose,
  };
}
