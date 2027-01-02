import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { Overview } from "./overview";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/two-factor-reminder", () => ({ TwoFactorReminder: () => null }));

const project = { id: 1, name: "Blog", description: "Yazılar", createdAt: 1, resources: 3, environments: [{ id: 10, name: "production" }, { id: 11, name: "staging" }] };
const recent = {
  id: 7, appId: 4, status: "failed", commit: "", message: "", problem: "deploy_build", createdAt: Math.floor(Date.now() / 1000) - 7300, finishedAt: 1,
  app: "web", project: "Blog", environment: "staging",
};
const replies = {
  "GET /api/projects": { status: 200, body: [project] },
  "GET /api/server": { status: 200, body: { docker: true } },
  "GET /api/deployments": { status: 200, body: [recent] },
};

it("shows projects, the server and recent deployments", async () => {
  stubApi(replies);
  render(<Overview />);
  const row = (await screen.findByRole("link", { name: "Blog" })).closest("tr")!;
  expect(row).toHaveTextContent("2 ortam");
  expect(row).toHaveTextContent("3 kaynak");
  expect(row).toHaveTextContent("Yazılar");
  expect(within(row).getByRole("link", { name: "Blog: yeni kaynak" })).toHaveAttribute("href", "/project?env=10&new=1");
  expect(await screen.findByText("Hazır")).toBeInTheDocument();
  const link = await screen.findByRole("link", { name: /^web/ });
  expect(link).toHaveAttribute("href", "/app/deployments?id=4");
  expect(link).toHaveTextContent("BaşarısızBlog / staging2 saat önce");
  await userEvent.click(within(row).getByRole("button", { name: "Blog: ayarlar" }));
  expect(await screen.findByLabelText("Proje adı")).toHaveValue("Blog");
});

it("refreshes recent deployments when a deployment changes", async () => {
  const repliesWithRecent = { ...replies };
  stubApi(repliesWithRecent);
  render(<Overview />);
  expect(await screen.findByRole("link", { name: /^web/ })).toBeInTheDocument();
  repliesWithRecent["GET /api/deployments"] = { status: 200, body: [{ ...recent, id: 8, app: "api" }] };
  window.dispatchEvent(new Event("surn:deployment-changed"));
  expect(await screen.findByRole("link", { name: /^api/ })).toBeInTheDocument();
});

it("says when Docker is off and nothing was deployed", async () => {
  stubApi({ ...replies, "GET /api/server": { status: 200, body: { docker: false } }, "GET /api/deployments": { status: 200, body: [] } });
  render(<Overview />);
  expect(await screen.findByText("Docker kapalı")).toBeInTheDocument();
  expect(await screen.findByText("Henüz yayın yok.")).toBeInTheDocument();
});

it("shows projects with custom icons when uploaded", async () => {
  stubApi({
    ...replies,
    "GET /api/projects": { status: 200, body: [{ ...project, icon: "abc123" }] },
  });
  render(<Overview />);
  const img = await screen.findByRole("img", { name: "Blog" });
  expect(img).toHaveAttribute("src", "/api/projects/1/icon?v=abc123");
});

it("starts with an invitation when there is no project", async () => {
  stubApi({ ...replies, "GET /api/projects": { status: 200, body: [] } });
  render(<Overview />);
  expect(await screen.findByRole("link", { name: "Projelere Git" })).toHaveAttribute("href", "/projects");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
