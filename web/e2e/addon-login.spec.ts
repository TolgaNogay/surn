import { expect } from "@playwright/test";
import { password, register, test } from "./server";

test("an add-on document returns to its original URL after login", async ({ page, server }) => {
  await register(page, server.link);
  await page.context().clearCookies();
  const target = "/api/addons/dozzle/ui/?view=logs&limit=20";
  const api = await page.request.get(server.url + target);
  expect(api.status()).toBe(401);
  expect(await api.json()).toEqual({ error: "session_needed" });

  await page.goto(server.url + target);
  await expect(page).toHaveURL(server.url + "/login?redirect=" + encodeURIComponent(target));
  // Keep the test independent of Docker and any live Dozzle instance.
  await page.route(url => url.href === server.url + target, route => route.fulfill({ contentType: "text/html", body: "Dozzle test UI" }));
  await page.getByLabel("Kullanıcı adı veya e-posta").fill("ada");
  await page.getByLabel("Şifre", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Giriş yap", exact: true }).click();
  await expect(page).toHaveURL(server.url + target);
  await expect(page.getByText("Dozzle test UI")).toBeVisible();
  expect((await page.request.get(server.url + "/api/me")).status()).toBe(200);
});

test("a private window opens login while the original window stays signed in", async ({ browser, page, server }) => {
  await register(page, server.link);
  const privateContext = await browser.newContext({ locale: "tr-TR" });
  try {
    const tab = await privateContext.newPage();
    const target = "/api/addons/dozzle/ui/";
    await tab.goto(server.url + target);
    await expect(tab).toHaveURL(server.url + "/login?redirect=" + encodeURIComponent(target));
    await expect(tab.getByLabel("Kullanıcı adı veya e-posta")).toBeVisible();
    const status = await tab.evaluate(async path => (await fetch(path)).status, target);
    expect(status).toBe(401);
    expect((await page.request.get(server.url + "/api/me")).status()).toBe(200);
  } finally {
    await privateContext.close();
  }
});
