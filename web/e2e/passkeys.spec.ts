import { expect } from "@playwright/test";
import { password, register, test } from "./server";

test("registers, signs in with, and removes a verified resident passkey", async ({ page, server }) => {
  test.setTimeout(60_000);
  const origin = server.url.replace("127.0.0.1", "localhost");
  const link = server.link.replace("127.0.0.1", "localhost");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable", { enableUI: false });
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  try {
    await register(page, link);
    await page.goto(`${origin}/settings/security`);
    await page.getByRole("button", { name: "Passkey ekle", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Passkey adı").fill("Test laptop");
    await dialog.getByLabel("Şifren", { exact: true }).fill(password);
    await dialog.getByRole("button", { name: "Passkey ekle", exact: true }).click();
    await expect(page.getByText("Test laptop", { exact: true })).toBeVisible();
    await expect(dialog).not.toBeVisible();
    const credentials = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    expect(credentials.credentials).toHaveLength(1);
    expect(credentials.credentials[0].isResidentCredential).toBe(true);
    await page.request.post(`${origin}/api/logout`);
    await page.goto(`${origin}/login`);
    const assertion = page.waitForRequest(r => r.url().endsWith("/api/passkeys/login/finish"));
    await page.getByRole("button", { name: "Passkey ile giriş yap" }).click();
    const submitted = (await assertion).postDataJSON();
    await expect(page.getByRole("heading", { name: "Genel bakış" })).toBeVisible();
    await page.goto(`${origin}/settings/security`);
    const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Passkey anahtarları", exact: true }) });
    await expect(card.getByText(/Son kullanım:/)).toBeVisible();
    await card.getByRole("button", { name: "Kaldır", exact: true }).click();
    await page.getByRole("dialog").getByLabel("Şifren", { exact: true }).fill(password);
    await page.getByRole("dialog").getByRole("button", { name: "Evet, sil" }).click();
    await expect(card.getByText("Kayıtlı passkey yok.")).toBeVisible();
    await page.request.post(`${origin}/api/logout`);
    const replay = await page.request.post(`${origin}/api/passkeys/login/finish`, { data: submitted });
    expect(replay.status()).toBe(401);
  } finally { await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }).catch(() => {}); }
});
