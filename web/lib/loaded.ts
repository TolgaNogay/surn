"use client";

import { useEffect, useState } from "react";
import { toApiError, type ApiError } from "@/lib/api";

/** Loads data for a component. load must be the same function on every render. */
export function useLoaded<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: ApiError }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ data }),
      (e) => current && setState({ error: toApiError(e) }),
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}
