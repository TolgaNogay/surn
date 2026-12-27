import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { defaultResourceCatalog } from "@/lib/catalog";
import { ResourceChooser } from "./resource-chooser";
import { GitSetup, providerFor } from "./git-setup";

afterEach(() => { vi.restoreAllMocks(); });

function open(id: string) {
  const onReady = vi.fn();
  const onClose = vi.fn();
  const item = defaultResourceCatalog.find(i => i.id === id)!;
  render(<GitSetup item={item} onClose={onClose} onReady={onReady} />);
  return { onReady, onClose };
}

it("opens GitHub App setup only after consent", async () => {
  vi.spyOn(api, "githubIntegrations").mockResolvedValue({ items: [], oauthConfigured: false });
  open("github-app");
  expect(await screen.findByText("GitHub bağlamak ister misiniz?")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Bağla" }));
  expect(await screen.findByDisplayValue("surn-deploy")).toBeVisible();
});

it.each([["gitlab", "GitLab"], ["gitea", "Gitea / Forgejo"]] as const)("connects %s and continues", async (provider, name) => {
  const connection = { provider, origin: "https://git.example.org", account: "ada" };
  vi.spyOn(api, "gitConnection").mockResolvedValue({ connection: null });
  const connect = vi.spyOn(api, "connectGit").mockResolvedValue(connection);
  const { onReady } = open(provider + "-app");
  expect(await screen.findByText(name + " bağlamak ister misiniz?")).toBeVisible();
  expect(connect).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Bağla" }));
  const origin = await screen.findByLabelText("Sunucu adresi (HTTPS)");
  await userEvent.clear(origin);
  await userEvent.type(origin, connection.origin);
  await userEvent.type(screen.getByLabelText("Erişim anahtarı (Token)"), "test");
  await userEvent.click(screen.getByRole("button", { name: "Bağla" }));
  await waitFor(() => expect(onReady).toHaveBeenCalledWith(connection));
  expect(connect).toHaveBeenCalledWith(provider, connection.origin, "test");
});

it("skips prompts for a saved connection and ignores non-repository templates", async () => {
  const connection = { provider: "gitlab" as const, origin: "https://gitlab.com", account: "ada" };
  vi.spyOn(api, "gitConnection").mockResolvedValue({ connection });
  const { onReady } = open("gitlab-app");
  await waitFor(() => expect(onReady).toHaveBeenCalledWith(connection));
  expect(providerFor("gitea")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("rechecks after an unavailable status instead of assuming no account", async () => {
  vi.spyOn(api, "gitConnection").mockRejectedValueOnce(new Error()).mockResolvedValue({ connection: null });
  const { onReady } = open("gitlab-app");
  await userEvent.click(await screen.findByRole("button", { name: "Tekrar dene" }));
  await screen.findByText("GitLab bağlamak ister misiniz?");
  await userEvent.click(screen.getByText("Bağlamadan devam et"));
  expect(onReady).toHaveBeenCalledWith(null);
});

it("cancelling a connection does not open configuration", async () => {
  vi.spyOn(api, "gitConnection").mockResolvedValue({ connection: null });
  const { onReady, onClose } = open("gitea-app");
  await userEvent.click(await screen.findByRole("button", { name: "Vazgeç" }));
  expect(onClose).toHaveBeenCalled();
  expect(onReady).not.toHaveBeenCalled();
});

it("checks GitLab from Configure even when GitHub has a saved account", async () => {
  vi.spyOn(api, "resourceCatalog").mockResolvedValue({
    items: defaultResourceCatalog.filter(item => item.id === "gitlab-app"), publicIpv4: "",
  });
  vi.spyOn(api, "sshKeys").mockResolvedValue([]);
  vi.spyOn(api, "serverNodes").mockResolvedValue([]);
  vi.spyOn(api, "githubIntegrations").mockResolvedValue({
    oauthConfigured: true,
    items: [{ id: 1, name: "Main", account: "ada", apiUrl: "https://api.github.com", appId: "",
      installationId: "", clientId: "", hasToken: true, hasWebhookSecret: false, lastCheckedAt: 1, lastStatus: "ok", createdAt: 1 }],
  });
  const check = vi.spyOn(api, "gitConnection").mockResolvedValue({ connection: null });
  render(<ResourceChooser environmentId={1} onBack={vi.fn()} onSaved={vi.fn()} />);
  await userEvent.click(await screen.findByRole("button", { name: "Yapılandır" }));
  await screen.findByText("GitLab bağlamak ister misiniz?");
  expect(check).toHaveBeenCalledWith("gitlab");
  await userEvent.click(screen.getByText("Bağlamadan devam et"));
  expect(await screen.findByLabelText("Repo adresi")).toBeVisible();
  expect(screen.queryByText("Main (@ada)")).toBeNull();
});
