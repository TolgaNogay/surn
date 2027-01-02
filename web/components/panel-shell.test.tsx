import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { SessionGate } from "@/components/session-gate";
import { news } from "@/lib/news";
import { ada, stubApi } from "@/test-utils";
import { PanelShell } from "./panel-shell";

const nav = vi.hoisted(() => ({ router: { replace: vi.fn(), push: vi.fn() }, path: "/" }));
vi.mock("next/navigation", () => ({ useRouter: () => nav.router, usePathname: () => nav.path, useSearchParams: () => new URLSearchParams("id=7") }));
beforeEach(() => {
  nav.router.push.mockClear();
  nav.router.replace.mockClear();
  localStorage.clear();
});

async function open(path: string) {
  nav.path = path;
  stubApi({ "GET /api/setup": { status: 200, body: { needed: false } }, "GET /api/me": { status: 200, body: ada }, "POST /api/logout": { status: 204 } });
  render(
    <SessionGate page="home">
      <PanelShell>içerik</PanelShell>
    </SessionGate>,
  );
  return screen.findByRole("navigation", { name: "Menü" });
}

it("marks the open page and unfolds its section", async () => {
  const menu = await open("/team/members");
  expect(screen.queryByRole("heading", { level: 1, name: "Üyeler" })).not.toBeInTheDocument();
  expect(within(menu).getByRole("link", { name: "Üyeler" })).toHaveAttribute("aria-current", "page");
  expect(within(menu).getByRole("button", { name: "Ekip" })).toHaveAttribute("aria-expanded", "true");
  expect(within(menu).getByRole("button", { name: "Anahtarlar" })).toHaveAttribute("aria-expanded", "false");
});

it("shows the divided settings submenu inside the panel sidebar", async () => {
  const menu = await open("/settings/general");
  expect(screen.getByRole("heading", { level: 1, name: "Genel" })).toBeInTheDocument();
  expect(within(menu).getByRole("link", { name: "Ayarlar" })).toHaveAttribute("href", "/");
  expect(within(menu).getByRole("link", { name: "Genel" })).toHaveAttribute("aria-current", "page");
  const links = within(menu).getAllByRole("link").map((el) => el.getAttribute("href"));
  expect(links).toEqual([
    "/",
    "/settings/general",
    "/settings/advanced",
    "/settings/updates",
    "/settings/image-scanning",
    "/settings/authentication",
    "/settings/email",
    "/settings/backup",
  ]);
});

it("smoothly scrolls to and highlights the selected auth provider", async () => {
  nav.path = "/settings/authentication";
  const scrollIntoView = vi.fn();
  stubApi({ "GET /api/setup": { status: 200, body: { needed: false } }, "GET /api/me": { status: 200, body: ada }, "POST /api/logout": { status: 204 } });
  render(
    <SessionGate page="home">
      <PanelShell>
        <div id="azure" ref={(el) => { if (el) el.scrollIntoView = scrollIntoView; }} />
      </PanelShell>
    </SessionGate>,
  );
  const menu = await screen.findByRole("navigation", { name: "Menü" });
  const azureLink = within(menu).getByRole("link", { name: /Azure/ });
  await userEvent.click(azureLink);
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  expect(azureLink).toHaveAttribute("aria-current", "location");
});

it("has its own menu inside of an app", async () => {
  const menu = await open("/app/variables");
  expect(within(menu).getByRole("link", { name: "Ortam değişkenleri" })).toHaveAttribute("aria-current", "page");
  expect(within(menu).getByRole("link", { name: "Genel" })).toHaveAttribute("href", "/app?id=7");
  expect(within(menu).getByRole("link", { name: "Yayınlar" })).toHaveAttribute("href", "/app/deployments?id=7");
  expect(within(menu).getByRole("link", { name: "Projeler" })).toHaveAttribute("href", "/projects");
  expect(within(menu).queryByRole("link", { name: "Sunucular" })).not.toBeInTheDocument();
});

it("folds and unfolds a section", async () => {
  const menu = await open("/");
  expect(within(menu).getByRole("link", { name: "Genel bakış" })).toHaveAttribute("aria-current", "page");
  expect(within(menu).queryByRole("link", { name: "Üyeler" })).not.toBeInTheDocument();
  await userEvent.click(within(menu).getByRole("button", { name: "Ekip" }));
  expect(within(menu).getByRole("link", { name: "Üyeler" })).toHaveAttribute("href", "/team/members");
  await userEvent.click(within(menu).getByRole("button", { name: "Ekip" }));
  expect(within(menu).queryByRole("link", { name: "Üyeler" })).not.toBeInTheDocument();
});

it("closes the phone menu on Escape and restores focus to its toggle", async () => {
  await open("/");
  const toggle = screen.getByRole("button", { name: "Menüyü aç" });
  await userEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("{Escape}");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(toggle).toHaveFocus();
});

it("closes the phone menu even when tapping the current page", async () => {
  const menu = await open("/");
  const toggle = screen.getByRole("button", { name: "Menüyü aç" });
  await userEvent.click(toggle);
  await userEvent.click(within(menu).getByRole("link", { name: "Genel bakış" }));
  expect(toggle).toHaveAttribute("aria-expanded", "false");
});

it.each(["{Meta>}k{/Meta}", "{Control>}k{/Control}"])("searches with %s and opens a page with the keyboard", async (keys) => {
  await open("/");
  await userEvent.keyboard(keys);
  const input = await screen.findByRole("combobox", { name: "Ara" });
  await waitFor(() => expect(input).toHaveFocus());
  await userEvent.type(input, "bildirimler");
  const options = screen.getAllByRole("option");
  expect(options).toHaveLength(6);
  expect(options[0]).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}");
  expect(options[1]).toHaveAttribute("aria-selected", "true");
  expect(input).toHaveAttribute("aria-activedescendant", options[1].id);
  await userEvent.keyboard("{Enter}");
  expect(nav.router.push).toHaveBeenCalledWith("/notifications/discord");
  await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
});

it("says when nothing matches, and starts empty the next time", async () => {
  await open("/");
  await userEvent.click(screen.getByRole("button", { name: /^Ara/ }));
  await userEvent.type(await screen.findByRole("combobox"), "zzz{Enter}");
  expect(screen.getByText("Sonuç yok.")).toBeInTheDocument();
  expect(nav.router.push).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: /^Ara/ }));
  expect(await screen.findByRole("combobox")).toHaveValue("");
});

it("opens the account menu, with the number of unread news", async () => {
  await open("/");
  await userEvent.click(screen.getByRole("button", { name: "Hesap menüsü" }));
  const menu = await screen.findByRole("menu");
  expect(within(menu).getByText("ada@example.com")).toBeInTheDocument();
  const items = within(menu).getAllByRole("menuitem");
  expect(items.map((item) => item.getAttribute("href"))).toEqual([
    "/settings/profile", "/settings/appearance", "/settings/language", "/settings/security", "/news", "/docs", "/feedback", "/sponsor", null,
  ]);
  expect(items[4]).toHaveTextContent(`Yenilikler${news.length > 9 ? "9+" : news.length}`);
  await userEvent.click(within(menu).getByRole("menuitem", { name: "Çıkış yap" }));
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/login"));
});

it("counts only news that came after the last visit", async () => {
  localStorage.setItem("news-seen", String(news[1].id));
  await open("/");
  await userEvent.click(screen.getByRole("button", { name: "Hesap menüsü" }));
  expect(await screen.findByRole("menuitem", { name: /Yenilikler/ })).toHaveTextContent("Yenilikler1");
});

it("narrows the sidebar, remembers it, and widens it to show a section", async () => {
  const menu = await open("/");
  await userEvent.click(screen.getByRole("button", { name: "Menüyü daralt" }));
  expect(localStorage.getItem("sidebar")).toBe("narrow");
  expect(within(menu).getByRole("link", { name: "Projeler" })).toHaveAttribute("title", "Projeler");
  await userEvent.click(within(menu).getByRole("button", { name: "Ekip" }));
  expect(localStorage.getItem("sidebar")).toBeNull();
  expect(within(menu).getByRole("link", { name: "Üyeler" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Menüyü daralt" })).toBeInTheDocument();
});
