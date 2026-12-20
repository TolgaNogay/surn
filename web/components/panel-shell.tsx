"use client";

import { DIconFolderKanban, DIconLogout, DIconShield } from "@dokedu/icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { useUser } from "@/components/session-gate";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api";

const pages = [
  { href: "/", title: "Projeler", icon: DIconFolderKanban },
  { href: "/security", title: "Güvenlik", icon: DIconShield },
] as const;

/** The sidebar and title around every page of the signed-in panel. */
export function PanelShell({ path, children }: { path: (typeof pages)[number]["href"]; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <aside className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b bg-sidebar p-4 md:w-60 md:flex-col md:flex-nowrap md:items-stretch md:border-r md:border-b-0">
        <div className="flex items-center gap-2 md:justify-between">
          <Logo />
          <ThemeToggle />
        </div>
        <nav aria-label="Menü" className="order-last flex w-full gap-1 md:order-none md:mt-4 md:flex-1 md:flex-col">
          {pages.map(({ href, title, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={href === path ? "page" : undefined}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-sidebar-accent aria-[current=page]:text-foreground"
            >
              <Icon className="size-4" />
              {title}
            </Link>
          ))}
        </nav>
        <Account />
      </aside>
      <main className="flex flex-1 flex-col p-6 md:p-10">
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">{pages.find((p) => p.href === path)!.title}</h1>
        {children}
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
        <DIconLogout />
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
