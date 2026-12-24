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
  const preflight = await screen.findByRole("dialog");
  const confirmDeploy = within(preflight).getByRole("button", { name: "Yayınla" });
  await waitFor(() => expect(confirmDeploy).toBeEnabled());
  await userEvent.click(confirmDeploy);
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
  const preflight = await screen.findByRole("dialog");
  const confirmDeploy = within(preflight).getByRole("button", { name: "Yayınla" });
  await waitFor(() => expect(confirmDeploy).toBeEnabled());
  await userEvent.click(confirmDeploy);
  expect(nav.router.push).toHaveBeenCalledWith("/app/deployments?id=1");
});

it("explains a failure, and keeps the older one closed", async () => {
  stub({ live: "running", latest: "failed" }, [made({ id: 6, status: "failed", problem: "deploy_build", message: "Break it" }), made({ id: 5 })], {
    "GET /api/deployments/6?from=0": { status: 200, body: { deployment: made({ id: 6, status: "failed" }), log: "oh no", next: 5 } },
    "GET /api/deployments/6?from=5": { status: 200, body: { deployment: made({ id: 6, status: "failed" }), log: "", next: 5 } },
  });
  open("deployments");
  const row = await screen.findByRole("button", { name: /Break it/ });
  expect(row).toHaveAttribute("aria-pressed", "true");
  expect(screen.getAllByText("Derleme başarısız oldu. Nedeni logda.").length).toBeGreaterThan(0);
  expect(await screen.findByText("oh no")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Fix it/ })).toHaveAttribute("aria-pressed", "false");
  const openLink = screen.getByRole("link", { name: "Siteyi aç" });
  expect(openLink).toHaveAttribute("href", "https://example.com");
  expect(openLink).toHaveTextContent("example.com");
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
  await userEvent.click(screen.getByRole("button", { name: "Domain ekle" }));
  await userEvent.click(screen.getByRole("button", { name: "Domain oluştur" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "localhost" }));
  const field = screen.getByLabelText<HTMLInputElement>("Domain");
  const first = field.value;
  expect(first).toMatch(/^[a-f0-9]{24}\.localhost$/);
  await userEvent.click(screen.getByRole("button", { name: "Domain oluştur" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "localhost" }));
  expect(field.value).not.toBe(first);
  for (const provider of ["sslip.io", "nip.io", "traefik.me"]) {
    await userEvent.click(screen.getByRole("button", { name: "Domain oluştur" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: provider }));
    expect(field.value.endsWith(".127.0.0.1." + provider)).toBe(true);
  }
});

it.each(["sslip.io", "nip.io", "traefik.me"])("generates a random address using %s", async provider => {
  vi.stubGlobal("location", new URL("http://192.0.2.5:8000"));
  try {
    stub({ domain: "", url: "" }, []);
    open("domain");
    await userEvent.click(await screen.findByRole("button", { name: "Domain ekle" }));
    await userEvent.click(screen.getByRole("button", { name: "Domain oluştur" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: provider }));
    const host = screen.getByLabelText<HTMLInputElement>("Domain").value;
    expect(host.split(".")[0]).toMatch(/^[a-f0-9]{24}$/);
    expect(host.endsWith(".192.0.2.5." + provider)).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("switches indexing, redirects and protocol independently", async () => {
  stub({ domains: [{ host: "example.com", port: 0, http: false, redirect: false, noIndex: false, path: "", permanent: false }] }, []);
  open("domain");
  await userEvent.click(await screen.findByRole("button", { name: "Domain ekle" }));
  const indexing = screen.getByRole("switch", { name: "Arama indeksleme" });
  const redirect = screen.getByRole("switch", { name: /Ana domaine yönlendir/ });
  expect(indexing).toBeChecked();
  expect(redirect).not.toBeChecked();
  await userEvent.click(screen.getByText("Ana domaine yönlendir"));
  await userEvent.keyboard(" ");
  expect(redirect).not.toBeChecked();
  await userEvent.click(indexing);
  expect(indexing).not.toBeChecked();
  await userEvent.click(screen.getByRole("button", { name: "Protokol https" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "http" }));
  expect(screen.getByRole("button", { name: "Protokol http" })).toBeInTheDocument();
});

const defaultVarSettings = { order: "name", buildSecrets: "args", includeDefaults: false, logValues: "hide" } as const;

it("keeps variables hidden until someone asks", async () => {
  const mock = stub({}, [], {
    "GET /api/apps/1/variables-config": {
      status: 200,
      body: {
        settings: defaultVarSettings,
        variables: [
          { name: "API_KEY", position: 1, buildtime: false, runtime: true, literal: false },
          { name: "MODE", position: 2, buildtime: false, runtime: true, literal: false },
        ],
      },
    },
    "GET /api/apps/1/variables/API_KEY": { status: 200, body: { value: "gizli", buildtime: false, runtime: true, literal: false } },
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
  expect(body(mock, "PUT", "/api/apps/1/variables")).toEqual({
    variables: [{ name: "API_KEY", value: "gizli2", buildtime: false, runtime: true, literal: false }],
  });

  await userEvent.click(screen.getByRole("button", { name: "API_KEY: düzenle" }));
  await userEvent.click(await screen.findByRole("button", { name: "Değişkeni sil" }));
  await userEvent.click(screen.getByRole("button", { name: "Evet, sil" }));
  await waitFor(() => expect(calls(mock, "DELETE", "/api/apps/1/variables/API_KEY")).toHaveLength(1));
});

it("adds the variables of a .env file", async () => {
  const mock = stub({}, [], {
    "GET /api/apps/1/variables-config": { status: 200, body: { settings: defaultVarSettings, variables: [] } },
    "PUT /api/apps/1/variables": { status: 204 },
  });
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

it("updates variable settings and saves developer view", async () => {
  const mock = stub({}, [], {
    "GET /api/apps/1/variables-config": {
      status: 200,
      body: {
        settings: defaultVarSettings,
        variables: [{ name: "API_KEY", position: 1, buildtime: true, runtime: true, literal: false }],
      },
    },
    "PUT /api/apps/1/variables-config": { status: 204 },
    "GET /api/apps/1/variables-export": {
      status: 200,
      body: { variables: [{ name: "API_KEY", value: "secret", buildtime: true, runtime: true, literal: false }] },
    },
    "PUT /api/apps/1/variables-replace": { status: 204 },
  });
  open("variables");
  await userEvent.click(await screen.findByRole("switch", { name: /Surn varsayılan değişkenlerini ekle/ }));
  await waitFor(() => expect(calls(mock, "PUT", "/api/apps/1/variables-config")).toHaveLength(1));
  expect(body(mock, "PUT", "/api/apps/1/variables-config")).toEqual({ ...defaultVarSettings, includeDefaults: true });

  await userEvent.click(screen.getByRole("button", { name: "Geliştirici görünümü" }));
  const editor = await screen.findByLabelText("Ortam değişkenleri (.env)");
  expect(editor).toHaveValue("# surn: buildtime=true runtime=true literal=false\nAPI_KEY=secret");
  await userEvent.clear(editor);
  await userEvent.paste("# surn: buildtime=true runtime=false\nBUILD_TOKEN=abc");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(calls(mock, "PUT", "/api/apps/1/variables-replace")).toHaveLength(1));
  expect(body(mock, "PUT", "/api/apps/1/variables-replace")).toEqual({
    variables: [{ name: "BUILD_TOKEN", value: "abc", buildtime: true, runtime: false, literal: false }],
  });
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
  const confirm = screen.getByRole("button", { name: "Evet, sil" });
  expect(confirm).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Onaylamak için web yaz"), "web");
  await userEvent.type(screen.getByLabelText("Şifre"), "secret123");
  expect(confirm).toBeEnabled();
  await userEvent.click(confirm);
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/project?env=10"));
  expect(body(mock, "DELETE", "/api/apps/1")).toEqual({ password: "secret123" });
});

it("redirects home when the app is gone", async () => {
  stub({}, [], { "GET /api/apps/1": { status: 404, body: { error: "not_found" } } });
  open("");
  await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/"));
});

it("manages webhook settings and secret rotation", async () => {
  const initialWebhook = {
    appId: 1,
    enabled: false,
    token: "tok-abc",
    path: "/api/webhooks/deploy/tok-abc",
    branch: "",
    lastTriggeredAt: 1_790_000_100,
    lastStatus: "triggered",
    lastEvent: "push:main",
  };
  const mock = stub({}, [], {
    "GET /api/apps/1/webhook": { status: 200, body: initialWebhook },
    "PUT /api/apps/1/webhook": { status: 200, body: { ...initialWebhook, enabled: true, branch: "release" } },
    "GET /api/apps/1/webhook/secret": { status: 200, body: { secret: "sec-123" } },
    "POST /api/apps/1/webhook/rotate": {
      status: 200,
      body: { ...initialWebhook, enabled: true, branch: "release", secret: "sec-456" },
    },
  });
  open("webhooks");
  expect(await screen.findByLabelText("Webhook adresi")).toHaveValue("http://localhost:3000/api/webhooks/deploy/tok-abc");
  expect(screen.getByText("Yayın başlatıldı")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Anahtarı göster" }));
  expect(await screen.findByLabelText("İmzalama anahtarı (Secret)")).toHaveValue("sec-123");

  await userEvent.click(screen.getByRole("switch", { name: "Push ile otomatik yayın" }));
  await waitFor(() => expect(calls(mock, "PUT", "/api/apps/1/webhook")).toHaveLength(1));

  const branchInput = screen.getByLabelText("Branch filtresi");
  await userEvent.clear(branchInput);
  await userEvent.type(branchInput, "staging");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(calls(mock, "PUT", "/api/apps/1/webhook")).toHaveLength(2));
  expect(JSON.parse(String(calls(mock, "PUT", "/api/apps/1/webhook")[1][1]?.body))).toEqual({
    enabled: true,
    branch: "staging",
  });

  await userEvent.click(screen.getByRole("button", { name: "Anahtarı yenile" }));
  expect(await screen.findByLabelText("İmzalama anahtarı (Secret)")).toHaveValue("sec-456");
});

it("lists superseded versions and triggers a confirmed rollback", async () => {
  const current = made({ id: 9, status: "live", commit: "bbbbbbb1111111", message: "Latest v2" });
  const older = made({ id: 4, status: "superseded", commit: "aaaaaaa0000000", message: "Stable v1" });
  const mock = stub({ live: "running", latest: "live" }, [current, older], {
    "POST /api/apps/1/rollback": { status: 201, body: made({ id: 10, status: "queued", commit: older.commit, rollbackFrom: 4, finishedAt: 0 }) },
  });
  open("rollback");
  expect(await screen.findByText("Latest v2")).toBeInTheDocument();
  expect(screen.getByText("Stable v1")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Bu sürüme dön" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Evet, geri dön" }));

  await waitFor(() => expect(calls(mock, "POST", "/api/apps/1/rollback")).toHaveLength(1));
  expect(body(mock, "POST", "/api/apps/1/rollback")).toEqual({ deploymentId: 4 });
  expect(nav.router.push).toHaveBeenCalledWith("/app/deployments?id=1");
});

it("manages persistent storage volumes, health check, and resource limits", async () => {
  const vol = { id: 7, appId: 1, name: "data", mountPath: "/data", createdAt: 1_790_000_000 };
  const mockStorage = stub({}, [], {
    "GET /api/apps/1/volumes": { status: 200, body: [vol] },
    "POST /api/apps/1/volumes": { status: 201, body: { ...vol, id: 8, name: "uploads", mountPath: "/app/uploads" } },
  });
  nav.path = "/app/storage";
  const first = render(
    <AppFrame>
      <AppSection slug="storage" />
    </AppFrame>,
  );
  expect(await screen.findByText("/data")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Birim ekle" }));
  await userEvent.type(screen.getByLabelText("Birim adı"), "uploads");
  await userEvent.type(screen.getByLabelText("Bağlama yolu (Mount path)"), "/app/uploads");
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() => expect(calls(mockStorage, "POST", "/api/apps/1/volumes")).toHaveLength(1));
  expect(body(mockStorage, "POST", "/api/apps/1/volumes")).toEqual({ name: "uploads", mountPath: "/app/uploads" });
  first.unmount();

  const mockHealth = stub({ healthPath: "/", healthTimeout: 60 }, [], {
    "PUT /api/apps/1/health": { status: 200, body: { ...web, healthPath: "/healthz", healthTimeout: 45 } },
  });
  nav.path = "/app/health";
  const second = render(
    <AppFrame>
      <AppSection slug="health" />
    </AppFrame>,
  );
  const pathInput = await screen.findByLabelText("Sağlık kontrolü yolu");
  await userEvent.clear(pathInput);
  await userEvent.type(pathInput, "/healthz");
  const timeoutInput = screen.getByLabelText("Sağlık zaman aşımı (sn)");
  await userEvent.clear(timeoutInput);
  await userEvent.type(timeoutInput, "45");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(calls(mockHealth, "PUT", "/api/apps/1/health")).toHaveLength(1));
  expect(body(mockHealth, "PUT", "/api/apps/1/health")).toEqual({ healthPath: "/healthz", healthTimeout: 45 });
  second.unmount();

  const mockLimits = stub({ memoryMb: 0, cpus: 0, pidsLimit: 0 }, [], {
    "PUT /api/apps/1/limits": { status: 200, body: { ...web, memoryMb: 512, cpus: 0.5, pidsLimit: 256 } },
  });
  nav.path = "/app/limits";
  render(
    <AppFrame>
      <AppSection slug="limits" />
    </AppFrame>,
  );
  const memInput = await screen.findByLabelText("Bellek sınırı (MB)");
  await userEvent.clear(memInput);
  await userEvent.type(memInput, "512");
  const cpuInput = screen.getByLabelText("CPU sınırı (çekirdek)");
  await userEvent.clear(cpuInput);
  await userEvent.type(cpuInput, "0.5");
  const pidsInput = screen.getByLabelText("İşlem sınırı (PID)");
  await userEvent.clear(pidsInput);
  await userEvent.type(pidsInput, "256");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(calls(mockLimits, "PUT", "/api/apps/1/limits")).toHaveLength(1));
  expect(body(mockLimits, "PUT", "/api/apps/1/limits")).toEqual({ memoryMb: 512, cpus: 0.5, pidsLimit: 256 });
});

it("shows running app resource usage and directory files", async () => {
  stub({ live: "running" }, [], {
    "GET /api/apps/1/usage": {
      status: 200,
      body: {
        running: true,
        container: { Name: "surn-1", CPUPerc: "12.5%", MemUsage: "128 MiB / 512 MiB", MemPerc: "25%", NetIO: "1 kB / 2 kB", BlockIO: "0 B / 4 kB", PIDs: "14" },
        limits: { memoryMb: 512, cpus: 1.5, pidsLimit: 256 },
      },
    },
    "GET /api/apps/1/files?path=%2F": {
      status: 200,
      body: {
        path: "/",
        files: [
          { name: "data", kind: "dir", size: 4096 },
          { name: "app.log", kind: "file", size: 2048 },
        ],
      },
    },
    "GET /api/apps/1/files?path=%2Fdata": {
      status: 200,
      body: { path: "/data", files: [{ name: "db.sqlite", kind: "file", size: 512 }] },
    },
  });
  nav.path = "/app/usage";
  const usageRender = render(
    <AppFrame>
      <AppSection slug="usage" />
    </AppFrame>,
  );
  expect(await screen.findByText("12.5%")).toBeInTheDocument();
  expect(screen.getByText("128 MiB / 512 MiB")).toBeInTheDocument();
  expect(screen.getByText("512 MiB")).toBeInTheDocument();
  usageRender.unmount();

  nav.path = "/app/files";
  render(
    <AppFrame>
      <AppSection slug="files" />
    </AppFrame>,
  );
  expect(await screen.findByText("app.log")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "app.log dosyasını indir" })).toHaveAttribute(
    "href",
    "/api/apps/1/files/download?path=%2Fapp.log",
  );
  await userEvent.click(screen.getByRole("button", { name: "data/" }));
  expect(await screen.findByText("db.sqlite")).toBeInTheDocument();
});

it("shows A and www DNS record guidance with live verification inside DomainDialog", async () => {
  const mock = stub(
    {
      domains: [{ host: "wicorns.com", port: 8000, http: false, redirect: false, noIndex: false, path: "", permanent: false }],
    },
    [],
    {
      "GET /api/apps/1/dns/check?host=wicorns.com": {
        status: 200,
        body: {
          host: "wicorns.com",
          serverIp: "212.64.201.55",
          records: [
            { type: "A", host: "wicorns.com", target: "212.64.201.55", resolved: ["212.64.201.55"], status: "verified" },
            { type: "A", host: "www.wicorns.com", target: "212.64.201.55", resolved: ["1.2.3.4"], status: "rejected" },
          ],
        },
      },
    },
  );
  open("domain");
  await userEvent.click(await screen.findByRole("button", { name: "Domaini düzenle wicorns.com" }));
  expect(await screen.findByText("DNS Kayıtları (A ve www)")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Kontrol et" }));

  const dialog = screen.getByRole("dialog");
  expect(await within(dialog).findByText("www.wicorns.com")).toBeInTheDocument();
  expect(within(dialog).getAllByText("212.64.201.55")).toHaveLength(2);
  expect(within(dialog).getByText("Onaylandı")).toBeInTheDocument();
  expect(within(dialog).getByText("Reddedildi")).toBeInTheDocument();
  expect(screen.getAllByText("Onaylandı").length).toBeGreaterThanOrEqual(2);
  expect(calls(mock, "GET", "/api/apps/1/dns/check?host=wicorns.com").length).toBeGreaterThanOrEqual(1);
});
