import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import { password, register, test } from "./server";

async function logout(page: Page) {
  const menu = page.getByRole("button", { name: "Menüyü aç" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Hesap menüsü" }).click();
  await page.getByRole("menuitem", { name: "Çıkış yap" }).click();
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
  await expect(page.getByText("Ada Lovelace")).toBeVisible();

  await logout(page);
  await expect(page).toHaveURL(`${server.url}/login`);
  await page.goto(server.link);
  await expect(page).toHaveURL(`${server.url}/login`);

  await page.getByLabel("Kullanıcı adı veya e-posta").fill("ada@example.com");
  await page.getByLabel("Şifre", { exact: true }).fill("yanlış");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await expect(page.getByText("Kullanıcı adı veya şifre yanlış.")).toBeVisible();
  await page.getByLabel("Şifre", { exact: true }).fill(password);
  await page.getByLabel("Şifre", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Genel bakış" })).toBeVisible();
  expect(problems).toEqual([]);
});

/** The code an authenticator app would show, steps*30 seconds from now. */
function totp(secret: string, steps = 0): string {
  const bits = [...secret].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  const counter = Buffer.alloc(8);
  counter.writeBigInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps));
  const sum = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((sum.readUInt32BE(sum[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

test("two-factor login: turn on, sign in with the app and a recovery code, turn off", async ({ page, server }, info) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() === 404) problems.push(`404 ${r.url()}`);
  });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  await register(page, server.link);
  await page.getByRole("link", { name: "Güvenliğe Git" }).click();
  await expect(page).toHaveURL(`${server.url}/settings/security`);
  await page.getByRole("button", { name: "Aç", exact: true }).click();
  const secret = (await page.getByText(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/).textContent())!.replaceAll(" ", "");

  // Read the QR code the way a phone does, where the browser can.
  const scanned = await page.evaluate(async () => {
    type Detector = { detect(i: ImageBitmapSource): Promise<{ rawValue: string }[]> };
    const Detector = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    if (!Detector) return null;
    const svg = document.querySelector("svg[role=img]")!.cloneNode(true) as SVGElement;
    svg.setAttribute("width", "400");
    svg.setAttribute("height", "400");
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 400, 400);
    context.drawImage(image, 0, 0);
    return (await new Detector({ formats: ["qr_code"] }).detect(canvas))[0]?.rawValue ?? "";
  });
  info.annotations.push({ type: "qr", description: scanned === null ? "not readable in this browser" : "scanned" });
  if (scanned !== null) expect(scanned).toBe(`otpauth://totp/Surn:ada?secret=${secret}&issuer=Surn`);

  await page.getByLabel("Uygulamadaki 6 haneli kod").fill(totp(secret));
  await page.getByLabel("Şifren", { exact: true }).fill("yanlış");
  await page.getByRole("button", { name: "Doğrula ve aç" }).click();
  await expect(page.getByText("Şifre yanlış.")).toBeVisible();
  await shot("2fa-setup");
  await page.getByLabel("Uygulamadaki 6 haneli kod").fill(totp(secret));
  await page.getByLabel("Şifren", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Doğrula ve aç" }).click();
  await expect(page.getByText("bir daha gösterilmeyecek")).toBeVisible();
  const codes = await page.locator("main li").allTextContents();
  expect(codes).toHaveLength(10);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "İndir" }).click()]);
  expect(await readFile(await file.path(), "utf8")).toContain(codes.join("\n"));
  await shot("2fa-codes");
  await page.getByRole("button", { name: "Kaydettim" }).click();
  await shot("2fa-on");

  async function passwordStep() {
    await logout(page);
    await page.getByLabel("Kullanıcı adı veya e-posta").fill("ada");
    await page.getByLabel("Şifre", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await expect(page.getByRole("heading", { name: "Doğrulama kodu" })).toBeVisible();
  }
  await passwordStep();
  await page.getByLabel("6 haneli kod").fill("abc");
  await page.getByRole("button", { name: "Doğrula" }).click();
  await expect(page.getByText("Kod yanlış veya daha önce kullanıldı.")).toBeVisible();
  await shot("2fa-login");
  await page.getByLabel("6 haneli kod").fill(totp(secret, 1));
  await page.getByRole("button", { name: "Doğrula" }).click();
  await expect(page.getByRole("heading", { name: "Genel bakış" })).toBeVisible();

  await passwordStep();
  await page.getByRole("button", { name: "Yedek kod kullan" }).click();
  await page.getByLabel("Yedek kod").fill(codes[0].toLowerCase());
  await page.setViewportSize({ width: 375, height: 667 });
  await shot("2fa-login-recovery-mobile");
  await page.getByRole("button", { name: "Doğrula" }).click();
  await expect(page.getByRole("heading", { name: "Genel bakış" })).toBeVisible();

  await page.goto(`${server.url}/settings/security`);
  await expect(page.getByText("9 yedek kodun kaldı.")).toBeVisible();
  await page.getByRole("button", { name: "Kapat" }).click();
  await page.getByLabel("6 haneli kod veya yedek kod").fill(codes[1]);
  await page.getByLabel("Şifren", { exact: true }).fill(password);
  await shot("2fa-disable-mobile");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole("button", { name: "Doğrulamayı kapat" }).click();
  await expect(page.getByText("Şu an kapalı.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("every menu page opens, by click, by address and by search", async ({ page, server }, info) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" || /Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`);
  });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  await register(page, server.link);
  problems.length = 0; // before signing in, /api/me answers 401

  const menu = page.getByRole("navigation", { name: "Menü" });
  for (const section of await menu.getByRole("button").all()) await section.click();
  const links = await menu.getByRole("link").evaluateAll((all) => all.map((a) => [a.getAttribute("href")!, a.textContent!]));
  expect(links).toHaveLength(22);
  for (const [href, title] of links) {
    await menu.locator(`a[href="${href}"]`).click();
    await expect(page).toHaveURL(server.url + href);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    // Moving between pages must not fold what was opened by hand.
    await expect(menu.getByRole("link")).toHaveCount(22);
  }
  await page.goto(`${server.url}/monitoring/logs`);
  await expect(page.getByText("Bu bölüm henüz hazır değil.")).toBeVisible();
  await expect(menu.getByRole("link", { name: "Loglar" })).toHaveAttribute("aria-current", "page");
  await shot("menu");

  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox").fill("guv");
  await shot("menu-search");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${server.url}/settings/security`);

  const account = page.getByRole("button", { name: "Hesap menüsü" });
  await account.click();
  await shot("account");
  await page.getByRole("menuitem", { name: /Yenilikler/ }).click();
  await expect(page).toHaveURL(`${server.url}/news`);
  for (const [name, path] of [["Profil", "/settings/profile"], ["Görünüm", "/settings/appearance"], ["Dil", "/settings/language"], ["Dokümantasyon", "/docs"], ["Geri bildirim", "/feedback"], ["Destek ol", "/sponsor"]]) {
    await account.click();
    await page.getByRole("menuitem", { name }).click();
    await expect(page).toHaveURL(server.url + path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  }
  await page.goto(`${server.url}/settings/appearance`);
  await expect(menu.getByRole("link", { name: "Görünüm" })).toBeInViewport({ ratio: 1 });
  await shot("appearance");
  await page.getByRole("button", { name: "Menüyü daralt" }).click();
  expect((await page.locator("aside").boundingBox())!.width).toBeLessThan(80);
  await page.reload();
  await account.click();
  await shot("narrow");
  await page.keyboard.press("Escape");
  expect((await page.locator("aside").boundingBox())!.width).toBeLessThan(80);

  // Phones show the whole menu, also when it was narrowed on a wide window.
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Menüyü aç" }).click();
  await expect(menu.getByText("Projeler")).toBeInViewport();
  expect((await menu.getByText("Projeler").boundingBox())!.width).toBeGreaterThan(40);
  await shot("menu-mobile");
  await menu.getByRole("link", { name: "Projeler" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projeler");
  await expect(menu).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  expect(problems).toEqual([]);
});

test("a wide photo becomes a small square one, next to the name", async ({ page, server }, info) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  await register(page, server.link);
  await page.screenshot({ path: info.outputPath("overview.png") });
  // Red on the sides, which must be cut off, and blue in the middle.
  const picture = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [3000, 1000];
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#f00";
    context.fillRect(0, 0, 3000, 1000);
    context.fillStyle = "#00f";
    context.fillRect(1000, 0, 1000, 1000);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.goto(`${server.url}/settings/profile`);
  await page.getByLabel("Fotoğraf seç").setInputFiles({ name: "ben.png", mimeType: "image/png", buffer: Buffer.from(picture, "base64") });
  const photo = page.getByRole("button", { name: "Hesap menüsü" }).locator("img");
  await expect(photo).toBeVisible();
  await page.reload();
  await expect(photo).toBeVisible();
  const seen = await photo.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = img.naturalWidth;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    const [red, , blue] = context.getImageData(4, 128, 1, 1).data;
    return { size: [img.naturalWidth, img.naturalHeight], blue: blue > 200 && red < 50 };
  });
  expect(seen).toEqual({ size: [256, 256], blue: true });
  await page.screenshot({ path: info.outputPath("profile.png") });
  await page.getByRole("button", { name: "Kaldır" }).click();
  await expect(photo).toBeHidden();
  await page.getByLabel("Fotoğraf seç").setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByText("Bu dosya açılamadı. JPG veya PNG dene.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("projects: create, add resources, switch environments, delete", async ({ page, server }, info) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => {
    if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
  });
  const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}.png`) });
  const title = page.getByRole("heading", { level: 1 });
  await register(page, server.link);
  await page.getByRole("link", { name: "Projelere Git" }).click();
  await shot("projects-empty");
  await page.getByRole("button", { name: "Yeni Proje" }).first().click();
  await page.waitForTimeout(300);
  await shot("project-form");
  await page.setViewportSize({ width: 375, height: 560 });
  await expect(page.getByRole("button", { name: "Oluştur" })).toBeInViewport({ ratio: 1 });
  await shot("project-form-mobile");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Kapat" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  for (const name of ["Müşteri siteleri", "Blog"]) {
    await page.getByRole("button", { name: "Yeni Proje" }).first().click();
    await page.getByLabel("Proje adı").fill(name);
    await page.getByLabel("Proje adı").press("Enter");
    await expect(title).toHaveText("production");
    await expect(page.getByRole("button", { name: `Proje: ${name}` })).toBeVisible();
    await page.getByRole("link", { name: "Projeler" }).first().click();
    await expect(title).toHaveText("Projeler");
  }
  await page.getByRole("link", { name: "Blog: yeni kaynak" }).click();
  await page.getByLabel("Repo adresi").fill("git@github.com:ada/web.git");
  await page.getByLabel("Ad", { exact: true }).fill("web");
  await page.getByLabel("Port").fill("abc");
  await page.getByRole("button", { name: "Ekle" }).click();
  await expect(page.getByText("https://github.com/kullanici/repo gibi bir adres yaz.")).toBeVisible();
  await expect(page.getByText("1 ile 65535 arasında bir sayı yaz.")).toBeVisible();
  await shot("resource-form");
  await page.getByLabel("Repo adresi").fill("https://github.com/ada/web");
  await page.getByLabel("Port").fill("8080");
  await page.getByLabel("Domain").fill("https://Blog.Example.com/");
  await page.getByRole("button", { name: "Ekle" }).click();
  await expect(title).toHaveText("Yayınlar");
  await expect(page.getByRole("button", { name: "Uygulama: web" })).toBeVisible();
  await expect(page.getByText("Henüz yayınlanmadı")).toBeVisible();
  await page.getByRole("link", { name: "production" }).click();
  await expect(page.getByRole("link", { name: "blog.example.com" })).toBeVisible();
  for (const name of ["api", "worker"]) {
    await page.getByRole("button", { name: "Yeni Kaynak" }).click();
    await page.getByLabel("Repo adresi").fill(`https://github.com/ada/${name}`);
    await page.getByRole("button", { name: "Ekle" }).click();
    await expect(page.getByRole("button", { name: `Uygulama: ${name}` })).toBeVisible();
    await page.getByRole("link", { name: "production" }).click();
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await page.reload();
  await expect(page.getByText("Blog içinde 3 kaynak")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Menü" }).getByRole("link", { name: "Projeler" })).toHaveAttribute("aria-current", "page");
  await shot("environment");

  await page.getByRole("link", { name: "web", exact: true }).click();
  await expect(page.getByLabel("Port")).toHaveValue("8080");
  const appMenu = page.getByRole("navigation", { name: "Menü" });
  for (const row of await appMenu.getByRole("link").all()) {
    const name = (await row.textContent())!;
    if (name === "Projeler") continue;
    await row.click();
    await expect(title).toHaveText(name);
    await expect(appMenu.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
  }
  await page.goBack();
  await page.getByRole("link", { name: "Ortam değişkenleri" }).click();
  await page.getByRole("button", { name: ".env yapıştır" }).click();
  await page.getByRole("textbox", { name: ".env" }).fill("DATABASE_URL=postgres://ada@db/web\nMODE=production");
  await page.getByRole("button", { name: "Ekle" }).click();
  await page.getByRole("button", { name: "DATABASE_URL: göster" }).click();
  await expect(page.getByText("postgres://ada@db/web")).toBeVisible();
  await shot("variables");
  await page.getByRole("link", { name: "Genel", exact: true }).click();
  await page.getByLabel("Açıklama").fill("Ana site");
  await page.getByRole("button", { name: "Kaydet" }).first().click();
  await expect(page.getByText("Kaydedildi")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Açıklama")).toHaveValue("Ana site");
  await page.screenshot({ path: info.outputPath("general.png"), fullPage: true });
  await page.getByRole("link", { name: "Tehlikeli bölge" }).click();
  await page.getByRole("button", { name: "Uygulamayı sil" }).click();
  await page.getByRole("button", { name: "Evet, sil" }).click();
  await expect(page.getByText("Blog içinde 2 kaynak")).toBeVisible();

  await page.getByRole("button", { name: "Ortam: production" }).click();
  await shot("environment-menu");
  await page.getByRole("menuitem", { name: "Yeni ortam" }).click();
  await page.getByLabel("Ortam adı").fill("staging");
  await page.getByRole("button", { name: "Oluştur" }).click();
  await expect(title).toHaveText("staging");
  await expect(page.getByText("Burada henüz kaynak yok.")).toBeVisible();
  await page.getByRole("button", { name: "Ortam ayarları" }).click();
  await page.getByRole("button", { name: "Ortamı sil" }).click();
  await page.getByRole("button", { name: "Evet, sil" }).click();
  await expect(title).toHaveText("production");

  await page.getByRole("button", { name: "Ortam ayarları" }).click();
  await page.getByLabel("Ortam adı").fill("a".repeat(40));
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(title).toHaveText("a".repeat(40));
  await page.setViewportSize({ width: 375, height: 667 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const switcher = (await page.getByRole("button", { name: /^Ortam: / }).boundingBox())!;
  expect(switcher.width).toBeLessThanOrEqual(240);
  expect((await page.getByRole("button", { name: /^Ortam: / }).locator("svg").boundingBox())!.x).toBeLessThan(switcher.x + switcher.width);
  await shot("environment-mobile");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${server.url}/projects`);
  await expect(page.getByText("1 ortam · 2 kaynak")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sırala/ })).not.toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await shot("projects");
  await page.getByRole("button", { name: "Blog: ayarlar" }).click();
  await page.getByRole("button", { name: "Projeyi sil" }).click();
  await page.getByRole("button", { name: "Evet, sil" }).click();
  await expect(page.getByText("Önce içindeki kaynakları sil.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Müşteri siteleri: ayarlar" }).click();
  await page.getByRole("button", { name: "Projeyi sil" }).click();
  await page.getByRole("button", { name: "Evet, sil" }).click();
  await expect(page.getByRole("link", { name: "Müşteri siteleri", exact: true })).toBeHidden();
  await page.goto(`${server.url}/project?env=999`);
  await expect(page.getByText("Bulunamadı. Silinmiş olabilir.")).toBeVisible();
  expect(problems).toEqual([]);
});

for (const language of ["tr", "en", "de", "fr", "ko"]) test(`every page fits in ${language}`, async ({ page, server }, info) => {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  await register(page, server.link);
  const env = await page.evaluate(async () => {
    const send = async (path: string, body: object) => {
      const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return (await res.json()) as { id: number; environments: { id: number }[] };
    };
    const id = (await send("/api/projects", { name: "Blog", description: "" })).environments[0].id;
    await send(`/api/environments/${id}/apps`, { name: "web", repo: "https://github.com/ada/web", branch: "main", domain: "", port: 3000 });
    return id; // the app has the id 1
  });
  const menu = page.getByRole("navigation").first();
  for (const section of await menu.getByRole("button").all()) await section.click();
  const links = await menu.getByRole("link").evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
  const paths = [...links, "/news", "/docs", "/feedback", "/sponsor", `/project?env=${env}`, `/project?env=${env}&new=1`, "/app?id=1", "/app/domain?id=1", "/app/variables?id=1", "/app/source?id=1", "/app/deployments?id=1", "/app/logs?id=1", "/app/limits?id=1", "/app/danger?id=1"];

  await page.evaluate((code) => localStorage.setItem("language", code), language);
  for (const path of paths) {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(server.url + path);
    await expect(page.locator("main h1")).toBeVisible();
    if (path.startsWith("/settings") || path.startsWith("/project") || path.startsWith("/app")) await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    if (["/", "/projects", "/settings/language", "/settings/security", "/app?id=1", "/app/variables?id=1", `/project?env=${env}&new=1`].includes(path)) {
      await page.screenshot({ path: info.outputPath(`${language}${path.replace(/\W+/g, "-")}.png`), animations: "disabled" });
    }
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 720 });
      const found = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        // A button or link whose text does not fit into it
        cut: [...document.querySelectorAll<HTMLElement>("button, a, h1, h2, label")]
          .filter((el) => el.offsetWidth > 1 && el.scrollWidth > el.offsetWidth + 1 && !el.querySelector(".truncate, .sr-only"))
          .map((el) => el.textContent),
        // "menu.docs" or "{count}" instead of a text
        raw: document.body.innerText.match(/\b(menu|soon|action|error|twoFactor|projects?|environment|resource|docs|news|app|status|deployment|section|sectionSoon|general|domain|variables|danger|overview)\.[a-z]\w*|\{\w+\}/g),
      }));
      expect.soft(found, `${language} ${path} at ${width}`).toEqual({ page: 0, cut: [], raw: null });
    }
  }
  expect(problems).toEqual([]);
});

test.describe("in a German browser", () => {
  test.use({ locale: "de-DE" });
  test("the forms start in German and can be switched", async ({ page, server }, info) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => {
      if (/Content.Security.Policy|hydrat/i.test(m.text())) problems.push(m.text());
    });
    await page.goto(server.link);
    await expect(page.getByRole("heading", { name: "Admin-Konto erstellen" })).toBeVisible();
    await page.getByRole("button", { name: "Konto erstellen" }).click();
    await expect(page.getByText("Es fehlt: 12 Zeichen")).toBeVisible();
    // What is already on the screen changes too, also errors and typed values.
    await page.getByLabel("Vor- und Nachname").fill("Ada Lovelace");
    await page.getByRole("button", { name: "Sprache" }).click();
    await page.getByRole("menuitemradio", { name: "한국어" }).click();
    await expect(page.getByText("부족한 항목: 12자")).toBeVisible();
    await expect(page.getByLabel("이름", { exact: true })).toHaveValue("Ada Lovelace");
    await page.waitForTimeout(300);
    await page.screenshot({ path: info.outputPath("ko-register.png") });
    await page.reload();
    await expect(page.getByRole("heading", { name: "관리자 계정 만들기" })).toBeVisible();
    await page.goto(`${server.url}/nope`);
    await expect(page.getByText("페이지를 찾을 수 없습니다")).toBeVisible();
    expect(problems).toEqual([]);
  });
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
  await logout(page);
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
    await page.getByLabel("Şifre", { exact: true }).fill("istanbul2026");
    await page.getByRole("button", { name: "Hesabı oluştur" }).click();
    await expect(page.getByText("Şifreler aynı değil")).toBeVisible();
    await shot("register");
    await register(page, server.link);
    await shot("home");
    await page.setViewportSize({ width: 375, height: 667 });
    await shot("home-mobile");
    await logout(page);
    await expect(page.getByRole("heading", { name: "Giriş yap" })).toBeVisible();
    await shot("login-mobile");
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot("login");
  });
}
