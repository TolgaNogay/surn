import {
  DIconActivity, DIconCalendar, DIconCpu, DIconDatabase, DIconFolder, DIconGitBranch, DIconGlobe, DIconHardDrive, DIconHeartPulse,
  DIconHistory, DIconLogs, DIconSettings, DIconShieldAlert, DIconTag, DIconTerminal, DIconUndo, DIconVariable, DIconWebhook, type Icon,
} from "@dokedu/icons/react";
import type { Key } from "@/lib/text";

export type AppSection = {
  title: Key;
  /** Its address below /app, empty for the first one. */
  slug: string;
  icon: Icon;
  /** Marks a page that is not built yet, and says what it will be for. */
  soon?: Key;
  danger?: boolean;
};

/** The sidebar inside of an app, in groups. */
export const appMenu: AppSection[][] = [
  [
    { title: "section.general", slug: "", icon: DIconSettings },
    { title: "section.domain", slug: "domain", icon: DIconGlobe },
    { title: "section.variables", slug: "variables", icon: DIconVariable },
    { title: "section.source", slug: "source", icon: DIconGitBranch },
    { title: "section.storage", slug: "storage", icon: DIconHardDrive },
    { title: "section.health", slug: "health", icon: DIconHeartPulse },
  ],
  [
    { title: "app.deployments", slug: "deployments", icon: DIconHistory },
    { title: "menu.logs", slug: "logs", icon: DIconLogs },
    { title: "menu.terminal", slug: "terminal", icon: DIconTerminal },
    { title: "section.files", slug: "files", icon: DIconFolder },
    { title: "menu.usage", slug: "usage", icon: DIconActivity },
  ],
  [
    { title: "section.webhooks", slug: "webhooks", icon: DIconWebhook },
    { title: "section.schedule", slug: "schedule", icon: DIconCalendar, soon: "sectionSoon.schedule" },
    { title: "section.backups", slug: "backups", icon: DIconDatabase, soon: "sectionSoon.backups" },
  ],
  [
    { title: "section.limits", slug: "limits", icon: DIconCpu },
    { title: "section.rollback", slug: "rollback", icon: DIconUndo },
    { title: "menu.tags", slug: "tags", icon: DIconTag, soon: "sectionSoon.tags" },
  ],
  [{ title: "section.danger", slug: "danger", icon: DIconShieldAlert, danger: true }],
];

export const appSections = appMenu.flat();

/** The part of an address after /app, or null for a page that does not belong to an app. */
export const appSlug = (path: string) => /^\/app(?:\/([^/]*))?\/?$/.exec(path)?.slice(1).map((slug) => slug ?? "")[0] ?? null;
