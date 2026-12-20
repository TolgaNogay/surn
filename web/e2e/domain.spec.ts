import { expect } from "@playwright/test";
import { register, test } from "./server";

test("adds an alias, filters it and changes the redirect type", async ({ page, server }) => {
  await register(page, server.link);
  await page.evaluate(async () => {
    const send = (path: string, body: object) => fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    await send("/api/projects", { name: "Blog" });
    await send("/api/environments/1/apps", { name: "web", repo: "https://github.com/ada/web", domain: "web.localhost" });
  });
  await page.goto(server.url + "/app/domain?id=1");
  await page.getByRole("button", { name: "Domain ekle" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Domain", { exact: true }).fill("alias.localhost");
  await dialog.getByLabel("Yol").fill("/docs");
  await dialog.getByText("Ana domaine yönlendir").click();
  await expect(dialog.getByRole("switch", { name: /Ana domaine/ })).toBeChecked();
  await dialog.getByRole("button", { name: "Kaydet" }).click();
  const table = page.getByRole("table");
  await expect(table.getByRole("link")).toHaveCount(2);
  await page.getByRole("button", {name:/Yönlendirme türü/}).click();
  await page.getByRole("menuitemradio", {name:/Kalıcı/}).click();
  await expect(page.getByRole("button", {name:/Yönlendirme türü/})).toContainText("301");
  await page.reload();
  await expect(page.getByRole("button", {name:/Yönlendirme türü/})).toContainText("301");
  await page.getByLabel("Domain ara").fill("alias");
  await expect(table.getByRole("link")).toHaveText("http://alias.localhost:18080/docs");
  const nav = page.getByRole("navigation", {name:"Menü"});
  await nav.getByRole("link", {name:"Projeler"}).click();
  await expect(nav.getByRole("link", {name:"Genel bakış"})).toBeVisible();
  await expect(nav.locator(":scope > div")).toHaveCSS("animation-name", "enter");
  await page.goBack();
  await expect(nav.getByRole("link", {name:"Domain"})).toBeVisible();
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
