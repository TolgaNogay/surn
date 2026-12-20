"use client";

import { EmptyPage } from "@/components/empty-page";
import { useText } from "@/lib/language";
import { findPage } from "@/lib/menu";

/** A menu page that is not built yet. */
export function Soon({ path }: { path: string }) {
  const t = useText();
  const page = findPage(path);
  return page?.soon && <EmptyPage icon={page.icon} title={t("soon.title")} text={t(page.soon)} />;
}
