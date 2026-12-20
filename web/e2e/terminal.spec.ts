import { expect } from "@playwright/test";
import { password, register, test } from "./server";

test("filters targets and opens a local terminal", async ({ page, server }) => {
  await register(page, server.link);
  await page.goto(server.url + "/terminal");
  const search = page.getByLabel("Hedef ara");
  await search.fill("no-such-terminal-target");
  await expect(page.getByText("Eşleşen hedef bulunamadı.")).toBeVisible();
  await search.fill("localhost");
  await page.getByRole("button", { name: "localhost" }).click();
  await page.getByLabel("Şifre", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Bağlan" }).click();
  await expect(page.locator(".xterm-helper-textarea")).toBeFocused();
  await page.keyboard.type("echo $((150+73))");
  await page.keyboard.press("Enter");
  await expect(page.locator(".xterm-rows")).toContainText("223");
  await page.getByRole("button", { name: "Kapat", exact: true }).click();
  await expect(search).toBeVisible();
});
