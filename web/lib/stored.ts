"use client";

import { useCallback, useSyncExternalStore } from "react";

const CHANGED = "surn:stored";

// When the browser blocks storage, settings last until the page is left.
const memory = new Map<string, string>();

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

export function store(key: string, value: string | null) {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeStored(notify: () => void) {
  window.addEventListener(CHANGED, notify);
  window.addEventListener("storage", notify); // changed in another tab
  return () => {
    window.removeEventListener(CHANGED, notify);
    window.removeEventListener("storage", notify);
  };
}

/** A small setting that this browser remembers, like the width of the sidebar. */
export function useStored(key: string) {
  const value = useSyncExternalStore(subscribeStored, () => readStored(key), () => null);
  return [value, useCallback((next: string | null) => store(key, next), [key])] as const;
}
