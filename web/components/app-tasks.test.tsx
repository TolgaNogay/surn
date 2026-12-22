import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { AppTasks } from "./app-tasks";
import { api, type AppTask } from "@/lib/api";
import { stubApi } from "@/test-utils";

vi.mock("@/components/app", () => ({ useApp: () => ({ app: { id: 1, live: "running" } }) }));
const task: AppTask = { id: 2, appId: 1, name: "Cleanup", command: "echo hello", cron: "0 * * * *", timezone: "UTC", timeoutSec: 300, enabled: true };

it("creates a task with cron, timeout and timezone", async () => {
  stubApi({ "GET /api/apps/1/tasks": { status: 200, body: { tasks: [], runs: [] } } });
  const save = vi.spyOn(api, "saveAppTask").mockResolvedValue(task);
  render(<AppTasks />);
  await userEvent.click(await screen.findByRole("button", { name: "Görev ekle" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.type(within(dialog).getByLabelText("Ad"), "Cleanup");
  await userEvent.type(within(dialog).getByLabelText("Komut"), "echo hello");
  await userEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(1, expect.objectContaining({ name: "Cleanup", command: "echo hello", cron: "0 * * * *", timezone: "UTC", timeoutSec: 300, enabled: true })));
});

it("runs a task manually and renders its output", async () => {
  stubApi({ "GET /api/apps/1/tasks": { status: 200, body: { tasks: [task], runs: [{ id: 3, taskId: 2, status: "succeeded", output: "hello", problem: "", startedAt: 1790000000, finishedAt: 1790000001 }] } } });
  const run = vi.spyOn(api, "runAppTask").mockResolvedValue({ id: 4, taskId: 2, status: "succeeded", output: "hello", problem: "", startedAt: 1790000001, finishedAt: 1790000002 });
  render(<AppTasks />);
  await userEvent.click(await screen.findByRole("button", { name: "Şimdi çalıştır" }));
  await waitFor(() => expect(run).toHaveBeenCalledWith(1, 2));
  await userEvent.click(screen.getByText(/Başarılı/));
  expect(screen.getByText("hello")).toBeVisible();
});
