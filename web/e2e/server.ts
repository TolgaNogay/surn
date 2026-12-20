import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

type Server = { url: string; link: string };

// Every test gets its own copy of the real binary with an empty data directory.
export const test = base.extend<{ server: Server }>({
  server: async ({}, provide) => {
    const dir = await mkdtemp(join(tmpdir(), "surn-e2e-"));
    const child: ChildProcess = spawn(process.env.SURN_BIN ?? "../surn", ["serve"], {
      // Other ports than a panel that runs for real.
      env: { ...process.env, SURN_DATA_DIR: dir, SURN_ADDR: "127.0.0.1:0", SURN_HTTP_PORT: "18080", SURN_HTTPS_PORT: "18443" },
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

export const password = "Şeker-Çayı-42";

export async function register(page: Page, link: string) {
  await page.goto(link);
  await page.getByLabel("Ad soyad").fill("Ada Lovelace");
  await page.getByLabel("Kullanıcı adı").fill("ada");
  await page.getByLabel("E-posta").fill("ada@example.com");
  await page.getByLabel("Şifre", { exact: true }).fill(password);
  await page.getByLabel("Şifre tekrar", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Hesabı oluştur" }).click();
  await expect(page.getByRole("heading", { name: "Genel bakış" })).toBeVisible();
}
