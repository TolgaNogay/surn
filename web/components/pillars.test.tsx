import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { AdvancedSettings } from "./advanced-settings";
import { AuthSettings } from "./auth-settings";
import { BackupSettings } from "./backup-settings";
import { EmailSettings } from "./email-settings";
import { GeneralSettings } from "./general-settings";
import { SecurityPanels } from "./security-panels";
import { ServerSettings } from "./server-settings";
import { GlobalVariablesPage, ProjectVariablesPage } from "./shared-variables";
import { SSHKeysPage } from "./ssh-keys";
import { ScanningSettings } from "./scanning-settings";
import { UpdateSettings } from "./update-settings";

it("manages global and project shared variables", async () => {
  const mock = stubApi({
    "GET /api/variables/global": {
      status: 200,
      body: [{ name: "LOG_LEVEL", buildtime: false, runtime: true, literal: false, createdAt: 1, updatedAt: 2 }],
    },
    "PUT /api/variables/global": {
      status: 200,
      body: [
        { name: "LOG_LEVEL", buildtime: false, runtime: true, literal: false, createdAt: 1, updatedAt: 2 },
        { name: "SENTRY_DSN", buildtime: false, runtime: true, literal: false, createdAt: 3, updatedAt: 3 },
      ],
    },
    "GET /api/projects": {
      status: 200,
      body: [
        { id: 1, name: "Blog", description: "", createdAt: 1, resources: 1, environments: [] },
        { id: 2, name: "API", description: "", createdAt: 2, resources: 0, environments: [] },
      ],
    },
    "GET /api/projects/1/variables": { status: 200, body: [] },
    "GET /api/projects/2/variables": {
      status: 200,
      body: [{ name: "PORT_BASE", buildtime: false, runtime: true, literal: false, createdAt: 1, updatedAt: 1 }],
    },
  });

  const g = render(<GlobalVariablesPage />);
  expect(await screen.findByText("LOG_LEVEL")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Değişken ekle" }));
  await userEvent.type(screen.getByLabelText("Ad"), "SENTRY_DSN");
  await userEvent.type(screen.getByLabelText("Değer"), "https://sentry.invalid/1");
  await userEvent.click(screen.getByRole("button", { name: "Ekle" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/variables/global" && init?.method === "PUT")).toHaveLength(1),
  );
  const putCall = mock.mock.calls.find(([u, init]) => u === "/api/variables/global" && init?.method === "PUT");
  expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({
    variables: [{ name: "SENTRY_DSN", value: "https://sentry.invalid/1", buildtime: false, runtime: true, literal: false }],
  });
  g.unmount();

  render(<ProjectVariablesPage />);
  expect(await screen.findByText("Blog projesindeki tüm uygulamalarda ortak kullanılır; uygulama düzeyinde ezilebilir.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Proje Blog" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "API" }));
  expect(await screen.findByText("PORT_BASE")).toBeInTheDocument();
  expect(mock).toHaveBeenCalled();
});

it("creates SSH deploy keys", async () => {
  const key = {
    id: 1,
    name: "github-deploy",
    publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAItest surn",
    fingerprint: "SHA256:test",
    createdAt: 1_790_000_000,
  };
  const mock = stubApi({
    "GET /api/ssh-keys": { status: 200, body: [] },
    "POST /api/ssh-keys": { status: 201, body: key },
  });
  render(<SSHKeysPage />);
  expect(await screen.findByText("Henüz SSH anahtarı yok.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "SSH anahtarı ekle" }));
  await userEvent.type(screen.getByLabelText("Proje adı"), "github-deploy");
  await userEvent.click(screen.getByRole("button", { name: "Oluştur" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/ssh-keys" && init?.method === "POST")).toHaveLength(1),
  );
});

it("renders active sessions, revokes sessions, and displays audit logs", async () => {
  const mock = stubApi({
    "GET /api/sessions": {
      status: 200,
      body: [
        { id: "sess-1", ip: "127.0.0.1", userAgent: "Chrome", createdAt: 1_790_000_000, lastSeenAt: 1_790_000_100, current: true },
        { id: "sess-2", ip: "10.0.0.2", userAgent: "Safari", createdAt: 1_790_000_000, lastSeenAt: 1_790_000_050, current: false },
      ],
    },
    "DELETE /api/sessions/sess-2": { status: 204 },
    "POST /api/sessions/revoke-others": { status: 204 },
    "GET /api/audit": {
      status: 200,
      body: [{ id: 1, action: "app.delete", target: "web", detail: "", ip: "127.0.0.1", createdAt: 1_790_000_200 }],
    },
  });

  render(<SecurityPanels />);
  expect(await screen.findByText("Bu cihaz")).toBeInTheDocument();
  expect(screen.getByText("app.delete")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Sonlandır" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/sessions/sess-2" && init?.method === "DELETE")).toHaveLength(1),
  );

  await userEvent.click(screen.getByRole("button", { name: "Diğer tüm oturumları kapat" }));
  await userEvent.type(screen.getByLabelText("Şifre"), "secret123");
  const submitBtns = screen.getAllByRole("button", { name: "Diğer tüm oturumları kapat" });
  await userEvent.click(submitBtns[submitBtns.length - 1]);
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/sessions/revoke-others" && init?.method === "POST")).toHaveLength(1),
  );
});

it("manages general settings, masked network addresses, and IP detection", async () => {
  const initial = {
    panelUrl: "https://panel.example.com",
    name: "Surn",
    timezone: "UTC",
    publicIpv4: "198.51.100.10",
    publicIpv6: "",
    updatedAt: 1,
  };
  const updated = {
    ...initial,
    name: "Acme Surn",
    timezone: "Europe/Istanbul",
    updatedAt: 2,
  };
  const detected = {
    ...updated,
    publicIpv4: "203.0.113.42",
    publicIpv6: "2001:db8::42",
    updatedAt: 3,
  };

  let current = { ...initial };
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "PUT /api/settings/general") {
      current = { ...current, ...JSON.parse(String(init?.body)), updatedAt: current.updatedAt + 1 };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "POST /api/settings/general/detect") {
      current = { ...current, ...detected, updatedAt: current.updatedAt + 1 };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "GET /api/settings/general") {
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<GeneralSettings />);
  const urlInput = await screen.findByLabelText("Adres (URL)");
  expect(urlInput).toHaveValue("https://panel.example.com");

  const ipv4Input = screen.getByLabelText("Genel IPv4 adresi");
  expect(ipv4Input).toHaveAttribute("type", "password");
  await userEvent.click(screen.getByRole("button", { name: "Genel IPv4 adresi: göster" }));
  expect(ipv4Input).toHaveAttribute("type", "text");

  const nameInput = screen.getByLabelText("Ad");
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "Acme Surn");

  await userEvent.click(screen.getByRole("button", { name: "Sunucu saat dilimi UTC" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Europe/Istanbul" }));

  const saveBtns = screen.getAllByRole("button", { name: "Kaydet" });
  await userEvent.click(saveBtns[0]);
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/general" && init?.method === "PUT")).toHaveLength(1),
  );
  const putCall = mock.mock.calls.find(([u, init]) => u === "/api/settings/general" && init?.method === "PUT");
  expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({
    panelUrl: "https://panel.example.com",
    name: "Acme Surn",
    timezone: "Europe/Istanbul",
    publicIpv4: "198.51.100.10",
    publicIpv6: "",
  });
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");

  await userEvent.click(screen.getByRole("button", { name: "Algıla" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/general/detect" && init?.method === "POST")).toHaveLength(1),
  );
  await waitFor(() => expect(screen.getByLabelText("Genel IPv4 adresi")).toHaveValue("203.0.113.42"));
  expect(screen.getByLabelText("Genel IPv6 adresi")).toHaveValue("2001:db8::42");
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");
});

it("manages advanced settings cards and policy selections", async () => {
  let current = {
    registration: "disabled",
    oauthPasswordRegistration: "allow",
    destructiveConfirmation: "two_step",
    passkeys: "enabled",
    apiAccess: "disabled",
    mcpServer: "disabled",
    allowedIps: "",
    dnsValidation: "enabled",
    customDnsServers: "",
    allowedInternalTargets: "",
    localhostTargets: "blocked",
    navigation: "spa",
    anonymousTelemetry: "enabled",
    sponsorshipReminders: "enabled",
    imageStorage: "local",
    imageCdnUrl: "",
    downloadMethod: "stream",
    updatedAt: 1,
  };
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "PUT /api/settings/advanced") {
      current = { ...current, ...JSON.parse(String(init?.body)), updatedAt: current.updatedAt + 1 };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "GET /api/settings/advanced") {
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "GET /api/settings/general") {
      return new Response(
        JSON.stringify({ panelUrl: "", name: "Surn", timezone: "UTC", publicIpv4: "212.64.201.55", publicIpv6: "", updatedAt: 1 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<AdvancedSettings />);
  expect(await screen.findByRole("heading", { level: 2, name: "Erişim ve API" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "Ağ" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "Arayüz ve telemetri" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "Depolama" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Kayıt Kayıt devre dışı" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Kayıt açık" }));
  await userEvent.click(screen.getByRole("button", { name: "API erişimi Devre dışı" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Etkin" }));
  expect(screen.getByText("API erişimi tüm kaynaklara açık")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "MCP sunucusu Devre dışı" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Etkin" }));
  expect(screen.getByText("http://212.64.201.55:8000/mcp")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Anahtarlar → API anahtarları" })).toHaveAttribute("href", "/keys/api");

  await userEvent.type(screen.getByLabelText("İzin verilen IP adresleri"), "192.168.1.100, 10.0.0.0/8");
  expect(screen.queryByText("API erişimi tüm kaynaklara açık")).not.toBeInTheDocument();

  const saveBtns = screen.getAllByRole("button", { name: "Kaydet" });
  await userEvent.click(saveBtns[0]);
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/advanced" && init?.method === "PUT")).toHaveLength(1),
  );
  const putCall = mock.mock.calls.find(([u, init]) => u === "/api/settings/advanced" && init?.method === "PUT");
  expect(JSON.parse(String(putCall?.[1]?.body))).toMatchObject({
    registration: "enabled",
    allowedIps: "192.168.1.100, 10.0.0.0/8",
  });
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");
});

it("manages update settings, cron schedules, and version checks", async () => {
  let current = {
    channel: "stable",
    checkFrequency: "0 * * * *",
    dockerRegistry: "dockerhub",
    automaticUpdates: "enabled",
    updateFrequency: "18 0 * * *",
    lastCheckedAt: 0,
    latestVersion: "0.1.0",
    currentVersion: "0.1.0",
    upToDate: true,
    updatedAt: 1,
  };
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "PUT /api/settings/updates") {
      current = { ...current, ...JSON.parse(String(init?.body)), updatedAt: current.updatedAt + 1 };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "POST /api/settings/updates/check") {
      current = {
        ...current,
        latestVersion: "0.2.0-nightly",
        upToDate: false,
        lastCheckedAt: 1_790_000_000,
        updatedAt: current.updatedAt + 1,
      };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "GET /api/settings/updates") {
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<UpdateSettings />);
  expect(await screen.findByText("Surn güncel.")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Kanal Kararlı (Stable)" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Gecelik (Nightly)" }));

  const freqInput = screen.getByLabelText("Kontrol sıklığı");
  await userEvent.clear(freqInput);
  await userEvent.type(freqInput, "*/30 * * * *");

  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/updates" && init?.method === "PUT")).toHaveLength(1),
  );
  const putCall = mock.mock.calls.find(([u, init]) => u === "/api/settings/updates" && init?.method === "PUT");
  expect(JSON.parse(String(putCall?.[1]?.body))).toMatchObject({
    channel: "nightly",
    checkFrequency: "*/30 * * * *",
  });
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");

  await userEvent.click(screen.getByRole("button", { name: "Şimdi kontrol et" }));
  expect(await screen.findByText("Yeni sürüm mevcut: 0.2.0-nightly")).toBeInTheDocument();
});

it("manages image scanning rules and policy options", async () => {
  let current = { blockDeploys: "off", onError: "deploy", countMedium: "no", updatedAt: 1 };
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "PUT /api/settings/scanning") {
      current = { ...current, ...JSON.parse(String(init?.body)), updatedAt: current.updatedAt + 1 };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "GET /api/settings/scanning") {
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<ScanningSettings />);
  expect(await screen.findByRole("heading", { level: 2, name: "Kurallar" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Yayınları engelle Kapalı" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: /Katı/ }));
  await userEvent.click(screen.getByRole("button", { name: "Tarama çalıştırılamazsa Yine de yayınla" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Yayını engelle" }));
  await userEvent.click(screen.getByRole("button", { name: "Orta seviye sorunları say Hayır" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Evet" }));

  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/scanning" && init?.method === "PUT")).toHaveLength(1),
  );
  const putCall = mock.mock.calls.find(([u, init]) => u === "/api/settings/scanning" && init?.method === "PUT");
  expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({
    blockDeploys: "strict",
    onError: "block",
    countMedium: "yes",
  });
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");
});

it("manages authentication registration toggle and OAuth providers", async () => {
  const providers = [
    {
      provider: "oidc",
      enabled: false,
      clientId: "",
      hasSecret: false,
      extraUrl: "",
      scopes: "openid email profile",
      clockSkew: 60,
      buttonLabel: "",
      allowCreate: true,
      usePkce: true,
      requireVerified: true,
      autoJoin: false,
      updatedAt: 0,
    },
    {
      provider: "github",
      enabled: false,
      clientId: "",
      hasSecret: false,
      extraUrl: "",
      scopes: "",
      clockSkew: 60,
      buttonLabel: "",
      allowCreate: true,
      usePkce: true,
      requireVerified: true,
      autoJoin: false,
      updatedAt: 0,
    },
  ];
  let disablePasswordOnOAuth = false;
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "GET /api/settings/authentication") {
      return new Response(JSON.stringify({ disablePasswordOnOAuth, updatedAt: 1, providers }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (key === "GET /api/settings/general") {
      return new Response(
        JSON.stringify({ panelUrl: "", name: "Surn", timezone: "UTC", publicIpv4: "212.64.201.55", publicIpv6: "", updatedAt: 1 }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (key === "PUT /api/settings/authentication") {
      disablePasswordOnOAuth = Boolean(JSON.parse(String(init?.body)).disablePasswordOnOAuth);
      return new Response(JSON.stringify({ disablePasswordOnOAuth, updatedAt: 2 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (key === "PUT /api/settings/authentication/github") {
      const body = JSON.parse(String(init?.body));
      providers[1] = { ...providers[1], ...body, hasSecret: true, updatedAt: 3 };
      return new Response(JSON.stringify(providers[1]), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<AuthSettings />);
  expect(await screen.findByRole("heading", { level: 2, name: "OpenID Connect" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 2, name: "GitHub" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("checkbox", { name: "OAuth etkinleştirildiğinde şifreli kaydı devre dışı bırak" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/authentication" && init?.method === "PUT")).toHaveLength(1),
  );

  const ghCard = document.getElementById("github")!;
  await userEvent.type(ghCard.querySelector('input[name="github-clientId"]')!, "gh-id-1");
  await userEvent.type(ghCard.querySelector('input[name="github-clientSecret"]')!, "gh-secret-1");
  await userEvent.click(ghCard.querySelector('button[type="button"]:not([aria-label])')!);
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/authentication/github" && init?.method === "PUT")).toHaveLength(1),
  );
  const putCall = mock.mock.calls.find(([u, init]) => u === "/api/settings/authentication/github" && init?.method === "PUT");
  expect(JSON.parse(String(putCall?.[1]?.body))).toMatchObject({
    enabled: true,
    clientId: "gh-id-1",
    clientSecret: "gh-secret-1",
  });
});

it("manages transactional email delivery modes, SMTP profiles, and test emails", async () => {
  let current = {
    deliveryMode: "none",
    fromName: "Surn",
    fromAddress: "",
    notifFromName: "",
    notifFromAddress: "",
    hasResendKey: false,
    activeSmtpId: 1,
    servers: [
      { id: 1, name: "Default", host: "", port: 587, encryption: "starttls", username: "", hasPassword: false, timeoutSec: 30, ehloDomain: "", updatedAt: 0 },
    ],
    updatedAt: 1,
  };
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "GET /api/settings/email") {
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "PUT /api/settings/email") {
      const body = JSON.parse(String(init?.body));
      current = {
        ...current,
        deliveryMode: body.deliveryMode,
        fromName: body.fromName,
        fromAddress: body.fromAddress,
        hasResendKey: current.hasResendKey || Boolean(body.resendApiKey),
        updatedAt: current.updatedAt + 1,
      };
      return new Response(JSON.stringify(current), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "POST /api/settings/email/test") {
      return new Response(null, { status: 204 });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<EmailSettings />);
  expect(
    await screen.findByText("Surn şu anda e-posta göndermiyor. Kurmak için başlıktaki alandan bir sağlayıcı seç."),
  ).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "E-posta gönderimi Yok" }));
  await userEvent.click(await screen.findByRole("menuitemradio", { name: "Resend" }));

  await userEvent.type(screen.getByLabelText("Resend API anahtarı"), "re_test_123");
  await userEvent.type(screen.getByLabelText("Gönderen adresi"), "noreply@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/email" && init?.method === "PUT")).toHaveLength(1),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");

  await userEvent.click(screen.getByRole("button", { name: "Test gönder" }));
  await userEvent.type(await screen.findByLabelText("Alıcı e-posta (boş bırakılırsa hesap e-postası)"), "ops@example.com");
  const testBtns = screen.getAllByRole("button", { name: "Test gönder" });
  await userEvent.click(testBtns[testBtns.length - 1]);
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/email/test" && init?.method === "POST")).toHaveLength(1),
  );
  expect(await screen.findByText("Test e-postası gönderildi.")).toBeInTheDocument();
});

it("manages database backup schedule, S3 validation, retention, and executions", async () => {
  let state = {
    instanceName: "surn-db",
    description: "Surn SQLite database",
    instanceUuid: "abc123uuid",
    user: "surn",
    enabled: true,
    frequency: "0 0 * * *",
    timezone: "UTC",
    timeoutSec: 3600,
    missingAlertAfterSec: 0,
    s3: {
      enabled: false,
      endpoint: "",
      region: "us-east-1",
      bucket: "",
      prefix: "",
      accessKey: "",
      hasSecretKey: false,
      forcePathStyle: true,
      validated: false,
      validatedAt: 0,
    },
    localRetention: { backupsToKeep: 0, daysToKeep: 0, maxStorageGb: 0 },
    s3Retention: { backupsToKeep: 0, daysToKeep: 0, maxStorageGb: 0 },
    backupBeforeUpdate: true,
    updatedAt: 1,
    now: 1797807360,
    executions: [] as Array<{
      id: number;
      status: string;
      databaseName: string;
      archive: string;
      sizeBytes: number;
      durationMs: number;
      localAvailable: boolean;
      s3Available: boolean;
      errorMessage: string;
      startedAt: number;
      finishedAt: number;
    }>,
    totalExecutions: 0,
  };

  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key.startsWith("GET /api/settings/backup?")) {
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "PUT /api/settings/backup") {
      const body = JSON.parse(String(init?.body));
      state = {
        ...state,
        enabled: body.enabled ?? state.enabled,
        frequency: body.frequency,
        timezone: body.timezone,
        timeoutSec: body.timeoutSec,
        missingAlertAfterSec: body.missingAlertAfterSec,
        localRetention: body.localRetention,
        s3Retention: body.s3Retention,
        backupBeforeUpdate: body.backupBeforeUpdate,
      };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "PUT /api/settings/backup/s3") {
      const body = JSON.parse(String(init?.body));
      state = {
        ...state,
        s3: {
          ...state.s3,
          endpoint: body.endpoint,
          region: body.region,
          bucket: body.bucket,
          prefix: body.prefix,
          accessKey: body.accessKey,
          hasSecretKey: true,
          forcePathStyle: body.forcePathStyle,
        },
      };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "POST /api/settings/backup/s3/validate") {
      state = {
        ...state,
        s3: { ...state.s3, validated: true, enabled: true, validatedAt: 2 },
      };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "POST /api/settings/backup/run") {
      const item = {
        id: 1,
        status: "success",
        databaseName: "surn",
        archive: "surn-db-20261221-015500-abcd.db",
        sizeBytes: 7340032,
        durationMs: 4200,
        localAvailable: true,
        s3Available: true,
        errorMessage: "",
        startedAt: 1797807300,
        finishedAt: 1797807304,
      };
      state = { ...state, executions: [item], totalExecutions: 1 };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key.startsWith("DELETE /api/settings/backup/executions/1")) {
      state = {
        ...state,
        executions: state.executions.map((e) => ({ ...e, status: "deleted", localAvailable: false, s3Available: false })),
      };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key.startsWith("POST /api/settings/backup/executions/clean-deleted")) {
      state = { ...state, executions: [], totalExecutions: 0 };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<BackupSettings />);
  expect(await screen.findByDisplayValue("abc123uuid")).toBeInTheDocument();
  expect(screen.getByText("Doğrulanmış S3 depolama yok")).toBeInTheDocument();

  // Save schedule update
  const freq = screen.getByLabelText("Sıklık (Cron)");
  await userEvent.clear(freq);
  await userEvent.type(freq, "0 */6 * * *");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(mock.mock.calls.filter(([u, init]) => u === "/api/settings/backup" && init?.method === "PUT")).toHaveLength(1),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");

  // Open S3 Storage modal and save + validate
  await userEvent.click(screen.getByRole("button", { name: "S3 Depolamayı Aç" }));
  await userEvent.type(await screen.findByLabelText("Uç nokta URL'si"), "https://s3.example.com");
  await userEvent.type(screen.getByLabelText("Bucket"), "surn-backups");
  await userEvent.type(screen.getByLabelText("Erişim anahtarı"), "AKIA_TEST");
  await userEvent.type(screen.getByLabelText("Gizli anahtar"), "s3-secret-1");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet ve doğrula" }));
  expect(await screen.findByText("Doğrulandı")).toBeInTheDocument();

  // Run backup now and verify execution row + delete + clean deleted
  await userEvent.click(screen.getByRole("button", { name: "Şimdi yedekle" }));
  expect(await screen.findByText("surn-db-20261221-015500-abcd.db")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Yedeği sil" }));
  expect(await screen.findAllByText("Silindi")).not.toHaveLength(0);

  await userEvent.click(screen.getByRole("button", { name: "Silinenleri temizle" }));
  expect(await screen.findByText("Henüz yedekleme yürütmesi yok.")).toBeInTheDocument();
});

it("manages server overview, connection settings, address reveal, and details fetch", async () => {
  let state = {
    name: "localhost",
    description: "This is the server where Surn is running on.",
    hasAddress: true,
    sshUser: "root",
    sshPort: 22,
    timeoutSec: 10,
    timezone: "UTC",
    wildcardDomain: "",
    reachable: true,
    lastValidatedAt: 1,
    updatedAt: 1,
  };
  const mock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    if (key === "GET /api/servers") {
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "GET /api/servers/address") {
      return new Response(JSON.stringify({ address: "37.155.19.121" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (key === "POST /api/servers/details") {
      return new Response(
        JSON.stringify({
          ...state,
          details: {
            hostname: "surn-node-1",
            os: "linux",
            arch: "amd64",
            cpus: 4,
            dockerReady: true,
            memoryUsedBytes: 2147483648,
            memoryTotalBytes: 8589934592,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (key === "PUT /api/servers") {
      const body = JSON.parse(String(init?.body));
      state = {
        ...state,
        name: body.name,
        description: body.description,
        sshUser: body.sshUser,
        sshPort: body.sshPort,
        timeoutSec: body.timeoutSec,
        timezone: body.timezone,
        wildcardDomain: body.wildcardDomain,
      };
      return new Response(JSON.stringify(state), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    throw new TypeError(`Unexpected ${key}`);
  });
  vi.stubGlobal("fetch", mock);

  render(<ServerSettings />);
  expect(await screen.findByText("localhost")).toBeInTheDocument();
  expect(screen.getByText("Sunucuya erişilebiliyor, doğrulandı ve kaynak barındırmaya hazır.")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Sunucu bilgilerini getir" }));
  expect(await screen.findByText("linux / amd64")).toBeInTheDocument();
  expect(screen.getByText("4 vCPU (surn-node-1)")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "IP adresi veya domain: göster" }));
  expect(await screen.findByDisplayValue("37.155.19.121")).toBeInTheDocument();

  const nameInput = screen.getByLabelText("Ad");
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "prod-eu");
  await userEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(mock.mock.calls.filter(([u, init]) => u === "/api/servers" && init?.method === "PUT")).toHaveLength(1));
  expect(await screen.findByRole("status")).toHaveTextContent("Kaydedildi");
});
