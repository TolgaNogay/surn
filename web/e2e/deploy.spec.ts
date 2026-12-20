import { execFileSync } from "node:child_process";
import { expect } from "@playwright/test";
import { register, test } from "./server";

const docker = (...args: string[]) => execFileSync("docker", args, { encoding: "utf8" }).trim().split("\n").filter(Boolean);

function dockerRuns() {
  try {
    return docker("version", "--format", "{{.Server.Version}}").length > 0;
  } catch {
    return false;
  }
}

// The ports that server.ts gives to the panel lead to the panel of this test only.
const HTTP = 18080;
test.skip(!dockerRuns(), "needs Docker");
test.afterEach(() => {
  const proxy = docker("ps", "-a", "--filter", "label=surn.proxy", "--filter", `publish=${HTTP}`, "--format", "{{.Names}}")[0];
  if (!proxy) return;
  const prefix = proxy.replace(/-caddy$/, "");
  const containers = docker("ps", "-aq", "--filter", `name=^${prefix}-`);
  if (containers.length) docker("rm", "-fv", ...containers);
  const images = docker("images", "-q", prefix);
  if (images.length) docker("rmi", "-f", ...images);
  docker("volume", "rm", `${proxy}-data`, `${proxy}-config`);
  const networks = docker("network", "ls", "-q", "--filter", `name=^${prefix}-`);
  if (networks.length) docker("network", "rm", ...networks);
});

test("deploys a public repository from the panel", async ({ page, server }, info) => {
  test.setTimeout(90_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => {
    if (/Content.Security.Policy|hydrat/i.test(m.text())) problems.push(m.text());
  });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), animations: "disabled" });
  await page.setViewportSize({ width: 1280, height: 860 });
  await register(page, server.link);
  await page.getByRole("link", { name: "Projelere Git" }).click();
  await page.getByRole("button", { name: "Yeni Proje" }).first().click();
  await page.getByLabel("Proje adı").fill("Blog");
  await page.getByRole("button", { name: "Oluştur" }).click();
  await page.getByRole("button", { name: "Yeni Kaynak" }).first().click();
  await page.getByLabel("Repo adresi").fill("https://github.com/crccheck/docker-hello-world");
  await page.getByLabel("Branch").fill("master");
  await page.getByLabel("Port").fill("8000");
  await page.getByRole("button", { name: "Ekle" }).click();
  await expect(page.getByText("docker-hello-world.localhost")).toBeVisible();
  await shot("new");
  await page.getByRole("button", { name: "Domain ekle" }).click();
  await page.getByLabel("Domain").fill("hello.localhost");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Domain yok")).toBeHidden();

  await page.getByRole("button", { name: "Yayınla" }).first().click();
  const log = page.getByRole("region", { name: /^Yayın \d/ });
  await expect(log).toContainText("==> Building", { timeout: 30_000 });
  await shot("building");
  const open = page.getByRole("link", { name: "Siteyi aç" });
  await expect(open).toBeVisible({ timeout: 45_000 });
  await expect(log).toContainText("==> Live");
  await shot("live");
  const site = (await open.getAttribute("href"))!;
  expect(site).toBe(`http://hello.localhost:${HTTP}`);
  const visitor = await page.context().newPage();
  await visitor.goto(site);
  await expect(visitor.locator("body")).toContainText("Hello World");

  // A version that cannot be built leaves the site as it is.
  await page.getByRole("button", { name: "Uygulama ayarları" }).click();
  await page.getByLabel("Branch").fill("no-such-branch");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await page.getByRole("button", { name: "Yayınla" }).click();
  await expect(page.getByText("Repo indirilemedi.")).toBeVisible({ timeout: 30_000 });
  await expect(open).toBeVisible();
  await expect(open).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(log).toHaveCount(1); // only the newest one is open
  await expect(log).toContainText("==> Failed: exit status 128");
  await shot("failed");
  expect((await visitor.reload())!.status()).toBe(200);

  await page.getByRole("tab", { name: "Loglar" }).click();
  await expect(page.getByRole("region", { name: "Loglar" })).toContainText("httpd started");
  await shot("output");
  await page.setViewportSize({ width: 375, height: 800 });
  await page.getByRole("tab", { name: "Yayınlar" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await shot("mobile");
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await shot("dark");

  await page.getByRole("button", { name: "Durdur" }).click();
  await expect(page.getByRole("button", { name: "Başlat" })).toBeVisible({ timeout: 15_000 });
  const stopped = await page.request.get(`http://127.0.0.1:${HTTP}`, { headers: { Host: "hello.localhost" } });
  expect(stopped.status()).toBe(502);
  await page.getByRole("button", { name: "Başlat" }).click();
  await expect(open).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: "production" }).click();
  await expect(page.getByRole("row").nth(1)).toContainText("Yayında");
  await shot("environment");

  await page.getByRole("link", { name: "docker-hello-world", exact: true }).click();
  await page.getByRole("button", { name: "Uygulama ayarları" }).click();
  await page.getByRole("button", { name: "Uygulamayı sil" }).click();
  await page.getByRole("button", { name: "Evet, sil" }).click();
  await expect(page.getByText("Burada henüz kaynak yok.")).toBeVisible({ timeout: 20_000 });
  const proxy = docker("ps", "--filter", `publish=${HTTP}`, "--format", "{{.Names}}")[0];
  expect(docker("ps", "-a", "--filter", `name=^${proxy.replace("caddy", "")}`, "--format", "{{.Names}}")).toEqual([proxy]);
  expect(problems).toEqual([]);
});
