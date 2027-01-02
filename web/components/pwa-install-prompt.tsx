"use client";

import { DIconClose, DIconDownload } from "@dokedu/icons/react";
import { useEffect, useState } from "react";
import { useText } from "@/lib/language";
import { Button } from "@/components/ui/button";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const dismissedKey = "surn.pwa-install-dismissed";

export function PWAInstallPrompt() {
  const t = useText();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 640px)").matches;
    const standalone = window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (!mobile || standalone || localStorage.getItem(dismissedKey) === "yes") return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  if (!installEvent) return null;

  async function install() {
    const event = installEvent;
    if (!event) return;
    await event.prompt();
    await event.userChoice;
    setInstallEvent(null);
  }

  function dismiss() {
    localStorage.setItem(dismissedKey, "yes");
    setInstallEvent(null);
  }

  return (
    <div role="status" className="fixed inset-x-4 bottom-4 z-[100] mx-auto flex max-w-md items-center gap-3 rounded-2xl border bg-popover p-3 text-popover-foreground shadow-xl motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><DIconDownload className="size-5" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t("pwa.installTitle")}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("pwa.installText")}</p>
      </div>
      <Button size="sm" onClick={() => void install()}>{t("pwa.installAction")}</Button>
      <Button variant="ghost" size="icon-sm" aria-label={t("pwa.dismiss")} onClick={dismiss}><DIconClose /></Button>
    </div>
  );
}
