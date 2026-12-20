import { expect } from "@playwright/test";
import { register, test } from "./server";

test("notification channels and masked webhook settings", async ({ page, server }) => {
  await register(page, server.link);
  const link = (name: string) => page.getByRole("link", { name, exact: true }).first();
  for (const name of ["Bildirimler", "Discord", "Telegram", "Slack", "Webhook"]) {
    await link(name).click();
    await expect(page.locator("h1")).toHaveText(name === "Bildirimler" ? "E-posta" : name);
  }
  const url = page.locator('input[name="Secret"]');
  await url.fill("https://example.invalid/hook");
  await page.getByText("Bildirimleri etkinleştir").click();
  await page.getByRole("button", { name: "Yayınlar", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Yayın başarılı" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Kaydet", exact: true }).click();
  await expect(page.getByText("Kaydedildi")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("switch")).toBeChecked();
  await expect(url).toHaveValue("");
  await expect(page.getByRole("button", { name: "Test gönder" })).toBeEnabled();
});

test("email toast waits for the matching delivery", async ({ page, server }) => {
  await register(page, server.link);
  await page.route("**/api/notifications/email", route => route.fulfill({ json: {
    Configured: true, Enabled: true, Provider: "resend", Events: [], Secret: "", From: "a@example.invalid", To: "b@example.invalid"
  }}));
  await page.route("**/api/notifications/email/test", route => route.fulfill({ json: { id: 42 } }));
  await page.route(/notifications\/history\?channel=email$/, route => route.fulfill({ json: [
    { ID: 40, Channel: "email", Provider: "resend", Event: "test", State: "sent", Created: 1800000000, To: "before@example.invalid" },
  ] }));
  let state = "queued";
  await page.route("**/api/notifications/history", route => route.fulfill({ json: [
    { ID: 43, State: "sent" }, { ID: 42, State: state }
  ] }));
  await page.goto(server.url + "/notifications/email");
  await expect(page.locator('input[name="Secret"]')).toHaveAttribute("placeholder", /^•+$/);
  await expect(page.getByText("before@example.invalid")).toBeVisible();
  await page.getByRole("button", { name: "Test gönder" }).click();
  await expect(page.getByText("Kuyrukta", { exact: true })).toBeVisible();
  state = "sent";
  await expect(page.getByRole("status").getByText("Gönderildi", { exact: true })).toBeVisible();
  state = "failed";
  await page.getByRole("button", { name: "Test gönder" }).click();
  await expect(page.getByText("Gönderilemedi", { exact: true })).toBeVisible();
});

for (const channel of ["telegram", "slack"]) {
  test(channel + " stores and masks settings", async ({ page, server }) => {
    await register(page, server.link);
    await page.goto(server.url + "/notifications/" + channel);
    const secret = page.locator('input[name="Secret"]');
    await secret.fill(channel === "telegram" ? "123456:fake_token" : "https://hooks.slack.com/services/T1/B1/example");
    if (channel === "telegram") await page.getByLabel("Chat ID").fill("-100123");
    await page.getByRole("button", { name: "Kaydet", exact: true }).click();
    await expect(page.getByText("Kaydedildi")).toBeVisible();
    await page.reload();
    await expect(secret).toHaveValue("");
    await expect(secret).toHaveAttribute("placeholder", /^•+$/);
    if (channel === "telegram") await expect(page.getByLabel("Chat ID")).toHaveValue("-100123");
    await expect(page.getByRole("button", { name: "Test gönder" })).toBeEnabled();
  });
}
