import { expect, it } from "vitest";
import { findPage, pages, searchPages } from "./menu";

it("gives every page its own address", () => {
  const hrefs = pages.map((p) => p.href);
  expect(new Set(hrefs).size).toBe(hrefs.length);
  expect(findPage("/settings/security")).toMatchObject({ title: "Güvenlik", parent: "Ayarlar" });
  expect(findPage("/nope")).toBeUndefined();
});

it.each([
  ["guvenlik", "/settings/security"],
  ["GÜVENLİK", "/settings/security"],
  ["  ssh ", "/keys/ssh"],
  ["izleme log", "/monitoring/logs"],
  ["yenilik", "/news"],
  ["ISIM", undefined],
])("searches %j without caring about case or Turkish letters", (query, href) => {
  expect(searchPages(query)[0]?.href).toBe(href);
});

it("finds every page of a section, and all pages for an empty search", () => {
  expect(searchPages("bildirimler").map((p) => p.title)).toEqual(["E-posta", "Telegram", "Discord"]);
  expect(searchPages(" ")).toEqual(pages);
});
