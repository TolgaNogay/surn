import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { AppBackups } from "./app-backups";
import { api, type App, type AppBackup } from "@/lib/api";
import { stubApi } from "@/test-utils";

const state = vi.hoisted(() => ({ app: { id: 1, live: "stopped", sourceType: "git", serverId: 0 } as App }));
vi.mock("@/components/app", () => ({ useApp: () => ({ app: state.app }) }));

const backup: AppBackup = { id: 7, appId: 1, volumeId: 2, volumeName: "uploads", mountPath: "/data", size: 1024, createdAt: 1790000000 };
beforeEach(() => {
  state.app = { id: 1, live: "stopped", sourceType: "git", serverId: 0 } as App;
});
function setup(backups: AppBackup[] = [backup]) {
  stubApi({
    "GET /api/apps/1/backups": { status: 200, body: backups },
    "GET /api/apps/1/volumes": { status: 200, body: [{ id: 2, name: "uploads", mountPath: "/data" }] },
  });
  render(<AppBackups />);
}

it("creates a backup for the selected volume and refreshes the history", async () => {
  const create = vi.spyOn(api, "createAppBackup").mockResolvedValue(backup);
  setup([]);
  await userEvent.click(await screen.findByRole("button", { name: "Yedek oluştur" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("button", { name: /^Depolama alanı/ })).toHaveTextContent("uploads (/data)");
  await userEvent.click(within(dialog).getByRole("button", { name: "Yedek oluştur" }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(1, 2));
  expect(await screen.findByText("Yedek oluşturuldu.")).toBeInTheDocument();
});

it("requires a password for restore and explains the safety backup", async () => {
  const restore = vi.spyOn(api, "restoreAppBackup").mockResolvedValue({ ...backup, id: 8 });
  setup();
  expect(await screen.findByRole("link", { name: "İndir" })).toHaveAttribute("href", "/api/apps/1/backups/7/download");
  await userEvent.click(screen.getByRole("button", { name: "Geri yükle" }));
  const dialog = screen.getByRole("dialog");
  const submit = within(dialog).getByRole("button", { name: "Geri yükle" });
  expect(submit).toBeDisabled();
  expect(within(dialog).getByText(/güvenlik yedeği alınır/)).toBeInTheDocument();
  await userEvent.type(within(dialog).getByLabelText("Şifren"), "secret123");
  await userEvent.click(submit);
  await waitFor(() => expect(restore).toHaveBeenCalledWith(1, 7, "secret123"));
  expect(await screen.findByText(/Önceki verilerin güvenlik yedeği geçmişte mevcut/)).toBeInTheDocument();
});

it.each(["running", "unknown"] as const)("blocks backup and restore while app state is %s", async live => {
  state.app.live = live;
  setup();
  expect(await screen.findByRole("button", { name: "Yedek oluştur" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Geri yükle" })).toBeDisabled();
  expect(screen.getByRole("link", { name: "İndir" })).toBeInTheDocument();
});

it("shows a restore error and refreshes history to expose the safety backup", async () => {
  vi.spyOn(api, "restoreAppBackup").mockRejectedValue(new (await import("@/lib/api")).ApiError(503, "app_backup_restore_failed"));
  setup();
  await userEvent.click(await screen.findByRole("button", { name: "Geri yükle" }));
  await userEvent.type(screen.getByLabelText("Şifren"), "secret123");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Geri yükle" }));
  expect(await screen.findByText(/Geri yükleme başarısız/)).toBeInTheDocument();
});
