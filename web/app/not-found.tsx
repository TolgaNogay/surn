"use client";

import Link from "next/link";
import { SessionGate } from "@/components/session-gate";
import { buttonVariants } from "@/components/ui/button";
import { useText } from "@/lib/language";

export default function NotFound() {
  return (
    <SessionGate page="home">
      <NotFoundContent />
    </SessionGate>
  );
}

function NotFoundContent() {
  const t = useText();
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="space-y-4">
        <h1 className="text-lg font-semibold">{t("notFound.title")}</h1>
        <Link href="/" className={buttonVariants({ size: "lg" })}>
          {t("notFound.back")}
        </Link>
      </div>
    </main>
  );
}
