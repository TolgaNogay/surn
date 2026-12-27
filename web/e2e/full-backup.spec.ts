import { expect } from "@playwright/test";
import { register, test } from "./server";

test("full backup scope, destination, history and restore preview", async ({ page, server }) => {
  await register(page, server.link);
  await page.goto(server.url + "/settings/backup");
  const run = page.getByRole("button", { name: "Tam Yedek Oluştur", exact: true });
  await expect(page.getByText("Henüz tam site yedeği oluşturulmadı.")).toBeVisible();
  const scopes = ["Panel Veritabanı", "Ana Şifreleme Anahtarı", "Mail Sunucusu Verisi", "Uygulama Docker Birimleri"]
    .map(name => page.getByRole("checkbox", { name: new RegExp(name) }));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const positions = await Promise.all(scopes.map(scope => scope.evaluate(el => el.getBoundingClientRect().x)));
    expect(new Set(positions).size).toBe(width === 390 ? 1 : 2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole("button", { name: "S3 Depolamayı Aç" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  for (const scope of scopes) await scope.uncheck();
  await expect(run).toBeDisabled();
  await scopes[0].check();
  await run.click();
  await expect(page.getByText(/Son başarılı yedek/)).toBeVisible();
  await page.getByRole("button", { name: "Geri Yükle", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toContainText("Tam Yedekten Geri Yükle");
});
