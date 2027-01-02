import { channels, names } from "./notifications";
import {
  DIconActivity,
  DIconArrowDashedRotateClockwise,
  DIconBell,
  DIconBlocks,
  DIconBook,
  DIconContainer,
  DIconDatabase,
  DIconGrid,
  DIconHeart,
  DIconHome,
  DIconKey,
  DIconLanguages,
  DIconMail,
  DIconMessageCircle,
  DIconPaintbrush,
  DIconPlug,
  DIconServer,
  DIconSettings,
  DIconShieldAlert,
  DIconShieldCheck,
  DIconSparkles,
  DIconTag,
  DIconTerminal,
  DIconUser,
  DIconUsers,
  DIconVariable,
  type Icon,
} from "@dokedu/icons/react";
import { matches } from "@/lib/search";
import type { Key, Translate } from "@/lib/text";

type Leaf = {
  title: Key;
  href: string;
  brand?: "github" | "cloudflare" | "storage";
  /** Marks a page that is not built yet, and says what it will be for. */
  soon?: Key;
  /** The page draws its own title, with buttons next to it. */
  ownTitle?: boolean;
};
export type MenuItem = { icon: Icon } & (Leaf | { title: Key; pages: Leaf[] });
export type MenuGroup = { title?: Key; items: MenuItem[] };

export type SettingsPage = Leaf & { icon: Icon };

export const authProviders = [
  ["oidc", "OpenID Connect"],
  ["authentik", "Authentik"],
  ["azure", "Azure"],
  ["bitbucket", "Bitbucket"],
  ["clerk", "Clerk"],
  ["discord", "Discord"],
  ["github", "GitHub"],
  ["gitlab", "GitLab"],
  ["google", "Google"],
  ["infomaniak", "Infomaniak"],
  ["zitadel", "Zitadel"],
] as const;

/** Groups shown inside the Settings submenu. */
export const settingsMenu: SettingsPage[][] = [
  [
    { title: "menu.settingsGeneral", icon: DIconSettings, href: "/settings/general" },
    { title: "menu.settingsAdvanced", icon: DIconGrid, href: "/settings/advanced" },
    { title: "menu.settingsUpdates", icon: DIconArrowDashedRotateClockwise, href: "/settings/updates" },
    { title: "menu.settingsImageScanning", icon: DIconShieldAlert, href: "/settings/image-scanning" },
  ],
  [
    { title: "menu.settingsAuthentication", icon: DIconKey, href: "/settings/authentication" },
    { title: "menu.email", icon: DIconMail, href: "/settings/email" },
    { title: "menu.settingsBackup", icon: DIconDatabase, href: "/settings/backup" },
  ],
];

export const menu: MenuGroup[] = [
  {
    items: [
      { title: "menu.overview", icon: DIconHome, href: "/" },
      { title: "menu.projects", icon: DIconGrid, href: "/projects", ownTitle: true },
      {
        title: "menu.monitoring",
        icon: DIconActivity,
        pages: [
          { title: "menu.usage", href: "/monitoring/resources", ownTitle: true },
          { title: "menu.analytics", href: "/monitoring/analytics", ownTitle: true },
          { title: "menu.logs", href: "/monitoring/logs", ownTitle: true },
        ],
      },
      { title: "menu.terminal", icon: DIconTerminal, href: "/terminal", ownTitle: true },
    ],
  },
  {
    title: "menu.infrastructure",
    items: [
      { title: "menu.servers", icon: DIconServer, href: "/servers" },
      { title: "menu.containers", icon: DIconContainer, href: "/containers" },
      { title: "menu.addons", icon: DIconBlocks, href: "/addons" },
      {
        title: "menu.integrations",
        icon: DIconPlug,
        pages: [
          { title: "menu.github", href: "/integrations/github", brand: "github" },
          { title: "menu.storage", href: "/integrations/storage", brand: "storage" },
          { title: "menu.cloudflare", href: "/integrations/cloudflare", brand: "cloudflare" },
        ],
      },
      {
        title: "menu.variables",
        icon: DIconVariable,
        pages: [
          { title: "menu.variablesGlobal", href: "/variables/global" },
          { title: "menu.variablesProject", href: "/variables/project" },
        ],
      },
      { title: "menu.mail", icon: DIconMail, href: "/mail" },
    ],
  },
  {
    title: "menu.administration",
    items: [
      {
        title: "menu.team",
        icon: DIconUsers,
        pages: [
          { title: "section.general", href: "/team", ownTitle: true },
          { title: "menu.members", href: "/team/members", ownTitle: true },
          { title: "menu.invites", href: "/team/invites", ownTitle: true },
          { title: "security.audit", href: "/team/audit-log", ownTitle: true },
          { title: "menu.settingsImageScanning", href: "/team/image-scanning", ownTitle: true },
          { title: "team.adminView", href: "/team/admin", ownTitle: true },
        ],
      },
      {
        title: "menu.notifications",
        icon: DIconBell,
        pages: channels.map(channel => ({ title:names[channel], href:"/notifications/"+channel, ownTitle:true })),
      },
      {
        title: "menu.keys",
        icon: DIconKey,
        pages: [
          { title: "menu.sshKeys", href: "/keys/ssh" },
          { title: "menu.apiKeys", href: "/keys/api" },
          { title: "menu.mcp", href: "/keys/mcp" },
        ],
      },
      { title: "menu.tags", icon: DIconTag, href: "/tags" },
      {
        title: "menu.settings",
        icon: DIconSettings,
        pages: settingsMenu.flat(),
      },
    ],
  },
];

export type Page = Leaf & { icon: Icon; parent?: Key };

const accountPages: Page[] = [
  { title: "menu.profile", icon: DIconUser, href: "/settings/profile" },
  { title: "menu.appearance", icon: DIconPaintbrush, href: "/settings/appearance" },
  { title: "menu.language", icon: DIconLanguages, href: "/settings/language" },
  { title: "menu.security", icon: DIconShieldCheck, href: "/settings/security" },
];

const aboutPages: Page[] = [
  { title: "menu.news", icon: DIconSparkles, href: "/news" },
  { title: "menu.docs", icon: DIconBook, href: "/docs" },
  { title: "menu.feedback", icon: DIconMessageCircle, href: "/feedback" },
  { title: "menu.sponsor", icon: DIconHeart, href: "/sponsor", ownTitle: true },
];

/** The menu behind the account button, in groups. */
export const accountMenu: Page[][] = [
  accountPages,
  aboutPages,
];

export const pages: Page[] = menu
  .flatMap((group) =>
    group.items.flatMap((item): Page[] =>
      "pages" in item
        ? item.pages.map((page) => ({ ...page, icon: "icon" in page ? (page.icon as Icon) : item.icon, parent: item.title }))
        : [item],
    ),
  )
  .concat(accountPages, aboutPages)
  .filter((page) => !page.soon);

/** The menu entry that stands for an address, also for pages that have none themselves. */
export const menuPath = (path: string) => (path === "/project" ? "/projects" : path);

export const findPage = (path: string) => pages.find((page) => page.href === path);

export function searchPages(query: string, t: Translate): Page[] {
  return pages.filter((page) => matches(`${page.parent ? t(page.parent) : ""} ${t(page.title)}`, query));
}
