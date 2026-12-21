import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ReleaseDetails } from "@/lib/api";
import { demoRelease } from "@/lib/releases";
import { translator } from "@/lib/text";
import { stubApi } from "@/test-utils";
import { UpdateActions } from "./update-actions";

const release: ReleaseDetails = { id: "abc123", version: "0.3.0", title: "Surn 0.3.0", body: "Notes", publishedAt: "", url: "https://github.com/TolgaNogay/surn-releases", prerelease: false };
beforeEach(() => localStorage.clear());
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("simulates the full update without changing the server", async () => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers();
  const fetch = stubApi({});
  await act(async () => { render(<UpdateActions release={demoRelease(translator("tr"))} />); });
  fireEvent.click(screen.getByRole("button", { name: "Güncellemeyi başlat" }));
  for (let i = 0; i < 7; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
  expect(screen.getByText("Güncelleme tamamlandı")).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Demoyu sıfırla" }));
  expect(screen.getByRole("button", { name: "Güncellemeyi başlat" })).toBeEnabled();
});

it("plans and cancels a demo update, preserving the result across remounts", async () => {
  vi.stubEnv("NODE_ENV", "development");
  stubApi({});
  const demo = demoRelease(translator("tr"));
  const view = render(<UpdateActions release={demo} />);
  await userEvent.click(screen.getByRole("button", { name: "Planla" }));
  expect(screen.getByRole("button", { name: "Tarih ve saat" })).toHaveAttribute("aria-haspopup", "dialog");
  await userEvent.click(screen.getByRole("button", { name: "Güncellemeyi planla" }));
  expect(await screen.findByText("Güncelleme planlandı")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Planı iptal et" }));
  expect(await screen.findByText("Plan iptal edildi")).toBeVisible();
  view.unmount();
  render(<UpdateActions release={demo} />);
  expect(await screen.findByText("Plan iptal edildi")).toBeVisible();
});

it("sends the selected time in UTC with password confirmation", async () => {
  const fetch = stubApi({
    "GET /api/update-job": { status: 200, body: { supported: true, currentVersion: "0.2.1", job: null } },
    "POST /api/update-job": { status: 202, body: { supported: true, currentVersion: "0.2.1", job: null } },
  });
  render(<UpdateActions release={release} />);
  await screen.findByLabelText("Yönetici şifresi");
  await userEvent.click(screen.getByRole("button", { name: "Planla" }));
  await userEvent.click(screen.getByRole("button", { name: "Tarih ve saat" }));
  await userEvent.click(screen.getByRole("button", { name: "Yarın 03:00" }));
  await userEvent.click(screen.getByRole("button", { name: "Uygula" }));
  const expected = new Date();
  expected.setDate(expected.getDate() + 1);
  expected.setHours(3, 0, 0, 0);
  await userEvent.type(screen.getByLabelText("Yönetici şifresi"), "test-password");
  await userEvent.click(screen.getByRole("button", { name: "Güncellemeyi planla" }));
  const post = fetch.mock.calls.find(([, init]) => init?.method === "POST");
  expect(post?.[0]).toBe("/api/update-job");
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({ releaseId: "abc123", password: "test-password", scheduledAt: expected.toISOString() });
});

it("disables installation on unsupported hosts", async () => {
  stubApi({ "GET /api/update-job": { status: 200, body: { supported: false, currentVersion: "0.2.1", job: null } } });
  render(<UpdateActions release={release} />);
  expect(await screen.findByText(/Panelden güncelleme, Linux/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Güncellemeyi başlat" })).toBeDisabled();
});
