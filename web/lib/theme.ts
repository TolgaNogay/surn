"use client";

import { useSyncExternalStore } from "react";

// The choice is stored only while it differs from the system's theme.
const KEY = "theme";
const CHANGED = "kloudera:theme";

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");

// Without storage (blocked by the browser) the choice lasts until the page is left.
let choice: string | null = null;

function readChoice(): string | null {
  try {
    return localStorage.getItem(KEY);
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
}

function toggle() {
  const next = isDark() ? "light" : "dark";
  choice = next === (systemDark().matches ? "dark" : "light") ? null : next;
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
  return { dark: useSyncExternalStore(subscribe, isDark, () => false), toggle };
}
