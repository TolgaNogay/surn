"use client";

import { DIconShield } from "@dokedu/icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useText } from "@/lib/language";

export function TwoFactorReminder() {
  const t = useText();
  const [off, setOff] = useState(false);
  useEffect(() => {
    let current = true;
    api.twoFactor().then(
      (status) => current && setOff(!status.enabled),
      () => {}, // only a reminder, the security page shows errors
    );
    return () => {
      current = false;
    };
  }, []);
  if (!off) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border bg-card p-4">
      <DIconShield className="size-5 text-primary" />
      <p className="flex-1 basis-52 text-sm">{t("twoFactor.reminder")}</p>
      <Link href="/settings/security" className={buttonVariants({ variant: "secondary", size: "lg" })}>
        {t("twoFactor.goToSecurity")}
      </Link>
    </div>
  );
}
