import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { App, Deployment } from "@/lib/api";
import { stubApi } from "@/test-utils";
import { AppFrame } from "./app";
import { AppSection } from "./app-sections";

const nav = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, path: "/app" }));
vi.mock("next/navigation", () => ({
  useRouter: () => nav.router, usePathname: () => nav.path, useSearchParams: () => new URLSearchParams("id=1"),
}));
beforeEach(() => {
  nav.router.push.mockClear();
  nav.router.replace.mockClear();
});

const projects = [{ id: 1, name: "Blog", description: "", createdAt: 1, resources: 1, environments: [{ id: 10, name: "production" }] }];
const web: App = {
  id: 1, environmentId: 10, name: "web", description: "", repo: "https://github.com/ada/web", branch: "main", domain: "example.com", port: 3000,
  live: "none", latest: "", url: "https://example.com", internal: "web.production",
};
const made = (change: Partial<Deployment>): Deployment => ({
  id: 5, appId: 1, status: "live", commit: "0123456789abcdef", message: "Fix it", problem: "", createdAt: 1_790_000_000, finishedAt: 1_790_000_012, ...change,
});

function stub(app: Partial<App>, deployments: Deployment[], more: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    "GET /api/projects": { status: 200, body: projects },
    "GET /api/apps/1": { status: 200, body: { ...web, ...app } },
    "GET /api/apps/1/deployments": { status: 200, body: deployments },
    "GET /api/environments/10/apps": { status: 200, body: [web, { ...web, id: 2, name: "api" }] },
    ...more,
  });
}
function open(slug: string) {
  nav.path = slug ? `/app/${slug}` : "/app";
  render(
    <AppFrame>
      <AppSection slug={slug} />
    </AppFrame>,
  );
}
type Mock = ReturnType<typeof stubApi>;
const calls = (mock: Mock, method: string, path: string) => mock.mock.calls.filter(([url, init]) => url === path && (init?.method ?? "GET") === method);
const body = (mock: Mock, method: string, path: string) => JSON.parse(String(calls(mock, method, path)[0][1]?.body));

it("deploys from any page and shows the log while it runs", async () => {
  stub({}, []);
  open("deployments");
  expect(await screen.findByRole("heading", { level: 1, name: "Yayınlar" })).toBeInTheDocument();
  expect(screen.getByText("Yayınlanmadı")).toBeInTheDocument();
  expect(screen.getByText("Henüz yayınlanmadı")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Durdur" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Siteyi aç" })).not.toBeInTheDocument();

  const running = made({ status: "building", finishedAt: 0 });
  const mock = stub({ latest: "building" }, [running], {
    "POST /api/apps/1/deployments": { status: 201, body: running },
    "GET /api/deployments/5?from=0": { status: 200, body: { deployment: running, log: "==> Building\n", next: 13 } },
    "GET /api/deployments/5?from=13": { status: 200, body: { deployment: made({}), log: "==> Live\n", next: 22 } },
    "GET /api/deployments/5?from=22": { status: 200, body: { deployment: made({}), log: "", next: 22 } },
    "POST /api/deployments/5/cancel": { status: 204 },
  });
  await userEvent.click(screen.getByRole("button", { name: "Yayınla" }));
  // The running one is open without a click.
  expect(await screen.findByText(/==> Building/)).toBeInTheDocument();
  expect(screen.getAllByText("Derleniyor").length).toBeGreaterThan(0);
  expect(await screen.findByText(/==> Building\s+==> Live/, undefined, { timeout: 3000 })).toBeInTheDocument();
  await waitFor(() => expect(calls(mock, "GET", "/api/deployments/5?from=22")).toHaveLength(1));
  expect(screen.getAllByText(/==> Building/)).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
  expect(calls(mock, "POST", "/api/deployments/5/cancel")).toHaveLength(1);
  expect(nav.router.push).not.toHaveBeenCalled();
});

it("goes to the deployments when it deploys from another page", async () => {
  stub({}, [], { "POST /api/apps/1/deployments": { status: 201, body: made({}) } });
  open("");
  await userEvent.click(await screen.findByRole("button", { name: "Yayınla" }));
  expect(nav.router.push).toHaveBeenCalledWith("/app/deployments?id=1");
});

it("explains a failure, and keeps the older one closed", async () => {
  stub({ live: "running", latest: "failed" }, [made({ id: 6, status: "failed", problem: "deploy_build", message: "Break it" }), made({ id: 5 })], {
    "GET /api/deployments/6?from=0": { status: 200, body: { deployment: made({ id: 6, status: "failed" }), log: "oh no", next: 5 } },
    "GET /api/deployments/6?from=5": { status: 200, body: { deployment: made({ id: 6, status: "failed" }), log: "", next: 5 } },
  });
  open("deployments");
  const row = await screen.findByRole("button", { name: /Break it/ });
  expect(row).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("Derleme başarısız oldu. Nedeni logda.")).toBeInTheDocument();
  await userEvent.click(row);
  expect(await screen.findByText("oh no")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Fix it/ })).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("link", { name: "Siteyi aç" })).toHaveAttribute("href", "https://example.com");
});

it("stops and starts, and says why that did not work", async () => {
  const mock = stub({ live: "running", latest: "live" }, [made({})], { "POST /api/apps/1/stop": { status: 503, body: { error: "docker_unavailable" } } });
  open("");
  await userEvent.click(await screen.findByRole("button", { name: "Durdur" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Docker çalışmıyor.");
  expect(calls(mock, "POST", "/api/apps/1/stop")).toHaveLength(1);
  stub({ live: "stopped", latest: "live" }, [made({})], { "POST /api/apps/1/stop": { status: 204 } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Durdur" })).toBeEnabled());
  await userEvent.click(screen.getByRole("button", { name: "Durdur" }));
  expect(await screen.findByRole("button", { name: "Başlat" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Siteyi aç" })).not.toBeInTheDocument();
});

it("switches to another app on the same page", async () => {
  stub({}, []);
  open("domain");
  await userEvent.click(await screen.findByRole("button", { name: "Uygulama: web" }));
  expect(await screen.findByRole("menuitem", { name: "api" })).toHaveAttribute("href", "/app/domain?id=2");
});

it("changes one card of settings and leaves the rest alone", async () => {
  const mock = stub({}, [], { "PUT /api/apps/1": { status: 204 } });
  open("");
  expect(await screen.findByLabelText("İç adres")).toHaveValue("http://web.production:3000");
  expect(screen.getByRole("link", { name: "Domaini yönet" })).toHaveAttribute("href", "/app/domain?id=1");
  const save = () => screen.getAllByRole("button", { name: "Kaydet" });
  expect(save()[0]).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Açıklama (isteğe bağlı)"), "Ana site");
  expect(save()[1]).toBeDisabled(); // the port is another card
  await userEvent.click(save()[0]);
  expect(await screen.findByText("Kaydedildi")).toBeInTheDocument();
  expect(body(mock, "PUT", "/api/apps/1")).toEqual({
    name: "web", description: "Ana site", repo: "https://github.com/ada/web", branch: "main", domain: "example.com", port: 3000,
  });
});

it("shows what is wrong with a setting next to it", async () => {
  const mock = stub({}, [], { "PUT /api/apps/1": { status: 422, body: { error: "form_invalid", fields: { port: "port_invalid" } } } });
  open("");
  const port = await screen.findByLabelText("Port");
  await userEvent.clear(port);
  await userEvent.type(port, "abc");
  await userEvent.click(screen.getAllByRole("button", { name: "Kaydet" })[1]);
  await waitFor(() => expect(port).toHaveAccessibleDescription("1 ile 65535 arasında bir sayı yaz."));
  expect(body(mock, "PUT", "/api/apps/1").port).toBe(-1);
  expect(port).toHaveValue("abc");
});

it("suggests a domain that works on this computer", async () => {
  stub({ domain: "", url: "" }, []);
  open("domain");
  expect(await screen.findByText("web.localhost")).toBeInTheDocument();
  expect(screen.getByLabelText("Domain (isteğe bağlı)")).toHaveValue("");
});

it("keeps variables hidden until someone asks", async () => {
  const mock = stub({}, [], {
    "GET /api/apps/1/variables": { status: 200, body: ["API_KEY", "MODE"] },
    "GET /api/apps/1/variables/API_KEY": { status: 200, body: { value: "gizli" } },
    "PUT /api/apps/1/variables": { status: 204 },
    "DELETE /api/apps/1/variables/API_KEY": { status: 204 },
  });
  open("variables");
  await userEvent.click(await screen.findByRole("button", { name: "API_KEY: göster" }));
  expect(await screen.findByText("gizli")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "API_KEY: gizle" }));
  expect(screen.queryByText("gizli")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "API_KEY: düzenle" }));
  const value = await screen.findByLabelText("Değer");
  expect(value).toHaveValue("gizli");
  await userEvent.type(value, "2");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(body(mock, "PUT", "/api/apps/1/variables")).toEqual({ variables: [{ name: "API_KEY", value: "gizli2" }] });

  await userEvent.click(screen.getByRole("button", { name: "API_KEY: düzenle" }));
  await userEvent.click(await screen.findByRole("button", { name: "Değişkeni sil" }));
  await userEvent.click(screen.getByRole("button", { name: "Evet, sil" }));
  await waitFor(() => expect(calls(mock, "DELETE", "/api/apps/1/variables/API_KEY")).toHaveLength(1));
});

it("adds the variables of a .env file", async () => {
  const mock = stub({}, [], { "GET /api/apps/1/variables": { status: 200, body: [] }, "PUT /api/apps/1/variables": { status: 204 } });
  open("variables");
  await userEvent.click(await screen.findByRole("button", { name: ".env yapıştır" }));
  const text = await screen.findByLabelText(".env");
  await userEvent.click(text);
  await userEvent.paste("A=1\nnonsense");
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() => expect(text).toHaveAccessibleDescription(/^2. satır anlaşılamadı/));
  expect(calls(mock, "PUT", "/api/apps/1/variables")).toHaveLength(0);
  await userEvent.clear(text);
  await userEvent.paste('A=1\nB="two words"');
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(body(mock, "PUT", "/api/apps/1/variables")).toEqual({ variables: [{ name: "A", value: "1" }, { name: "B", value: "two words" }] });
});

it("shows what the app prints", async () => {
  stub({ live: "running", latest: "live" }, [made({})], { "GET /api/apps/1/logs": { status: 200, body: { log: "listening on 3000\n" } } });
  open("logs");
  expect(await screen.findByText("listening on 3000")).toBeInTheDocument();
});

it("returns to the environment after deleting the app", async () => {
  const mock = stub({}, [], { "DELETE /api/apps/1": { status: 204 } });
  open("danger");
  await userEvent.click(await screen.findByRole("button", { name: "Uygulamayı sil" }));
  expect(calls(mock, "DELETE", "/api/apps/1")).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Evet, sil" }));
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/project?env=10"));
});

it("says when the app is gone, and when a page is not ready", async () => {
  stub({}, [], { "GET /api/apps/1": { status: 404, body: { error: "not_found" } } });
  open("");
  expect(await screen.findByText("Bulunamadı. Silinmiş olabilir.")).toBeInTheDocument();
  stub({}, []);
  open("backups");
  const page = (await screen.findByRole("heading", { level: 1, name: "Yedekler" })).closest("body")!;
  expect(within(page).getByText("Bu bölüm henüz hazır değil.")).toBeInTheDocument();
});
