import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

type Server = { url: string; link: string };

// Every test gets its own copy of the real binary with an empty data directory.
const test = base.extend<{ server: Server }>({
  server: async ({}, provide) => {
    const dir = await mkdtemp(join(tmpdir(), "kloudera-e2e-"));
    const child: ChildProcess = spawn(process.env.KLOUDERA_BIN ?? "../kloudera", ["serve"], {
      env: { ...process.env, KLOUDERA_DATA_DIR: dir, KLOUDERA_ADDR: "127.0.0.1:0" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    try {
      await provide(await started(child));
    } finally {
      const closed = new Promise((resolve) => child.once("close", resolve));
      if (child.exitCode === null && child.kill()) await closed;
      await rm(dir, { recursive: true });
    }
  },
});

function started(child: ChildProcess): Promise<Server> {
  return new Promise((resolve, reject) => {
    let out = "";
    child.once("error", reject);
    child.once("exit", (code) => reject(new Error(`server exited with ${code}: ${out}`)));
    child.stdout!.on("data", (chunk) => {
      out += chunk;
      const url = /Panel: (\S+)/.exec(out)?.[1];
      const link = /\S+register\?code=\S+/.exec(out)?.[0];
      if (url && link) resolve({ url, link });
    });
  });
}

const password = "Şeker-Çayı-42";

async function register(page: Page, link: string) {
  await page.goto(link);
  await page.getByLabel("Ad soyad").fill("Ada Lovelace");
  await page.getByLabel("Kullanıcı adı").fill("ada");
  await page.getByLabel("E-posta").fill("ada@example.com");
  await page.getByLabel("Şifre", { exact: true }).fill(password);
  await page.getByLabel("Şifre tekrar", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await expect(page.getByRole("heading", { name: "Projeler" })).toBeVisible();
}

test("first user registers, the panel opens, registration closes", async ({ page, server }) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  // A script or style blocked by the Content-Security-Policy only shows up here.
  page.on("console", (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });

  await page.goto(server.link);
  await page.getByLabel("Şifre", { exact: true }).fill("zayif");
  await expect(page.getByText("Eksik: 12 karakter, büyük harf, rakam, özel işaret")).toBeVisible();

  await register(page, server.link);
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.getByText("ada", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await expect(page).toHaveURL(`${server.url}/login`);
  await page.goto(server.link);
  await expect(page).toHaveURL(`${server.url}/login`);

  await page.getByLabel("Kullanıcı adı veya e-posta").fill("ada@example.com");
  await page.getByLabel("Şifre", { exact: true }).fill("yanlış");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page.getByText("Kullanıcı adı veya şifre yanlış.")).toBeVisible();
  await page.getByLabel("Şifre", { exact: true }).fill(password);
  await page.getByLabel("Şifre", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Projeler" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("home without a session goes to login", async ({ page, browser, server }) => {
  await register(page, server.link);
  const stranger = await browser.newPage();
  await stranger.goto(server.url);
  await expect(stranger).toHaveURL(`${server.url}/login`);
  await stranger.close();
});

test("register form works at 375px width", async ({ page, server }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await register(page, server.link);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test("login is split in half with the form on the left", async ({ page, server }) => {
  await register(page, server.link);
  await page.getByRole("button", { name: "Çıkış yap" }).click();
  const button = page.getByRole("button", { name: "Giriş yap" });
  await expect(button).toBeVisible();
  for (const width of [1280, 800]) {
    await page.setViewportSize({ width, height: 800 });
    const form = (await page.locator("[data-half=form]").boundingBox())!;
    const flow = (await page.locator("[data-half=flow]").boundingBox())!;
    expect([form.x, form.width, flow.x, flow.width]).toEqual([0, width / 2, width / 2, width / 2]);
    expect(form.height).toBe(800);
    expect(flow.height).toBe(800);
  }
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(page.locator("[data-half=flow]")).toBeHidden();
  await expect(button).toBeVisible();
});

test("the chosen theme is kept on every screen and after a reload", async ({ page, server }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(server.link);
  const html = page.locator("html");
  await expect(html).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "Koyu moda geç" }).click();
  await expect(html).toHaveClass(/dark/);
  await expect(page.locator("body")).toHaveCSS("color-scheme", "dark");

  // The theme must be there before the first paint, so before the app's own scripts run.
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.reload();
  await expect(html).toHaveClass(/dark/);
  await page.unroute("**/_next/static/**/*.js");

  await register(page, server.link);
  await page.getByRole("button", { name: "Açık moda geç" }).click();
  await expect(html).not.toHaveClass(/dark/);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`screens in ${colorScheme} mode`, async ({ page, server }, info) => {
    const shot = (name: string) =>
      page.screenshot({ path: info.outputPath(`${name}-${colorScheme}.png`), fullPage: true });
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.goto(server.link);
    await page.getByLabel("Şifre", { exact: true }).fill("kloudera2026");
    await page.getByRole("button", { name: "Hesabı oluştur" }).click();
    await expect(page.getByText("Şifreler aynı değil")).toBeVisible();
    await shot("register");
    await register(page, server.link);
    await shot("home");
    await page.setViewportSize({ width: 375, height: 667 });
    await shot("home-mobile");
    await page.getByRole("button", { name: "Çıkış yap" }).click();
    await expect(page.getByRole("heading", { name: "Giriş yap" })).toBeVisible();
    await shot("login-mobile");
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot("login");
  });
}
