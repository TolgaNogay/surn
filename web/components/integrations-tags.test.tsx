import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { GitHubIntegrationsPage } from "@/components/integrations-github";
import { StorageIntegrationsPage } from "@/components/integrations-storage";
import { TagsPage } from "@/components/tags-page";
import { api } from "@/lib/api";

describe("GitHubIntegrationsPage", () => {
  it("lists connections, tests one, and browses repositories", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "githubIntegrations").mockResolvedValue({
      oauthConfigured: true,
      items: [
        {
          id: 1,
          name: "Main GitHub",
          account: "tolganogay",
          apiUrl: "https://api.github.com",
          appId: "",
          installationId: "",
          clientId: "",
          hasToken: true,
          hasWebhookSecret: false,
          lastCheckedAt: 1700000000,
          lastStatus: "ok",
          createdAt: 1700000000,
        },
      ],
    });
    const testSpy = vi.spyOn(api, "testGitHubIntegration").mockResolvedValue({ ok: true, account: "tolganogay", status: "ok" });
    const reposSpy = vi.spyOn(api, "githubIntegrationRepos").mockResolvedValue([
      {
        id: 10,
        fullName: "tolganogay/surn",
        private: true,
        defaultBranch: "main",
        cloneUrl: "https://github.com/tolganogay/surn.git",
        sshUrl: "git@github.com:tolganogay/surn.git",
      },
    ]);

    render(<GitHubIntegrationsPage />);
    expect(await screen.findByText("Main GitHub")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Bağlantıyı test et/i }));
    await waitFor(() => expect(testSpy).toHaveBeenCalledWith(1));

    await user.click(screen.getByRole("button", { name: /Repoları gör/i }));
    await waitFor(() => expect(reposSpy).toHaveBeenCalledWith(1));
    expect(await screen.findByText("tolganogay/surn")).toBeInTheDocument();
  });
});

describe("StorageIntegrationsPage", () => {
  it("lists storage targets and validates connection", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "storageIntegrations").mockResolvedValue([
      {
        id: 2,
        name: "Cloudflare R2",
        provider: "r2",
        endpoint: "https://r2.example.com",
        region: "auto",
        bucket: "surn-backups",
        prefix: "",
        accessKey: "AKIA123",
        hasSecret: true,
        forcePathStyle: true,
        validated: false,
        validatedAt: 0,
        createdAt: 1700000000,
      },
    ]);
    const valSpy = vi.spyOn(api, "validateStorageIntegration").mockResolvedValue({
      id: 2,
      name: "Cloudflare R2",
      provider: "r2",
      endpoint: "https://r2.example.com",
      region: "auto",
      bucket: "surn-backups",
      prefix: "",
      accessKey: "AKIA123",
      hasSecret: true,
      forcePathStyle: true,
      validated: true,
      validatedAt: 1700000100,
      createdAt: 1700000000,
    });

    render(<StorageIntegrationsPage />);
    expect((await screen.findAllByText("Cloudflare R2")).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: /Doğrula/i }));
    await waitFor(() => expect(valSpy).toHaveBeenCalledWith(2));
  });
});

describe("TagsPage", () => {
  it("lists tags, assigns resources, and saves", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "tagsOverview").mockResolvedValue({
      tags: [
        {
          id: 3,
          name: "production",
          color: "emerald",
          createdAt: 1700000000,
          resources: [{ resourceType: "project", resourceId: 1 }],
        },
      ],
      projects: [{ id: 1, name: "Core" }],
      apps: [{ id: 2, name: "Core / api" }],
      servers: [],
    });
    const assignSpy = vi.spyOn(api, "setTagResources").mockResolvedValue(undefined);

    render(<TagsPage />);
    expect(await screen.findByText("production")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Kaynak ata/i }));
    await user.click(screen.getByLabelText("Core / api"));
    await user.click(screen.getByRole("button", { name: /^Kaydet$/i }));

    await waitFor(() =>
      expect(assignSpy).toHaveBeenCalledWith(3, [
        { resourceType: "project", resourceId: 1 },
        { resourceType: "app", resourceId: 2 },
      ]),
    );
  });
});
