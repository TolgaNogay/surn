import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { App, Deployment } from "@/lib/api";
import { stubApi } from "@/test-utils";
import { AppPage } from "./app";

const nav = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, search: "id=1" }));
vi.mock("next/navigation", () => ({ useRouter: () => nav.router, useSearchParams: () => new URLSearchParams(nav.search) }));
beforeEach(() => {
  nav.search = "id=1";
  nav.router.replace.mockClear();
});

const projects = [{ id: 1, name: "Blog", description: "", createdAt: 1, resources: 1, environments: [{ id: 10, name: "production" }] }];
const web: App = {
  id: 1, environmentId: 10, name: "web", repo: "https://github.com/ada/web", branch: "main", domain: "example.com", port: 3000,
  live: "none", latest: "", url: "https://example.com",
};
const made = (change: Partial<Deployment>): Deployment => ({
  id: 5, appId: 1, status: "live", commit: "0123456789abcdef", message: "Fix it", problem: "", createdAt: 1_790_000_000, finishedAt: 1_790_000_012, ...change,
});

function stub(app: Partial<App>, deployments: Deployment[], more: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    "GET /api/projects": { status: 200, body: projects },
    "GET /api/apps/1": { status: 200, body: { ...web, ...app } },
    "GET /api/apps/1/deployments": { status: 200, body: deployments },
    ...more,
  });
}
const called = (fetchMock: ReturnType<typeof stubApi>, method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => url === path && (init?.method ?? "GET") === method).length;

it("deploys an app for the first time and shows the log while it runs", async () => {
  stub({}, []);
  render(<AppPage />);
  expect(await screen.findByRole("heading", { level: 1, name: "web" })).toBeInTheDocument();
  expect(screen.getByText("Yayınlanmadı")).toBeInTheDocument();
  expect(screen.getByText("Henüz yayınlanmadı")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Durdur" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Siteyi aç" })).not.toBeInTheDocument();

  const running = made({ status: "building", finishedAt: 0 });
  const fetchMock = stub({ latest: "building" }, [running], {
    "POST /api/apps/1/deployments": { status: 201, body: running },
    "GET /api/deployments/5?from=0": { status: 200, body: { deployment: running, log: "==> Building\n", next: 13 } },
    "GET /api/deployments/5?from=13": { status: 200, body: { deployment: made({}), log: "==> Live\n", next: 22 } },
    "GET /api/deployments/5?from=22": { status: 200, body: { deployment: made({}), log: "", next: 22 } },
    "POST /api/deployments/5/cancel": { status: 204 },
  });
  await userEvent.click(screen.getAllByRole("button", { name: "Yayınla" })[0]);
  // The running one is open without a click.
  expect(await screen.findByText(/==> Building/)).toBeInTheDocument();
  expect(screen.getAllByText("Derleniyor").length).toBeGreaterThan(0);
  expect(await screen.findByText(/==> Building\s+==> Live/, undefined, { timeout: 3000 })).toBeInTheDocument();
  await waitFor(() => expect(called(fetchMock, "GET", "/api/deployments/5?from=22")).toBe(1));
  expect(screen.getAllByText(/==> Building/)).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
  expect(called(fetchMock, "POST", "/api/deployments/5/cancel")).toBe(1);
});

it("explains a failure, and keeps the older one closed", async () => {
  stub({ live: "running", latest: "failed" }, [made({ id: 6, status: "failed", problem: "deploy_build", message: "Break it" }), made({ id: 5 })], {
    "GET /api/deployments/6?from=0": { status: 200, body: { deployment: made({ id: 6, status: "failed" }), log: "oh no", next: 5 } },
    "GET /api/deployments/6?from=5": { status: 200, body: { deployment: made({ id: 6, status: "failed" }), log: "", next: 5 } },
  });
  render(<AppPage />);
  const row = await screen.findByRole("button", { name: /Break it/ });
  expect(row).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("Derleme başarısız oldu. Nedeni logda.")).toBeInTheDocument();
  await userEvent.click(row);
  expect(await screen.findByText("oh no")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Fix it/ })).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("link", { name: "Siteyi aç" })).toHaveAttribute("href", "https://example.com");
});

it("stops and starts, and says why that did not work", async () => {
  const fetchMock = stub({ live: "running", latest: "live" }, [made({})], { "POST /api/apps/1/stop": { status: 503, body: { error: "docker_unavailable" } } });
  render(<AppPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Durdur" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Docker çalışmıyor.");
  expect(called(fetchMock, "POST", "/api/apps/1/stop")).toBe(1);
  stub({ live: "stopped", latest: "live" }, [made({})], { "POST /api/apps/1/stop": { status: 204 } });
  await userEvent.click(screen.getByRole("button", { name: "Durdur" }));
  expect(await screen.findByRole("button", { name: "Başlat" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Siteyi aç" })).not.toBeInTheDocument();
});

it("shows what the app prints", async () => {
  stub({ live: "running", latest: "live" }, [made({})], { "GET /api/apps/1/logs": { status: 200, body: { log: "listening on 3000\n" } } });
  render(<AppPage />);
  await userEvent.click(await screen.findByRole("tab", { name: "Loglar" }));
  expect(await screen.findByText("listening on 3000")).toBeInTheDocument();
});

it("suggests a domain that works on this computer", async () => {
  stub({ domain: "", url: "" }, []);
  render(<AppPage />);
  expect(await screen.findByText("web.localhost")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Domain ekle" }));
  expect(within(await screen.findByRole("dialog")).getByLabelText("Domain (isteğe bağlı)")).toBeInTheDocument();
});

it("returns to the environment after deleting the app", async () => {
  stub({}, [], { "DELETE /api/apps/1": { status: 204 } });
  render(<AppPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Uygulama ayarları" }));
  await userEvent.click(await screen.findByRole("button", { name: "Uygulamayı sil" }));
  await userEvent.click(screen.getByRole("button", { name: "Evet, sil" }));
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/project?env=10"));
});

it("says when the app is gone", async () => {
  stub({}, [], { "GET /api/apps/1": { status: 404, body: { error: "not_found" } } });
  render(<AppPage />);
  expect(await screen.findByText("Bulunamadı. Silinmiş olabilir.")).toBeInTheDocument();
});
