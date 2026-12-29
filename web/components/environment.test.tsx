import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { EnvironmentPage } from "./environment";

const nav = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, search: "env=10" }));
vi.mock("next/navigation", () => ({ useRouter: () => nav.router, useSearchParams: () => new URLSearchParams(nav.search) }));
beforeEach(() => {
  nav.search = "env=10";
  nav.router.push.mockClear();
  nav.router.replace.mockClear();
});

const projects = [
  { id: 1, name: "Blog", description: "", createdAt: 1, resources: 2, environments: [{ id: 10, name: "production" }, { id: 11, name: "staging" }] },
  { id: 2, name: "Mağaza", description: "", createdAt: 2, resources: 0, environments: [{ id: 20, name: "production" }] },
];
const app = (id: number, name: string, domain = "") => ({ id, name, repo: `https://github.com/ada/${name}`, branch: "main", domain, port: 3000, environmentId: 10, live: "none", latest: "", url: domain && `https://${domain}` });
const replies = {
  "GET /api/projects": { status: 200, body: projects },
  "GET /api/environments/10/apps": { status: 200, body: [{ ...app(1, "web", "example.com"), live: "running", latest: "live" }, app(2, "api")] },
};
const rows = () => screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell")[0].textContent);

it("shows the resources in a table that can be searched and sorted", async () => {
  stubApi(replies);
  render(<EnvironmentPage />);
  expect(await screen.findByRole("heading", { level: 1, name: "production" })).toBeInTheDocument();
  expect(screen.getByText(/2 kaynak/)).toHaveTextContent("Blog içinde 2 kaynak");
  expect(rows()).toEqual(["api", "web"]);
  expect(screen.getAllByRole("row")[2]).toHaveTextContent("Yayında");
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("Yayınlanmadı");
  expect(screen.getByRole("link", { name: "web" })).toHaveAttribute("href", "/app?id=1");
  expect(screen.getByRole("link", { name: "example.com" })).toHaveAttribute("href", "https://example.com");
  await userEvent.click(screen.getByRole("button", { name: "Kaynak" }));
  expect(rows()).toEqual(["web", "api"]);
  expect(screen.getByRole("columnheader", { name: "Kaynak" })).toHaveAttribute("aria-sort", "descending");
  await userEvent.type(screen.getByRole("searchbox", { name: "Kaynak ara" }), "example");
  expect(rows()).toEqual(["web"]);
});

it("adds a resource", async () => {
  nav.search = "env=10&new=1";
  stubApi({ ...replies, "POST /api/environments/10/apps": { status: 422, body: { error: "x", fields: { domain: "domain_taken" } } } });
  render(<EnvironmentPage />);
  expect(await screen.findByRole("heading", { level: 1, name: "Bir kaynak seçin" })).toBeInTheDocument();
  const configureButtons = screen.getAllByRole("button", { name: /Yapılandır/ });
  await userEvent.click(configureButtons[0]);
  await userEvent.type(await screen.findByLabelText("Repo adresi"), "https://github.com/ada/Yeni_Site.git");
  // The name is suggested from the address until it is typed by hand.
  expect(screen.getByLabelText("Ad")).toHaveValue("yeni-site");
  await userEvent.type(screen.getByLabelText("Domain (isteğe bağlı)"), "example.com");
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() => expect(screen.getByLabelText("Domain (isteğe bağlı)")).toHaveAccessibleDescription("Bu domain başka bir uygulamada kullanılıyor."));
  const fetchMock = stubApi({ ...replies, "POST /api/environments/10/apps": { status: 201, body: app(3, "yeni-site") } });
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/app/deployments?id=3"));
  const postCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/environments/10/apps" && init?.method === "POST");
  expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({
    name: "yeni-site", description: "", repo: "https://github.com/ada/Yeni_Site.git", branch: "", domain: "example.com", port: 3000,
    kind: "application", sourceType: "git", templateId: "public-git", healthMode: "http",
  });
}, 15000);

it("lists and configures 1-click services and databases", async () => {
  nav.search = "env=10&new=1";
  const fetchMock = stubApi({
    ...replies,
    "POST /api/environments/10/apps": { status: 201, body: { ...app(4, "wg-easy", "vpn.example.com"), kind: "service", sourceType: "image", templateId: "wg-easy", port: 51821 } },
  });
  render(<EnvironmentPage />);
  expect(await screen.findByText("PostgreSQL")).toBeInTheDocument();
  expect(screen.getByText("WordPress")).toBeInTheDocument();
  expect(screen.getByText("Dashy")).toBeInTheDocument();
  expect(screen.getByText("Umami")).toBeInTheDocument();
  expect(screen.getByText("Home Assistant")).toBeInTheDocument();
  expect(screen.getByText("Jellyfin")).toBeInTheDocument();
  expect(screen.getByText("n8n")).toBeInTheDocument();
  expect(screen.getByText("Nextcloud")).toBeInTheDocument();
  expect(screen.getByText("ntfy")).toBeInTheDocument();
  expect(screen.getByText("Pi-hole")).toBeInTheDocument();
  expect(screen.getByText("Strapi")).toBeInTheDocument();
  expect(screen.getByText("Supabase")).toBeInTheDocument();
  expect(screen.getByText("Uptime Kuma")).toBeInTheDocument();
  expect(screen.getByText("WireGuard Easy (VPN + Admin UI)")).toBeInTheDocument();

  await userEvent.type(screen.getByRole("searchbox", { name: "Kaynaklarda ara..." }), "wireguard");
  expect(screen.queryByText("WordPress")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Yapılandır/ }));
  expect(await screen.findByLabelText("Port")).toHaveValue("51821");
  await userEvent.type(screen.getByLabelText("Domain (isteğe bağlı)"), "vpn.example.com");
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/app/deployments?id=4"));
  const postCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/environments/10/apps" && init?.method === "POST");
  expect(JSON.parse(String(postCall?.[1]?.body))).toMatchObject({
    name: "wg-easy",
    kind: "service",
    sourceType: "image",
    templateId: "wg-easy",
    port: 51821,
    domain: "vpn.example.com",
    deployNow: true,
  });
}, 15000);

it("switches between projects and environments", async () => {
  stubApi({ ...replies, "POST /api/projects/1/environments": { status: 201, body: { id: 12, name: "test" } } });
  render(<EnvironmentPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Proje: Blog" }));
  expect(await screen.findByRole("menuitem", { name: "Mağaza" })).toHaveAttribute("href", "/project?env=20");
  await userEvent.keyboard("{Escape}");
  await userEvent.click(screen.getByRole("button", { name: "Ortam: production" }));
  expect(await screen.findByRole("menuitem", { name: "staging" })).toHaveAttribute("href", "/project?env=11");
  await userEvent.click(screen.getByRole("menuitem", { name: "Yeni ortam" }));
  await userEvent.type(await screen.findByLabelText("Ortam adı"), "test");
  await userEvent.click(screen.getByRole("button", { name: "Oluştur" }));
  await waitFor(() => expect(nav.router.push).toHaveBeenCalledWith("/project?env=12"));
});

it("goes to a remaining environment after deleting this one", async () => {
  const mock = stubApi({ ...replies, "DELETE /api/environments/10": { status: 204 } });
  render(<EnvironmentPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Ortam ayarları" }));
  await userEvent.click(await screen.findByRole("button", { name: "Ortamı sil" }));
  const confirm = screen.getByRole("button", { name: "Evet, sil" });
  expect(confirm).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Onaylamak için production yaz"), "production");
  await userEvent.type(screen.getByLabelText("Şifre"), "secret123");
  await userEvent.click(confirm);
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/project?env=11"));
  const del = mock.mock.calls.find(([url, init]) => url === "/api/environments/10" && init?.method === "DELETE");
  expect(JSON.parse(String(del?.[1]?.body))).toEqual({ password: "secret123" });
});

it("redirects home when the environment is gone", async () => {
  nav.search = "env=99";
  stubApi({ ...replies, "GET /api/environments/99/apps": { status: 404, body: { error: "not_found" } } });
  render(<EnvironmentPage />);
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/"));
});
