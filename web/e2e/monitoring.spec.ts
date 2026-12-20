import { expect } from "@playwright/test";
import { register, test } from "./server";

test("shows host measurements and filters the monitoring log", async ({page,server}) => {
  await register(page, server.link);
  await page.goto(server.url+"/monitoring/resources");
  await expect(page.getByRole("img",{name:"İşlemci ve bellek"})).toBeVisible();
  await page.getByRole("button", {name:/Zaman aralığı/}).click();
  await page.getByRole("menuitemradio", {name:/^7/}).click();
  await page.getByRole("button",{name:"Duraklat"}).click();
  await expect(page.getByRole("button",{name:"Devam et"})).toBeVisible();
  await page.setViewportSize({width:375,height:800});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.goto(server.url+"/monitoring/logs");
  await page.getByRole("button", {name:"Tüm uygulamalar"}).click();
  await page.getByRole("menuitemradio", {name:"Tüm uygulamalar"}).click();
  await page.getByRole("button", {name:/Log kaynağı/}).click();
  await page.getByRole("menuitemradio", {name:"Surn sistemi"}).click();
  await expect(page.getByText("Surn monitoring started", {exact:false}).first()).toBeVisible();
  await page.getByRole("button",{name:"Tam ekran"}).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button",{name:"Tam ekran"})).toBeVisible();
  await page.getByRole("searchbox",{name:"Ara",exact:true}).fill("missing-log-line-321");
  await expect(page.getByText("Bu seçim için kayıt yok.")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});
