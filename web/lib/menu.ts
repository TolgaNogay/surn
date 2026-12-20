import {
  DIconActivity,
  DIconBell,
  DIconBook,
  DIconGrid,
  DIconHeart,
  DIconHome,
  DIconKey,
  DIconLanguages,
  DIconMessageCircle,
  DIconPaintbrush,
  DIconPlug,
  DIconServer,
  DIconSettings,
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
  /** Marks a page that is not built yet, and says what it will be for. */
  soon?: Key;
  /** The page draws its own title, with buttons next to it. */
  ownTitle?: boolean;
};
export type MenuItem = { icon: Icon } & (Leaf | { title: Key; pages: Leaf[] });
export type MenuGroup = { title?: Key; items: MenuItem[] };

export const menu: MenuGroup[] = [
  {
    items: [
      { title: "menu.overview", icon: DIconHome, href: "/" },
      { title: "menu.projects", icon: DIconGrid, href: "/projects", ownTitle: true },
      {
        title: "menu.monitoring",
        icon: DIconActivity,
        pages: [
          { title: "menu.usage", href: "/monitoring/resources", soon: "soon.usage" },
          { title: "menu.logs", href: "/monitoring/logs", soon: "soon.logs" },
        ],
      },
      { title: "menu.terminal", icon: DIconTerminal, href: "/terminal", soon: "soon.terminal" },
    ],
  },
  {
    title: "menu.infrastructure",
    items: [
      { title: "menu.servers", icon: DIconServer, href: "/servers", soon: "soon.servers" },
      {
        title: "menu.integrations",
        icon: DIconPlug,
        pages: [
          { title: "menu.github", href: "/integrations/github", soon: "soon.github" },
          { title: "menu.storage", href: "/integrations/storage", soon: "soon.storage" },
        ],
      },
      {
        title: "menu.variables",
        icon: DIconVariable,
        pages: [
          { title: "menu.variablesGlobal", href: "/variables/global", soon: "soon.variablesGlobal" },
          { title: "menu.variablesProject", href: "/variables/project", soon: "soon.variablesProject" },
        ],
      },
    ],
  },
  {
    title: "menu.administration",
    items: [
      {
        title: "menu.team",
        icon: DIconUsers,
        pages: [
          { title: "menu.members", href: "/team/members", soon: "soon.members" },
          { title: "menu.invites", href: "/team/invites", soon: "soon.invites" },
        ],
      },
      {
        title: "menu.notifications",
        icon: DIconBell,
        pages: [
          { title: "menu.email", href: "/notifications/email", soon: "soon.email" },
          { title: "menu.telegram", href: "/notifications/telegram", soon: "soon.telegram" },
          { title: "menu.discord", href: "/notifications/discord", soon: "soon.discord" },
        ],
      },
      {
        title: "menu.keys",
        icon: DIconKey,
        pages: [
          { title: "menu.sshKeys", href: "/keys/ssh", soon: "soon.sshKeys" },
          { title: "menu.apiKeys", href: "/keys/api", soon: "soon.apiKeys" },
        ],
      },
      { title: "menu.tags", icon: DIconTag, href: "/tags", soon: "soon.tags" },
      {
        title: "menu.settings",
        icon: DIconSettings,
        pages: [
          { title: "menu.profile", href: "/settings/profile" },
          { title: "menu.appearance", href: "/settings/appearance" },
          { title: "menu.language", href: "/settings/language" },
          { title: "menu.security", href: "/settings/security" },
        ],
      },
    ],
  },
];

export type Page = Leaf & { icon: Icon; parent?: Key };

const aboutPages: Page[] = [
  { title: "menu.news", icon: DIconSparkles, href: "/news" },
  { title: "menu.docs", icon: DIconBook, href: "/docs" },
  { title: "menu.feedback", icon: DIconMessageCircle, href: "/feedback", soon: "soon.feedback" },
  { title: "menu.sponsor", icon: DIconHeart, href: "/sponsor", soon: "soon.sponsor" },
];

/** The menu behind the account button, in groups. */
export const accountMenu: Page[][] = [
  [
    { title: "menu.profile", icon: DIconUser, href: "/settings/profile" },
    { title: "menu.appearance", icon: DIconPaintbrush, href: "/settings/appearance" },
    { title: "menu.language", icon: DIconLanguages, href: "/settings/language" },
  ],
  aboutPages,
];

export const pages: Page[] = menu
  .flatMap((group) =>
    group.items.flatMap((item): Page[] =>
      "pages" in item ? item.pages.map((page) => ({ ...page, icon: item.icon, parent: item.title })) : [item],
    ),
  )
  .concat(aboutPages);

/** The menu entry that stands for an address, also for pages that have none themselves. */
export const menuPath = (path: string) => (path === "/project" || path === "/app" ? "/projects" : path);

export const findPage = (path: string) => pages.find((page) => page.href === path);

export function searchPages(query: string, t: Translate): Page[] {
  return pages.filter((page) => matches(`${page.parent ? t(page.parent) : ""} ${t(page.title)}`, query));
}
