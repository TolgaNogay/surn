import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { stubApi } from "@/test-utils";
import { UpdateNotice } from "./update-notice";

beforeEach(() => localStorage.clear());

it("shows a new release and remembers dismissal only for that version", async () => {
  stubApi({ "GET /api/updates": { status: 200, body: { upToDate: false, latestVersion: "0.3.0", releaseId: "test-release" } } });
  const view = render(<UpdateNotice />);
  expect(await screen.findByRole("status")).toHaveTextContent("Surn 0.3.0");
  expect(screen.getByRole("link", { name: "Güncellemeyi İncele" })).toHaveAttribute("href", "/settings/update/test-release");
  await userEvent.click(screen.getByRole("button", { name: "Bu sürüm için bildirimi kapat" }));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(localStorage.getItem("update-dismissed")).toBe("0.3.0");
  view.unmount();
  stubApi({ "GET /api/updates": { status: 200, body: { upToDate: false, latestVersion: "0.3.1" } } });
  render(<UpdateNotice />);
  expect(await screen.findByRole("status")).toHaveTextContent("Surn 0.3.1");
});

it.each([
  { status: 200, body: { upToDate: true, latestVersion: "0.2.1" } },
  { status: 200, body: { upToDate: false, latestVersion: "" } },
  { status: 503, body: { error: "internal" } },
])("stays hidden without an available release (%j)", async (reply) => {
  const fetch = stubApi({ "GET /api/updates": reply });
  const { container } = render(<UpdateNotice />);
  await waitFor(() => expect(fetch).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("retries a failed initial request while the panel stays open", async () => {
  vi.useFakeTimers();
  try {
    const fetch = stubApi({ "GET /api/updates": { status: 503, body: { error: "internal" } } });
    await act(async () => { render(<UpdateNotice />); });
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(fetch).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
