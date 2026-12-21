"use client";

import { usePathname } from "next/navigation";
import { appSections, appSlug } from "@/lib/app-menu";
import { useLanguage, useText } from "@/lib/language";
import { findPage } from "@/lib/menu";

export function PageTitle() {
  const path = usePathname().replace(/\/$/, "") || "/";
  const t = useText();
  const { language } = useLanguage();
  const slug = appSlug(path);
  const section = appSections.find(item => item.slug === slug);

  function name() {
    if (path === "/" && language === "en") return "Dashboard";
    if (path === "/login") return t("login.title");
    if (path === "/register") return t("register.title");
    if (path.startsWith("/settings/update/")) return t("updates.releaseNotes");
    if (path === "/project") return t("overview.project");
    if (section) return t(section.title) + " · " + t("resource.app");
    return t(findPage(path)?.title ?? "notFound.title");
  }

  return <title>{name() + " — Surn"}</title>;
}
