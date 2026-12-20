"use client";

import { useEffect, useState } from "react";
import { toApiError, type ApiError } from "@/lib/api";

/**
 * Loads data for a component. load must be the same function on every render.
 * every says in how many milliseconds to load again, or 0 to leave it.
 */
export function useLoaded<T>(load: () => Promise<T>, every?: (data: T) => number) {
  const [state, setState] = useState<{ data?: T; error?: ApiError }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ data }),
      // Data that was there stays visible through a short interruption.
      (e) => current && setState(({ data }) => ({ error: toApiError(e), data: toApiError(e).status === 404 ? undefined : data })),
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);
  const reload = () => setAttempt((n) => n + 1);
  const wait = (state.data !== undefined && every?.(state.data)) || 0;
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setAttempt((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [wait, state]);
  return { ...state, reload };
}
