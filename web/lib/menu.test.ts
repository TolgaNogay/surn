import { expect, it } from "vitest";
import { findPage, menuPath, pages, searchPages } from "./menu";
import { translator } from "./text";

const tr = translator("tr");

it("gives every page its own address", () => {
  const hrefs = pages.map((p) => p.href);
  expect(new Set(hrefs).size).toBe(hrefs.length);
  expect(findPage("/settings/security")).toMatchObject({ title: "menu.security" });
  expect(findPage("/settings/general")).toMatchObject({ title: "menu.settingsGeneral", parent: "menu.settings" });
  expect(findPage("/nope")).toBeUndefined();
});

it.each([
  ["guvenlik", "/settings/security"],
  ["GÜVENLİK", "/settings/security"],
  ["  ssh ", "/keys/ssh"],
  ["izleme log", "/monitoring/logs"],
  ["analitik", "/monitoring/analytics"],
  ["yenilik", "/news"],
  ["ISIM", undefined],
])("searches %j without caring about case or Turkish letters", (query, href) => {
  expect(searchPages(query, tr)[0]?.href).toBe(href);
});

it("marks Projects in the sidebar for the pages inside of a project", () => {
  expect(["/project", "/docs"].map(menuPath)).toEqual(["/projects", "/docs"]);
});

it("finds every page of a section, and all pages for an empty search", () => {
  expect(searchPages("bildirimler", tr).map((p) => tr(p.title))).toEqual(["E-posta", "Discord", "Telegram", "Slack", "Webhook", "Geçmiş"]);
  expect(searchPages(" ", tr)).toEqual(pages);
});

it.each([
  ["de", "SCHLUSSEL api", "/keys/api"],
  ["fr", "equipe", "/team"],
  ["ko", "보안", "/settings/security"],
  ["en", "INTEGRATIONS", "/integrations/github"],
] as const)("searches in %s", (language, query, href) => {
  expect(searchPages(query, translator(language))[0]?.href).toBe(href);
});
