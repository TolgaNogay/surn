"use client";

import { DIconLoader } from "@dokedu/icons/react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { api, ApiError, SESSION_ENDED, type User } from "@/lib/api";

const paths = { register: "/register", login: "/login", home: "/" };
type Page = keyof typeof paths;
type Target = { page: Page; user: User | null };
/** failed holds the server's message, or "" when it could not be reached. */
type Failure = { failed: string };

async function findTarget(): Promise<Target> {
  if ((await api.setup()).needed) return { page: "register", user: null };
  try {
    return { page: "home", user: await api.me() };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return { page: "login", user: null };
    throw e;
  }
}

const UserContext = createContext<User | null>(null);
const SetUserContext = createContext<(user: User) => void>(() => {});

/** The signed-in user. Only for components inside <SessionGate page="home">. */
export function useUser(): User {
  const user = useContext(UserContext);
  if (!user) throw new Error("useUser needs a signed-in user");
  return user;
}

/** Replaces the signed-in user after a change, so that every place shows it. */
export const useSetUser = () => useContext(SetUserContext);

/** Shows children only on the page the visitor belongs to, and sends them there otherwise. */
export function SessionGate({ page, children }: { page: Page; children: ReactNode }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<Target | Failure | null>(null);

  useEffect(() => {
    let current = true;
    findTarget().then(
      (found) => {
        if (!current) return;
        if (found.page === page) setTarget(found);
        else router.replace(paths[found.page]);
      },
      (e) => current && setTarget({ failed: e instanceof ApiError && e.status > 0 ? e.message : "" }),
    );
    return () => {
      current = false;
    };
  }, [page, router, attempt]);

  const ready = target !== null && !("failed" in target);
  useEffect(() => {
    if (!ready || page !== "home") return;
    const toLogin = () => router.replace(paths.login);
    window.addEventListener(SESSION_ENDED, toLogin);
    return () => window.removeEventListener(SESSION_ENDED, toLogin);
  }, [ready, page, router]);

  const setUser = useCallback((user: User) => setTarget({ page, user }), [page]);
  if (ready) {
    return (
      <SetUserContext value={setUser}>
        <UserContext value={target.user}>{children}</UserContext>
      </SetUserContext>
    );
  }
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      {target ? (
        <div className="space-y-4 text-center" role="alert">
          <div className="space-y-1">
            <h1 className="text-lg font-semibold">{target.failed || "Sunucuya ulaşılamıyor"}</h1>
            <p className="text-sm text-muted-foreground">
              {target.failed ? "Ayrıntı için sunucudaki Surn loglarına bak." : "Surn çalışıyor mu, kontrol et."}
            </p>
          </div>
          <Button
            size="lg"
            onClick={() => {
              setTarget(null);
              setAttempt((n) => n + 1);
            }}
          >
            Tekrar dene
          </Button>
        </div>
      ) : (
        <span role="status" aria-label="Yükleniyor">
          <DIconLoader className="size-6 animate-spin text-muted-foreground" />
        </span>
      )}
    </main>
  );
}
