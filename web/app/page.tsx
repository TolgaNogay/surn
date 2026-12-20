"use client";

import { FolderKanban, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { SessionGate, useUser } from "@/components/session-gate";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";

export default function HomePage() {
  return (
    <SessionGate page="home">
      <Home />
    </SessionGate>
  );
}

function Home() {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="flex shrink-0 items-center justify-between gap-4 border-b bg-sidebar p-4 md:w-60 md:flex-col md:items-stretch md:border-r md:border-b-0">
        <div>
          <div className="flex items-center gap-2 md:justify-between">
            <Logo />
            <ThemeToggle />
          </div>
          <p className="mt-8 hidden items-center gap-2 rounded-lg bg-sidebar-accent px-3 py-2 text-sm font-medium md:flex">
            <FolderKanban className="size-4" aria-hidden="true" />
            Projeler
          </p>
        </div>
        <Account />
      </aside>
      <main className="flex flex-1 flex-col p-6 md:p-10">
        <h1 className="text-2xl font-semibold tracking-tight">Projeler</h1>
        <div className="mt-6 grid flex-1 place-items-center rounded-xl border border-dashed p-8 text-center">
          <div className="space-y-1">
            <p className="font-medium">Henüz projen yok.</p>
            <p className="text-sm text-muted-foreground">Proje ekleme bir sonraki sürümde geliyor.</p>
          </div>
        </div>
      </main>
    </div>
  );
}

function Account() {
  const router = useRouter();
  const user = useUser();
  const [error, setError] = useState("");

  async function logout() {
    setError("");
    try {
      await api.logout();
      router.replace("/login");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="flex min-w-0 items-center gap-3 md:flex-col md:items-stretch">
      <div className="min-w-0 text-right text-sm md:px-3 md:text-left">
        <p className="hidden truncate font-medium md:block">{user.fullName}</p>
        <p className="truncate text-muted-foreground">{user.username}</p>
      </div>
      <Button variant="outline" size="lg" onClick={logout}>
        <LogOut aria-hidden="true" />
        Çıkış yap
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
