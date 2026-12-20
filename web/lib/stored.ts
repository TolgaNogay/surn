"use client";

import { useCallback, useSyncExternalStore } from "react";

const CHANGED = "surn:stored";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage is blocked by the browser
  }
}

export function store(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGED, notify);
  window.addEventListener("storage", notify); // changed in another tab
  return () => {
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener("storage", notify);
  };
}

/** A small setting that this browser remembers, like the width of the sidebar. */
export function useStored(key: string) {
  const value = useSyncExternalStore(subscribe, () => read(key), () => null);
  return [value, useCallback((next: string | null) => store(key, next), [key])] as const;
}
